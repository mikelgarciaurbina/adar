import Foundation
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
