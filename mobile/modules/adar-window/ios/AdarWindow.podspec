Pod::Spec.new do |s|
  s.name           = 'AdarWindow'
  s.version        = '0.1.0'
  s.summary        = 'Adaptive window and physical keyboard support for Adar'
  s.license        = 'MIT'
  s.author         = 'Mikel García'
  s.homepage       = 'https://github.com/mikelgarciaurbina/adar'
  s.source         = { :git => s.homepage + '.git' }
  s.platform       = :ios, '16.4'
  s.swift_version  = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.swift'
end
