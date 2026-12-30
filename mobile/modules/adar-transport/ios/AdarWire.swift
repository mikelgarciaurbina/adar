import CryptoKit
import Foundation
import Security

// Trust a single paired Mac in this module only. This avoids making an ATS
// exception for the whole Tailscale address range (including in WebViews).
struct Destination: Sendable {
  let ip: String
  let pin: String
  static let routes = ["ping", "claim", "link", "snapshot", "read", "act", "result", "cancel", "checked", "events"]

  init?(_ ip: String, _ pin: String, _ route: String, _ token: String) {
    let parts = ip.split(separator: ".", omittingEmptySubsequences: false)
    let hex = CharacterSet(charactersIn: "0123456789abcdef")
    guard parts.count == 4, parts[0] == "100", (64...127).contains(Int(parts[1]) ?? -1),
          parts.allSatisfy({ part in UInt8(part).map { String($0) == part } == true }),
          Self.routes.contains(route),
          pin.utf8.count == 64 || (route == "ping" && pin.utf8.count == 24),
          pin.unicodeScalars.allSatisfy(hex.contains),
          (route == "ping" || route == "claim") ? token.isEmpty :
            (token.utf8.count == 64 && token.unicodeScalars.allSatisfy(hex.contains)) else { return nil }
    self.ip = ip
    self.pin = pin
  }

  /// The paired certificate can also be out of date, or this device's clock wrong.
  enum Check { case valid, mismatch, date }

  func verify(_ trust: SecTrust) -> Check {
    guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
          let leaf = chain.first else { return .mismatch }
    let digest = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
    let actual = digest.map { String(format: "%02x", $0) }.joined()
    // A shortened prefix is accepted only for an anonymous ping with no user input.
    guard actual.hasPrefix(pin),
          SecTrustSetNetworkFetchAllowed(trust, false) == errSecSuccess,
          SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, ip as CFString)) == errSecSuccess,
          SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
          SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess else { return .mismatch }
    var error: CFError?
    if SecTrustEvaluateWithError(trust, &error) { return .valid }
    let reason = error.map(CFErrorGetCode)
    return reason == Int(errSecCertificateExpired) || reason == Int(errSecCertificateNotValidYet) ? .date : .mismatch
  }
}

private let responseLimit = 16 * 1024 * 1024
let frameLimit = 2 * 1024 * 1024

// Exactly one length-delimited JSON response to one POST. No redirects,
// compression, trailers, cookies or ambiguous message framing. Read bounded
// chunks and never feed an unexpected endpoint's body to JavaScript.
struct Reply {
  enum Failure: Error { case invalid, oversized }
  private var buffer = Data()
  private var expected: Int?
  private var status = 0

  mutating func append(_ chunk: Data) throws -> (Int, String)? {
    buffer.append(chunk)
    if expected == nil {
      guard let end = buffer.range(of: Data([13, 10, 13, 10])) else {
        if buffer.count > 8192 { throw Failure.invalid }
        return nil
      }
      guard end.upperBound <= 8192, let headers = String(data: buffer[..<end.lowerBound], encoding: .ascii) else {
        throw Failure.invalid
      }
      let lines = headers.components(separatedBy: "\r\n")
      let first = lines[0].split(separator: " ")
      guard first.count >= 2, first[0] == "HTTP/1.1", let code = Int(first[1]),
            code == 200 || (400...599).contains(code) else { throw Failure.invalid }
      status = code
      var json = false
      for line in lines.dropFirst() {
        let parts = line.split(separator: ":", maxSplits: 1)
        guard parts.count == 2 else { throw Failure.invalid }
        let name = parts[0].lowercased()
        let value = parts[1].trimmingCharacters(in: .whitespaces)
        switch name {
        case "content-length":
          guard expected == nil, value.utf8.allSatisfy({ (48...57).contains($0) }),
                let size = Int(value), size > 0 else { throw Failure.invalid }
          guard size <= responseLimit else { throw Failure.oversized }
          expected = size
        case "content-type":
          let mime = value.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first
          guard !json, mime?.trimmingCharacters(in: .whitespaces).lowercased() == "application/json" else {
            throw Failure.invalid
          }
          json = true
        case "transfer-encoding", "content-encoding": throw Failure.invalid
        default: break
        }
      }
      guard json else { throw Failure.invalid }
      buffer.removeSubrange(..<end.upperBound)
    }
    guard let expected, buffer.count <= expected else { throw Failure.invalid }
    guard buffer.count == expected else { return nil }
    guard let body = String(data: buffer, encoding: .utf8) else { throw Failure.invalid }
    return (status, body)
  }
}
