import ExpoModulesCore
import WebKit

private struct Origin: Equatable {
  let host: String
  let port: Int

  init?(_ url: URL?) {
    guard let url, url.absoluteString.utf8.count <= 4096,
          url.scheme?.lowercased() == "https", url.user == nil, url.password == nil,
          let name = url.host, !name.isEmpty else { return nil }
    host = name.lowercased()
    port = url.port ?? 443
  }
}

// A different WKWebView and nonpersistent store for each confirmed page.
// No user scripts, handlers, injected app state, shared headers or credentials.
private final class AdarPageView: ExpoView, WKNavigationDelegate, WKUIDelegate {
  let onPageSignal = EventDispatcher()
  private var page: WKWebView?
  private var allowed: Origin?
  private var observation: NSKeyValueObservation?
  private var opening = false
  var address = ""
  var servicePort = 0

  override func layoutSubviews() {
    super.layoutSubviews()
    page?.frame = bounds
  }

  private func signal(_ kind: String, _ url: URL? = nil) {
    let value = url?.absoluteString ?? ""
    guard value.utf8.count <= 4096 else {
      onPageSignal(["kind":"blocked", "url":""])
      return
    }
    onPageSignal(["kind":kind, "url":value])
  }

  private func progress(_ view: WKWebView, loading: Bool? = nil) {
    guard let url = view.url, Origin(url) == allowed else { return }
    onPageSignal(["kind":"state", "url":url.absoluteString, "back":view.canGoBack, "forward":view.canGoForward,
      "loading":loading ?? view.isLoading] as [String:Any])
  }

  private var hasPolicy: Bool {
    // These are optional Objective-C protocol methods. A changed SDK
    // signature must not silently revert this view to WebKit's defaults.
    var required = [
      "webView:decidePolicyForNavigationAction:decisionHandler:",
      "webView:decidePolicyForNavigationResponse:decisionHandler:",
      "webView:didReceiveAuthenticationChallenge:completionHandler:",
      "webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:",
      "webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler:"
    ]
    if #available(iOS 18.4, *) {
      required.append("webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:")
    }
    if #available(iOS 27.0, *) {
      required.append("webView:requestGeolocationPermissionForOrigin:initiatedByFrame:decisionHandler:")
    }
    return required.allSatisfy { responds(to: NSSelectorFromString($0)) }
  }

  func open() {
    guard !opening, !address.isEmpty, (1...65535).contains(servicePort) else { return }
    opening = true
    guard let url = URL(string: address), let origin = Origin(url) else { signal("failed"); return }
    guard hasPolicy, let rules = WKContentRuleListStore.default() else { signal("unsupported"); return }
    allowed = origin
    // Block the service port in remote resources too. Compile only a
    // fixed rule based on the protocol port, never the paired address.
    let filter = #"^[a-z]+://[^/]+:\#(servicePort)/"#
    let source = #"[{"trigger":{"url-filter":"\#(filter)"},"action":{"type":"block"}}]"#
    rules.compileContentRuleList(forIdentifier: "AdarPage-\(servicePort)", encodedContentRuleList: source) { [weak self] rule, _ in
      guard let self else { return }
      guard let rule else { self.signal("unsupported"); return }
      self.load(url, rule: rule)
    }
  }

  private func load(_ url: URL, rule: WKContentRuleList) {
    let config = WKWebViewConfiguration()
    config.userContentController.add(rule)
    config.websiteDataStore = .nonPersistent()
    config.mediaTypesRequiringUserActionForPlayback = .all
    config.allowsAirPlayForMediaPlayback = false
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    let view = WKWebView(frame: bounds, configuration: config)
    page = view
    view.allowsLinkPreview = false
    view.navigationDelegate = self
    view.uiDelegate = self
    observation = view.observe(\.url, options: [.new]) { [weak self] page,_ in
      self?.progress(page)
    }
    addSubview(view)
    view.load(URLRequest(url: url))
  }

  func navigate(_ command: String) {
    guard let page else { return }
    switch command {
    case "back": if page.canGoBack { page.goBack() }
    case "forward": if page.canGoForward { page.goForward() }
    case "reload": page.reload()
    case "stop":
      page.stopLoading()
      progress(page, loading: false)
    default: break
    }
  }

  func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
    let url = action.request.url
    if action.shouldPerformDownload {
      decisionHandler(.cancel)
      signal("blocked")
    } else if action.targetFrame?.isMainFrame == false {
      decisionHandler(Origin(url) == allowed || url?.absoluteString == "about:blank" ? .allow : .cancel)
    } else if Origin(url) != allowed {
      decisionHandler(.cancel)
      if action.request.httpMethod == "GET" { signal("offer",url) } else { signal("blocked") }
    } else if action.targetFrame == nil {
      // A regular same-site link asking for a second tab stays in this view.
      decisionHandler(.cancel)
      if action.navigationType == .linkActivated, action.request.httpMethod == "GET" { view.load(action.request) }
    } else {
      decisionHandler(.allow)
    }
  }

  func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse,
               decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
    let attachment = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?
      .trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("attachment") ?? false
    if response.canShowMIMEType && !attachment && Origin(response.response.url) == allowed {
      decisionHandler(.allow)
    } else {
      decisionHandler(.cancel)
      if response.isForMainFrame { signal("blocked") }
    }
  }

  func webView(_ view: WKWebView, didReceive challenge: URLAuthenticationChallenge,
               completionHandler: @escaping @MainActor @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    // A site does not use Adar's paired certificate or any saved account.
    let server = challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust
    completionHandler(server ? .performDefaultHandling : .rejectProtectionSpace, nil)
  }

  func webView(_ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
               initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
               decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) { decisionHandler(.deny) }

  func webView(_ view: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
               initiatedByFrame frame: WKFrameInfo,
               decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) { decisionHandler(.deny) }

  @available(iOS 18.4, *)
  func webView(_ view: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
               completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
    completionHandler(nil)
    signal("blocked")
  }

  @available(iOS 27.0, *)
  func webView(_ view: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin,
               initiatedByFrame frame: WKFrameInfo,
               decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) { decisionHandler(.deny) }

  func webView(_ view: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    progress(view,loading:true)
  }
  func webView(_ view: WKWebView, didCommit navigation: WKNavigation!) {
    guard Origin(view.url) == allowed else { view.stopLoading(); signal("failed"); return }
    signal("committed",view.url)
  }
  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    progress(view,loading:false)
  }
  func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    failed(error as NSError)
  }
  func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    failed(error as NSError)
  }
  private func failed(_ error: NSError) {
    // A delegate cancellation has its own offer/blocked UI. It is not a
    // network failure and must not tear down the previously loaded page.
    if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
    if error.domain == "WebKitErrorDomain" && error.code == 102 { return }
    signal("failed")
  }
  func webViewWebContentProcessDidTerminate(_ view: WKWebView) { signal("failed") }
}

public final class AdarPageModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AdarPage")
    View(AdarPageView.self) {
      Events("onPageSignal")
      Prop("address") { (view: AdarPageView, value: String) in view.address = value }
      Prop("servicePort") { (view: AdarPageView, value: Int) in view.servicePort = value }
      OnViewDidUpdateProps { (view: AdarPageView) in view.open() }
      AsyncFunction("navigate") { (view: AdarPageView, command: String) in view.navigate(command) }
    }
  }
}
