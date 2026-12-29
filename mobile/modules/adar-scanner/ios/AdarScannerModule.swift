import AVFoundation
import ExpoModulesCore
import UIKit
import VisionKit

// Only QR metadata leaves the capture session. No audio, photos or files.
// Serialize start/stop across retries so two sessions never contend for the lens.
private let captureQueue = DispatchQueue(label: "com.overlayon.adar.scanner")
private final class CameraTicket: Sendable {}

private final class AdarScannerView: ExpoView, AVCaptureMetadataOutputObjectsDelegate {
  let onScannerSignal = EventDispatcher()
  private var preview: AVCaptureVideoPreviewLayer?
  private var observation: NSKeyValueObservation?
  private var output: AVCaptureMetadataOutput?
  private var cameraTicket: CameraTicket?
  private var failureObserver: NSObjectProtocol?
  private var rotation: AnyObject?
  private var rotate: NSKeyValueObservation?
  private var finished = false

  override func didMoveToWindow() {
    super.didMoveToWindow()
    let center = NotificationCenter.default
    center.removeObserver(self, name: UIScene.didActivateNotification, object: nil)
    center.removeObserver(self, name: UIScene.willDeactivateNotification, object: nil)
    stop()
    guard let scene = window?.windowScene else { return }
    center.addObserver(self, selector: #selector(start), name: UIScene.didActivateNotification, object: scene)
    center.addObserver(self, selector: #selector(stop), name: UIScene.willDeactivateNotification, object: scene)
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    start()
    resize()
  }

  private func resize() {
    guard let preview, let scene = window?.windowScene else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    preview.frame = bounds
    CATransaction.commit()
    if #unavailable(iOS 17), let connection = preview.connection,
       let value = AVCaptureVideoOrientation(rawValue: scene.interfaceOrientation.rawValue), connection.isVideoOrientationSupported {
      connection.videoOrientation = value
    }
  }

  private func followRotation(_ lens: AVCaptureDevice, output: AVCaptureMetadataOutput) {
    guard #available(iOS 17, *), let preview, output === self.output else { return }
    let coordinator = AVCaptureDevice.RotationCoordinator(device: lens, previewLayer: preview)
    rotation = coordinator
    rotate = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.initial, .new]) { [weak self] value, _ in
      DispatchQueue.main.async {
        guard self?.rotation === value, let connection = self?.preview?.connection else { return }
        let angle = value.videoRotationAngleForHorizonLevelPreview
        if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
      }
    }
  }

  @objc private func start() {
    // The permission sheet may return while this scene is still inactive.
    guard preview == nil, !finished, !bounds.isEmpty,
          window?.windowScene?.activationState == .foregroundActive else { return }
    guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      finish("denied")
      return
    }

    let session = AVCaptureSession()
    let layer = AVCaptureVideoPreviewLayer(session: session)
    layer.videoGravity = .resizeAspectFill
    self.layer.addSublayer(layer)
    preview = layer
    resize()
    let qr = AVCaptureMetadataOutput()
    output = qr
    qr.setMetadataObjectsDelegate(self, queue: .main)
    let ticket = CameraTicket()
    cameraTicket = ticket
    failureObserver = NotificationCenter.default.addObserver(forName: AVCaptureSession.runtimeErrorNotification,
      object: session, queue: .main) { [weak self, weak ticket] _ in self?.failed(ticket) }
    // A session can start without the preview ever receiving frames.
    observation = layer.observe(\.isPreviewing, options: [.new]) { [weak self] layer, _ in
      DispatchQueue.main.async {
        guard let self, self.preview === layer else { return }
        self.resize()
        self.onScannerSignal(["kind": layer.isPreviewing ? "ready" : "waiting"])
      }
    }
    // Drop a queued start immediately if the view has gone away.
    captureQueue.async { [weak self, weak ticket] in
      guard ticket != nil else { return }
      guard let lens = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
            let input = try? AVCaptureDeviceInput(device: lens), session.canAddInput(input) else {
        self?.failed(ticket)
        return
      }
      session.addInput(input)
      guard session.canAddOutput(qr) else { self?.failed(ticket); return }
      session.addOutput(qr)
      guard qr.availableMetadataObjectTypes.contains(.qr) else { self?.failed(ticket); return }
      qr.metadataObjectTypes = [.qr]
      guard ticket != nil else { return }
      session.startRunning()
      guard session.isRunning else { self?.failed(ticket); return }
      DispatchQueue.main.async { [weak self] in self?.followRotation(lens, output: qr) }
    }
  }

  private nonisolated func failed(_ ticket: CameraTicket?) {
    DispatchQueue.main.async { [weak self, weak ticket] in
      if let ticket, self?.cameraTicket === ticket { self?.finish("failed") }
    }
  }

  func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput items: [AVMetadataObject], from connection: AVCaptureConnection) {
    guard output === self.output, window?.windowScene?.activationState == .foregroundActive,
          let preview, preview.isPreviewing else { return }
    let visible = items.compactMap { item -> String? in
      guard let qr = item as? AVMetadataMachineReadableCodeObject, qr.type == .qr,
            let rect = preview.transformedMetadataObject(for: qr)?.bounds,
            preview.bounds.contains(CGPoint(x: rect.midX, y: rect.midY)) else { return nil }
      return qr.stringValue
    }
    guard visible.count == 1, let data = visible.first else { return }
    finish("code", data: data.utf8.count < 1024 ? data : "")
  }

  private func finish(_ kind: String, data: String = "") {
    guard !finished else { return }
    finished = true
    stop()
    onScannerSignal(["kind": kind, "data": data])
  }

  @objc private func stop() {
    cameraTicket = nil
    if let failureObserver { NotificationCenter.default.removeObserver(failureObserver) }
    failureObserver = nil
    rotate = nil
    rotation = nil
    observation = nil
    output = nil
    guard let layer = preview, let session = layer.session else { return }
    preview = nil
    layer.removeFromSuperlayer()
    captureQueue.async {
      session.stopRunning()
      DispatchQueue.main.async { layer.session = nil }
    }
  }
}

// On supported devices UIKit owns the camera presentation, guidance and zoom.
// A device in a Device Hub screen session can still receive blank video.
@MainActor
private final class SystemReader: NSObject, DataScannerViewControllerDelegate {
  let id: String
  private let controller: DataScannerViewController
  private let navigation: UINavigationController
  private var result: (([String: String]) -> Void)?
  private var presenting = false
  private var pendingDismissal: (() -> Void)?

  init(id: String, result: @escaping ([String: String]) -> Void) {
    self.id = id
    self.result = result
    controller = DataScannerViewController(
      recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced,
      recognizesMultipleItems: false, isPinchToZoomEnabled: true,
      isGuidanceEnabled: true, isHighlightingEnabled: true)
    navigation = UINavigationController(rootViewController: controller)
    super.init()
    navigation.modalPresentationStyle = .fullScreen
    let bar = UINavigationBarAppearance()
    bar.configureWithOpaqueBackground()
    navigation.navigationBar.standardAppearance = bar
    navigation.navigationBar.scrollEdgeAppearance = bar
    controller.delegate = self
    controller.navigationItem.leftBarButtonItem = UIBarButtonItem(
      title: "Cancelar", style: .plain, target: self, action: #selector(cancel))
    controller.navigationItem.rightBarButtonItem = UIBarButtonItem(
      title: "Usar código", style: .plain, target: self, action: #selector(manual))
    controller.navigationItem.title = "Escanear QR"
    controller.navigationItem.largeTitleDisplayMode = .never
  }

  func show(from presenter: UIViewController) {
    NotificationCenter.default.addObserver(self, selector: #selector(cancel),
      name: UIApplication.willResignActiveNotification, object: nil)
    presenting = true
    presenter.present(navigation, animated: false) { [weak self] in
      guard let self else { return }
      presenting = false
      guard result != nil else { dismiss(); return }
      guard navigation.view.window?.windowScene?.activationState == .foregroundActive else {
        cancel()
        return
      }
      do { try controller.startScanning() }
      catch { finish("failed") }
    }
    // UIKit can decline a presentation during another transition.
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
      guard let self, !self.controller.isScanning else { return }
      self.presenting = false
      if self.result == nil { self.dismiss() }
      else { self.finish("failed") }
    }
  }

  @objc func cancel() { finish("cancel") }
  @objc private func manual() { finish("manual") }

  private func finish(_ kind: String, data: String = "") {
    guard let send = result else { return }
    result = nil
    NotificationCenter.default.removeObserver(self, name: UIApplication.willResignActiveNotification, object: nil)
    controller.delegate = nil
    controller.stopScanning()
    pendingDismissal = { send(["kind": kind, "data": data]) }
    // UIKit ignores a dismiss that races its own presentation. Do not lose
    // the completion or allow another reader until this one is off screen.
    if !presenting { dismiss() }
  }

  private func dismiss() {
    guard let complete = pendingDismissal else { return }
    pendingDismissal = nil
    if navigation.presentingViewController != nil {
      navigation.dismiss(animated: false, completion: complete)
    } else { complete() }
  }

  private func read(_ items: [RecognizedItem]) {
    guard items.count == 1, case .barcode(let code) = items[0], let value = code.payloadStringValue,
          navigation.view.window?.windowScene?.activationState == .foregroundActive else { return }
    finish("code", data: value.utf8.count < 1024 ? value : "")
  }

  func dataScanner(_ scanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
    read(allItems)
  }
  func dataScanner(_ scanner: DataScannerViewController, didUpdate updatedItems: [RecognizedItem], allItems: [RecognizedItem]) {
    read(allItems)
  }
  func dataScanner(_ scanner: DataScannerViewController, didTapOn item: RecognizedItem) {
    read([item])
  }
  func dataScanner(_ scanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
    finish("failed")
  }
}

public final class AdarScannerModule: Module {
  @MainActor private var reader: SystemReader?

  public func definition() -> ModuleDefinition {
    Name("AdarScanner")
    View(AdarScannerView.self) {
      Events("onScannerSignal")
    }
    AsyncFunction("scan") { [weak self] (id: String, promise: Promise) in
      Task { @MainActor [weak self] in
        guard let self else { promise.resolve(["kind": "cancel"]); return }
        guard DataScannerViewController.isSupported else { promise.resolve(["kind": "inline"]); return }
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
          promise.resolve(["kind": "denied"])
          return
        }
        guard self.reader == nil, DataScannerViewController.isAvailable,
              let presenter = self.appContext?.utilities?.currentViewController(),
              presenter.viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive,
              presenter.presentedViewController == nil else {
          promise.resolve(["kind": "failed"])
          return
        }
        let reader = SystemReader(id: id) { [weak self] result in
          if self?.reader?.id == id { self?.reader = nil }
          promise.resolve(result)
        }
        self.reader = reader
        reader.show(from: presenter)
      }
    }.runOnQueue(.main)
    AsyncFunction("close") { [weak self] (id: String) in
      Task { @MainActor [weak self] in
        if self?.reader?.id == id { self?.reader?.cancel() }
      }
    }.runOnQueue(.main)
    OnDestroy {
      Task { @MainActor in self.reader?.cancel() }
    }
  }
}
