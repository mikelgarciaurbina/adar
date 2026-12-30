import CryptoKit
import Foundation
import Security
import XCTest
@testable import AdarWire

final class AdarWireTests: XCTestCase {
  private let ip = "100.64.0.5"
  private let pin = String(repeating: "1", count: 64)
  private let token = String(repeating: "f", count: 64)

  func testOnlyAnAnonymousProbeAcceptsAShortFingerprint() {
    let prefix = String(pin.prefix(24))
    XCTAssertNotNil(Destination(ip, prefix, "ping", ""))
    XCTAssertNotNil(Destination(ip, pin, "claim", ""))
    XCTAssertNil(Destination(ip, pin, "ping", token))
    XCTAssertNil(Destination(ip, pin, "claim", token))
    for route in ["claim", "link", "events", "read", "act"] {
      XCTAssertNil(Destination(ip, prefix, route, route == "claim" ? "" : token))
    }
    for route in ["link", "events", "act", "read", "result", "checked", "snapshot", "cancel"] {
      XCTAssertNotNil(Destination(ip, pin, route, token))
      XCTAssertNil(Destination(ip, pin, route, ""))
      XCTAssertNil(Destination(ip, pin, route, token + "\r\n"))
    }
  }

  // A throwaway certificate, valid from January to June 2024. Its key is gone.
  private let certificate = """
    MIIBpDCCAUqgAwIBAgIUJWz8rx3mwg8vj4CMFgq99bL4kLUwCgYIKoZIzj0EAwIwFjEUMBIGA1UEAwwLQWRhciBNb2JpbGUwHhcN
    MjQwMTAxMDAwMDAwWhcNMjQwNjAxMDAwMDAwWjAWMRQwEgYDVQQDDAtBZGFyIE1vYmlsZTBZMBMGByqGSM49AgEGCCqGSM49AwEH
    A0IABNabf4YpxlY4ATRFo64zmiW9cAyR2Etd9B3iz7cGU/+asGHn1vAcCpSC1w1mdvDO8eRafxctqpkt9TVAIEzNYTWjdjB0MB0G
    A1UdDgQWBBQg5SH6hGIOAA+YaNx3Yjl9juvdOzAfBgNVHSMEGDAWgBQg5SH6hGIOAA+YaNx3Yjl9juvdOzAPBgNVHREECDAGhwRk
    QAAFMBMGA1UdJQQMMAoGCCsGAQUFBwMBMAwGA1UdEwEB/wQCMAAwCgYIKoZIzj0EAwIDSAAwRQIhAK0tGeFN7SAiBGkMWzNBNG+Y
    tEF1BeJGCn61/s58lUk4AiAyyKt4DGpvEChSugQDqvhF/tqwvZqS32NY1DU9TEIW9A==
    """

  private func check(_ pin: String?, _ date: String, ip: String = "100.64.0.5") throws -> Destination.Check {
    let der = try XCTUnwrap(Data(base64Encoded: certificate, options: .ignoreUnknownCharacters))
    let leaf = try XCTUnwrap(SecCertificateCreateWithData(nil, der as CFData))
    let own = SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined()
    var trust: SecTrust?
    XCTAssertEqual(SecTrustCreateWithCertificates(leaf, SecPolicyCreateBasicX509(), &trust), errSecSuccess)
    XCTAssertEqual(SecTrustSetVerifyDate(try XCTUnwrap(trust), try XCTUnwrap(ISO8601DateFormatter().date(from: date)) as CFDate), errSecSuccess)
    return try XCTUnwrap(Destination(ip, pin ?? own, "act", token)).verify(try XCTUnwrap(trust))
  }

  func testAnExpiredCertificateIsNotAnotherMac() throws {
    XCTAssertEqual(try check(nil, "2024-03-01T00:00:00Z"), .valid)
    XCTAssertEqual(try check(nil, "2024-07-01T00:00:00Z"), .date)
    XCTAssertEqual(try check(nil, "2023-12-01T00:00:00Z"), .date)
    // A stranger's certificate stays a stranger's, also when it has expired.
    XCTAssertEqual(try check(pin, "2024-03-01T00:00:00Z"), .mismatch)
    XCTAssertEqual(try check(pin, "2024-07-01T00:00:00Z"), .mismatch)
    XCTAssertEqual(try check(nil, "2024-03-01T00:00:00Z", ip: "100.64.0.6"), .mismatch)
  }

  func testIPAndPathAreCanonical() {
    for address in ["100.64.0.0", "100.127.255.255"] {
      XCTAssertNotNil(Destination(address, pin, "events", token))
    }
    for address in ["127.0.0.1", "localhost", "100.63.255.255", "100.128.0.0", "100.64.00.1",
                    "100.64.0.256", "100.64.1.1:43871", "100.64.1.1/path", "100.112.0.1\n"] {
      XCTAssertNil(Destination(address, pin, "read", token))
    }
    XCTAssertNil(Destination(ip, pin, "read?query", token))
    XCTAssertNil(Destination(ip, pin, "read\r\n", token))
  }

  func testSplitHeadersAndUTF8BodyAtEveryByte() throws {
    let body = "{\"message\":\"Contraseña 🌱\"}"
    let packet = Data("HTTP/1.1 403 Forbidden\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: \(body.utf8.count)\r\n\r\n\(body)".utf8)
    for i in 1..<packet.count {
      var reply = Reply()
      XCTAssertNil(try reply.append(packet.prefix(i)))
      let (status, contents) = try XCTUnwrap(reply.append(Data(packet.dropFirst(i))))
      XCTAssertEqual(status, 403)
      XCTAssertEqual(contents, body)
    }
  }

  func testIncompleteResponseIsNeverAccepted() throws {
    var reply = Reply()
    XCTAssertNil(try reply.append(Data("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{".utf8)))
    XCTAssertEqual(try reply.append(Data("}".utf8))?.1, "{}")
  }

  func testRefusesUnexpectedOrAmbiguousResponses() {
    for invalid in [
      "200 OK\r\nContent-Length: 0", "200 OK\r\nContent-Length: -1", "200 OK\r\nContent-Length: 1",
      "200 OK\r\nContent-Length: 16777217", "200 OK\r\nTransfer-Encoding: chunked\r\nContent-Length: 2",
      "200 OK\r\nContent-Length: +2", "200 OK\r\nContent-Type: application/json\r\nContent-Length: 2",
      "200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2",
      "200 OK\r\nContent-Encoding: gzip\r\nContent-Length: 2", "200 OK\r\nContent-length: 2\r\nContent-Length: 2",
      "200 OK", "301 Redirect\r\nContent-Length: 2", "200 OK\r\nX-Long: \(String(repeating: "x", count: 8192))"
    ] {
      var reply = Reply()
      let packet = Data("HTTP/1.1 \(invalid)\r\nContent-Type: application/json\r\n\r\n{}".utf8)
      XCTAssertThrowsError(try reply.append(packet))
    }
  }

  func testInvalidUTF8IsNeverDecodedAsReplacementText() {
    var packet = Data("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 3\r\n\r\n".utf8)
    packet.append(contentsOf: [34, 255, 34])
    var reply = Reply()
    XCTAssertThrowsError(try reply.append(packet))
  }
}
