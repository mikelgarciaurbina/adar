import ExpoModulesCore
import UIKit

private let shortcutMessage = Notification.Name("com.overlayon.adar.shortcut")

extension UIViewController {
  // A key command installed on a controller also works when no text field has focus.
  @objc fileprivate func adarWindowShortcut(_ sender: UIKeyCommand) {
    guard let command = sender.propertyList as? String, let owner = viewIfLoaded?.window else { return }
    NotificationCenter.default.post(name: shortcutMessage, object: owner, userInfo: ["command": command])
  }
}

private final class AdarWindowView: ExpoView {
  let onShortcut = EventDispatcher()
  let onDivision = EventDispatcher()
  let onRail = EventDispatcher()
  private var lastBar = CGRect.zero
  private var previous: CGRect?
  private weak var owner: UIViewController?
  private var commands: [UIKeyCommand] = []
  var enabled = false {
    didSet { if enabled != oldValue { updateCommands() } }
  }

  private func updateCommands() {
    commands.forEach { owner?.removeKeyCommand($0) }
    commands.removeAll()
    owner = nil
    guard enabled, let root = window?.rootViewController else { return }
    owner = root
    func add(_ id: String, _ title: String, _ input: String, _ modifiers: UIKeyModifierFlags = .command) {
      let command = UIKeyCommand(title: title, action: #selector(UIViewController.adarWindowShortcut(_:)),
        input: input, modifierFlags: modifiers, propertyList: id)
      commands.append(command)
      root.addKeyCommand(command)
    }
    add("palette", "Buscar y ejecutar", "p")
    add("terminal", "Terminal", "1", [.command, .alternate])
    add("graph", "Grafo", "2", [.command, .alternate])
    add("files", "Archivos", "3", [.command, .alternate])
    add("agents", "Agentes", "4", [.command, .alternate])
    add("waiting", "Siguiente agente que espera", "j", [.command, .shift])
    add("find", "Buscar en la vista", "f")
    add("split", "Dividir la terminal", "d")
    add("focus", "Concentración", ".")
    add("next", "Siguiente panel", "\u{F709}", [])
    add("next", "Siguiente panel", "]")
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    NotificationCenter.default.removeObserver(self, name: shortcutMessage, object: nil)
    if let window {
      NotificationCenter.default.addObserver(self, selector: #selector(shortcut(_:)), name: shortcutMessage, object: window)
    }
    updateCommands()
    setNeedsLayout()
  }

  @objc private func shortcut(_ event: Notification) {
    if enabled, let command = event.userInfo?["command"] as? String {
      onShortcut(["command": command])
    }
  }

  #if compiler(>=6.4)
  @available(iOS 27.1, *)
  private func updateRail() {
    // Let UIKit reserve the clock, camera and other system controls on this edge.
    let right = safeAreaInsets.right >= safeAreaInsets.left
    let extent = right ? safeAreaInsets.right : safeAreaInsets.left
    var bar = CGRect.zero
    if extent >= 60 && bounds.height > 480 {
      let edge: UIRectEdge = right ? .right : .left
      let guide = layoutGuide(for: .bar(onEdge: edge, extent: extent))
      let side = CGRect(x: right ? bounds.maxX - extent : 0, y: 0, width: extent, height: bounds.height)
      let frame = guide.layoutFrame.intersection(side)
      if frame.width >= 52 && frame.height >= 240 { bar = frame }
    }
    guard bar != lastBar else { return }
    lastBar = bar
    onRail(["x":bar.minX, "y":bar.minY, "width":bar.width, "height":bar.height])
  }
  #endif

  override func layoutSubviews() {
    super.layoutSubviews()
    // Observe the actual reserved area, including margins, throughout a fold or resize.
    // Earlier SDKs and flat displays continue to use normal safe-area insets.
    #if compiler(>=6.4)
    if #available(iOS 27.1, *) {
      updateRail()
      let region = reservedRegions(kind: .division).first(where: { $0.isActive })?.frame
      guard region != previous else { return }
      previous = region
      guard let rect = region else { onDivision(["axis": "none"]); return }
      onDivision([
        "axis": rect.height > rect.width ? "vertical" : "horizontal",
        "x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height
      ] as [String: Any])
    }
    #endif
  }
}

public final class AdarWindowModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AdarWindow")
    View(AdarWindowView.self) {
      Events("onDivision", "onShortcut", "onRail")
      Prop("shortcuts") { (view: AdarWindowView, enabled: Bool) in view.enabled = enabled }
      Prop("terminalInput") { (_: AdarWindowView, _: Bool) in }
    }
  }
}
