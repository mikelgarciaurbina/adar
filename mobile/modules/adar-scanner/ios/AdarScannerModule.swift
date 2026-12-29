import AVFoundation
import ExpoModulesCore
import UIKit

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

public final class AdarScannerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AdarScanner")
    View(AdarScannerView.self) {
      Events("onScannerSignal")
    }
  }
}
