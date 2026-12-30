import ExpoModulesCore
import Foundation
import Network
import Security

// All callbacks, including TLS verification, run on the module's serial
// queue. A cancelled request never starts again, and a socket never replays keys.
private final class Link: @unchecked Sendable {
  private var connection: NWConnection!
  private let socket: Bool
  private let emit: ([String: Any]) -> Void
  private let finished: () -> Void
  private let promise: Promise
  private var done = false
  private var verified = false
  // What a connection that ends before it is verified says of the Mac.
  private var refusal = "OFFLINE"
  private var queuedBytes = 0
  private var reply = Reply()

  init(target: Destination, route: String, token: String, body: String, promise: Promise, queue: DispatchQueue,
       emit: @escaping ([String: Any]) -> Void, finished: @escaping () -> Void) {
    self.socket = route == "events"
    self.emit = emit
    self.finished = finished
    self.promise = promise
    let tls = NWProtocolTLS.Options()
    let security = tls.securityProtocolOptions
    sec_protocol_options_set_min_tls_protocol_version(security, .TLSv12)
    sec_protocol_options_set_tls_resumption_enabled(security, false)
    sec_protocol_options_set_verify_block(security, { [weak self] _, trust, complete in
      guard let self, !self.done else { complete(false); return }
      let check = target.verify(sec_trust_copy_ref(trust).takeRetainedValue())
      self.verified = check == .valid
      self.refusal = check == .date ? "CERTIFICATE" : check == .mismatch ? "PIN" : "OFFLINE"
      complete(self.verified)
    }, queue)
    let tcp = NWProtocolTCP.Options()
    tcp.connectionTimeout = 10
    let parameters = NWParameters(tls: tls, tcp: tcp)
    parameters.preferNoProxies = true
    let endpoint: NWEndpoint
    if socket {
      let ws = NWProtocolWebSocket.Options()
      ws.maximumMessageSize = frameLimit
      ws.autoReplyPing = true
      ws.setAdditionalHeaders([("Authorization", "Bearer " + token)])
      parameters.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
      endpoint = .url(URL(string: "wss://\(target.ip):43871/v1/events")!)
    } else {
      endpoint = .hostPort(host: NWEndpoint.Host(target.ip), port: 43871)
    }
    connection = NWConnection(to: endpoint, using: parameters)
    connection.stateUpdateHandler = { [weak self] state in
      guard let self, !self.done else { return }
      switch state {
      case .ready:
        guard self.verified else { return self.end("PIN") }
        self.connection.stateUpdateHandler = { [weak self] state in
          switch state {
          case .failed, .cancelled, .waiting: self?.end()
          default: break
          }
        }
        if self.socket { self.receiveFrame() }
        else { self.post(target.ip, route, token, body) }
      case .failed, .cancelled, .waiting:
        self.end(self.refusal)
      default: break
      }
    }
    connection.start(queue: queue)
    if socket { promise.resolve() }
  }

  func end(_ reason: String = "OFFLINE", close: Int = 1006, result: (Int, String)? = nil) {
    guard !done else { return }
    done = true
    connection.stateUpdateHandler = nil
    connection.cancel()
    finished()
    if socket {
      if reason != "CANCELLED" { emit(["code": reason == "PIN" ? 4012 : reason == "CERTIFICATE" ? 4013 : close]) }
    } else if let (status, body) = result {
      promise.resolve(["status": status, "body": body] as [String: Any])
    } else {
      promise.reject(reason, "Unable to complete request")
    }
  }

  private func post(_ ip: String, _ route: String, _ token: String, _ body: String) {
    let data = Data((route == "ping" ? "{}" : body).utf8)
    var headers = ["POST /v1/\(route) HTTP/1.1", "Host: \(ip):43871", "Connection: close",
                   "Content-Type: application/json", "Content-Length: \(data.count)"]
    if !token.isEmpty { headers.append("Authorization: Bearer " + token) }
    var request = Data((headers.joined(separator: "\r\n") + "\r\n\r\n").utf8)
    request.append(data)
    connection.send(content: request, completion: .contentProcessed { [weak self] error in
      if error != nil { self?.end() } else { self?.receiveBody() }
    })
  }

  private func receiveBody() {
    guard !done else { return }
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self] data, _, complete, error in
      guard let self, !self.done else { return }
      do {
        if let data, let result = try self.reply.append(data) {
          self.end(result: result)
        } else if error != nil || complete {
          self.end()
        } else {
          self.receiveBody()
        }
      } catch Reply.Failure.oversized { self.end("TOO_LARGE") }
      catch { self.end("VERSION") }
    }
  }

  private func receiveFrame() {
    connection.receiveMessage { [weak self] data, context, complete, error in
      guard let self, !self.done else { return }
      guard complete,
            let frame = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
      else { return self.end() }
      let payload = data ?? Data()
      guard payload.count <= frameLimit else { return self.end(close: 1009) }
      switch frame.opcode {
      case .text:
        guard let text = String(data: payload, encoding: .utf8) else { return self.end(close: 1007) }
        self.emit(["value": text])
      case .binary:
        self.emit(["value": payload.base64EncodedString(), "binary": true])
      case .close:
        switch frame.closeCode {
        case .privateCode(let code), .applicationCode(let code): return self.end(close: Int(code))
        case .protocolCode(let code): return self.end(close: Int(code.rawValue))
        @unknown default: return self.end()
        }
      case .ping, .pong: break
      default: return self.end(close: 1002)
      }
      if error == nil { self.receiveFrame() } else { self.end() }
    }
  }

  func send(_ value: String, _ binary: Bool) throws {
    guard socket, verified, !done else { throw URLError(.notConnectedToInternet) }
    guard value.utf8.count < 100_000 else { return end(close: 1009) }
    let bytes: Data
    if binary {
      guard let payload = Data(base64Encoded: value) else { return end(close: 1002) }
      bytes = payload
    } else { bytes = Data(value.utf8) }
    let size = bytes.count
    guard queuedBytes + size <= frameLimit else { return end(close: 1009) }
    queuedBytes += size
    let frame = NWProtocolWebSocket.Metadata(opcode: binary ? .binary : .text)
    let context = NWConnection.ContentContext(identifier: "adar", metadata: [frame])
    connection.send(content: bytes, contentContext: context, isComplete: true, completion: .contentProcessed { [weak self] error in
      guard let self else { return }
      self.queuedBytes -= size
      if error != nil { self.end() }
    })
  }
}

public final class AdarTransportModule: Module {
  private let queue = DispatchQueue(label: "com.overlayon.adar.transport")
  private var links: [String: Link] = [:]

  private func start(_ id: String, _ ip: String, _ pin: String, _ route: String,
                     _ token: String, _ body: String, _ promise: Promise) {
    guard let target = Destination(ip, pin, route, token), body.utf8.count <= 6 * 1024 * 1024, links[id] == nil else {
      return promise.reject("INVALID", "Invalid destination or body")
    }
    links[id] = Link(target: target, route: route, token: token, body: body, promise: promise, queue: queue,
      emit: { [weak self] event in self?.sendEvent("onSocket", event.merging(["id": id]) { _, id in id }) },
      finished: { [weak self] in self?.links[id] = nil })
  }

  public func definition() -> ModuleDefinition {
    Name("AdarTransport")
    Events("onSocket")
    AsyncFunction("start") { (id: String, ip: String, pin: String, route: String, token: String, body: String, promise: Promise) in
      self.start(id, ip, pin, route, token, body, promise)
    }.runOnQueue(queue)
    AsyncFunction("cancel") { (id: String) in self.links[id]?.end("CANCELLED") }.runOnQueue(queue)
    AsyncFunction("send") { (id: String, body: String, binary: Bool) in
      guard let link = self.links[id] else { throw URLError(.notConnectedToInternet) }
      try link.send(body, binary)
    }.runOnQueue(queue)
    OnDestroy {
      self.queue.async {
        for link in Array(self.links.values) { link.end("CANCELLED") }
        self.links.removeAll()
      }
    }
  }
}
