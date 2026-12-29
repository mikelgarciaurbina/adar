package dev.adar.page

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.*
import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.util.UUID

class AdarPageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AdarPage")
    OnActivityEntersForeground {
      Handler(Looper.getMainLooper()).post {
        Looper.myQueue().addIdleHandler {
          runCatching { if (Profiles.supported()) Profiles.sweep() }
          false
        }
      }
    }
    View(AdarPageView::class) {
      Events("onPageSignal")
      Prop("address") { view: AdarPageView, value: String -> view.address = value }
      Prop("servicePort") { view: AdarPageView, value: Int -> view.servicePort = value }
      OnViewDidUpdateProps { view -> view.open() }
      AsyncFunction("navigate") { view: AdarPageView, command: String -> view.navigate(command) }
      OnViewDestroys { view -> view.close() }
    }
  }
}

private data class Origin(val host: String, val port: Int)

private fun origin(value: String): Origin? {
  if (value.length > 4096 || !value.startsWith("https://",true) || value.contains('\\') ||
      value.drop(8).substringBefore('/').substringBefore('?').substringBefore('#').contains('@')) return null
  val url = value.toHttpUrlOrNull() ?: return null
  if (!url.isHttps || url.username.isNotEmpty() || url.password.isNotEmpty() || url.toString().length > 4096) return null
  return Origin(url.host, url.port)
}

// A new name for each reading session. A loaded profile may be undeletable
// until the next process start. Never reuse one, even after a crash.
private object Profiles {
  private const val prefix = "AdarPage-"
  private var swept = false
  fun supported() = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
  @SuppressLint("RequiresFeature")
  fun sweep() {
    if (swept) return
    val store = ProfileStore.getInstance()
    for (key in store.allProfileNames.filter { it.startsWith(prefix) }) {
      runCatching { store.deleteProfile(key) }
    }
    swept = true
  }
  @SuppressLint("RequiresFeature")
  fun attach(page: WebView): Profile {
    sweep()
    val name = prefix + UUID.randomUUID()
    ProfileStore.getInstance().getOrCreateProfile(name)
    WebViewCompat.setProfile(page, name)
    return WebViewCompat.getProfile(page)
  }

  fun clear(profile: Profile) {
    // All operations are scoped to this external page. The default profile
    // and the WebViews containing app-owned documents are left alone.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
      WebStorageCompat.deleteBrowsingData(profile.webStorage) {}
    } else {
      profile.cookieManager.removeAllCookies(null)
      profile.webStorage.deleteAllData()
      profile.geolocationPermissions.clearAll()
    }
  }
}

/** No file picker, script interface, command channel, native downloads or
 * credentials. The app supplies only the already confirmed HTTPS address. */
class AdarPageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onPageSignal by EventDispatcher()
  private var web: WebView? = null
  private var profile: Profile? = null
  private var opened = false
  private var closed = false
  var address = ""
  var servicePort = 0

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    if (visibility == View.VISIBLE) web?.onResume() else web?.onPause()
  }

  private fun signal(kind: String, url: String = "") {
    if (closed) return
    // Never ask the user to confirm only a prefix of a destination.
    if (url.length > 4096) onPageSignal(mapOf("kind" to "blocked", "url" to ""))
    else onPageSignal(mapOf("kind" to kind, "url" to url))
  }

  private fun state(page: WebView, url: String?, loading: Boolean) {
    if (page !== web || url == null || closed) return
    onPageSignal(mapOf("kind" to "state", "url" to url, "loading" to loading,
      "back" to page.canGoBack(), "forward" to page.canGoForward()))
  }

  private fun client(allowed: Origin, reserved: Int) = object : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      val url = request.url.toString()
      if (origin(url) == allowed) return false
      if (request.isForMainFrame) {
        if (request.method == "GET") signal("offer",url) else signal("blocked")
      }
      return true
    }

    // WebView omits POSTs from shouldOverrideUrlLoading. Reject them here
    // too. Do not fetch a POST destination as GET to display an offer.
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      val destination = origin(request.url.toString())
      if (destination == allowed || (!request.isForMainFrame && destination != null && destination.port != reserved)) return null
      if (request.isForMainFrame) post { signal("blocked") }
      return WebResourceResponse("text/plain","utf-8",204,"No Content",emptyMap(),null)
    }

    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
      if (origin(url) != allowed) {
        view.stopLoading()
        signal("failed")
      } else state(view,url,true)
    }

    override fun onPageFinished(view: WebView, url: String) {
      if (origin(url) == allowed) state(view,url,false)
    }

    override fun onPageCommitVisible(view: WebView, url: String) {
      if (view === web && origin(url) == allowed) signal("committed",url)
    }

    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
      handler.cancel()
      if (error.url == null || origin(error.url) == allowed) signal("failed")
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
      if (origin(url) == allowed) state(view,url,view.progress < 100)
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (request.isForMainFrame) signal("failed")
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      if (view === web) {
        signal("failed")
        close()
      }
      return true
    }
  }

  private val chrome = object : WebChromeClient() {
    override fun onPermissionRequest(request: PermissionRequest) = request.deny()
    override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
      callback.invoke(origin,false,false)
    }
    override fun onShowFileChooser(view: WebView, result: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
      result.onReceiveValue(null)
      signal("blocked")
      return true
    }
    override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
      result.cancel()
      return true
    }
    override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
      result.cancel()
      return true
    }
    override fun onJsPrompt(view: WebView, url: String, message: String, value: String?, result: JsPromptResult): Boolean {
      result.cancel()
      return true
    }
    override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
      result.confirm()
      return true
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  @Suppress("DEPRECATION")
  fun open() {
    if (opened || closed || address.isEmpty() || servicePort !in 1..65535) return
    opened = true
    val allowed = origin(address) ?: return signal("failed")
    try {
      if (!Profiles.supported()) return signal("unsupported")
      val page = WebView(context)
      web = page
      val isolated = Profiles.attach(page)
      profile = isolated
      isolated.cookieManager.setAcceptThirdPartyCookies(page,false)
      isolated.serviceWorkerController.serviceWorkerWebSettings.blockNetworkLoads = true
      page.settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        allowFileAccess = false
        allowContentAccess = false
        allowFileAccessFromFileURLs = false
        allowUniversalAccessFromFileURLs = false
        setGeolocationEnabled(false)
        mediaPlaybackRequiresUserGesture = true
        javaScriptCanOpenWindowsAutomatically = false
        setSupportMultipleWindows(false)
        cacheMode = WebSettings.LOAD_NO_CACHE
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      }
      if (Build.VERSION.SDK_INT >= 26) page.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
      page.webViewClient = client(allowed,servicePort)
      page.webChromeClient = chrome
      page.setDownloadListener { _, _, _, _, _ -> signal("blocked") }
      addView(page, LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT))
      page.loadUrl(address)
    } catch (_: RuntimeException) {
      signal("unsupported")
      close()
    }
  }

  fun navigate(command: String) {
    val page=web ?: return
    when (command) {
      "back" -> if (page.canGoBack()) page.goBack()
      "forward" -> if (page.canGoForward()) page.goForward()
      "reload" -> page.reload()
      "stop" -> { page.stopLoading(); state(page,page.url,false) }
    }
  }

  fun close() {
    closed = true
    web?.let { page ->
      web = null
      removeView(page)
      page.destroy()
    }
    profile?.let { runCatching { Profiles.clear(it) } }
    profile = null
  }
}
