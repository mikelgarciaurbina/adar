// swift-tools-version: 5.9
import PackageDescription

// Exercise the parser and the destination checks without launching Expo.
let package = Package(
  name: "AdarWire",
  platforms: [.macOS(.v13), .iOS(.v16)],
  targets: [
    .target(name: "AdarWire", path: "ios", exclude: ["AdarTransportModule.swift", "AdarTransport.podspec"]),
    .testTarget(name: "AdarWireTests", dependencies: ["AdarWire"], path: "tests")
  ]
)
