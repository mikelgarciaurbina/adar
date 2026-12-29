Pod::Spec.new do |s|
  s.name           = 'AdarScanner'
  s.version        = '0.1.0'
  s.summary        = 'Camera preview and QR reader for Adar pairing'
  s.license        = 'MIT'
  s.author         = 'Mikel García'
  s.homepage       = 'https://github.com/mikelgarciaurbina/adar'
  s.source         = { :git => s.homepage + '.git' }
  s.platform       = :ios, '16.4'
  s.swift_version  = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'AVFoundation'
  s.source_files   = '**/*.swift'
end
