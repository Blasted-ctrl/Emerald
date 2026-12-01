Pod::Spec.new do |s|
  s.name           = 'EmeraldPdf'
  s.version        = '1.0.0'
  s.summary        = 'PDF page rendering and text extraction for Emerald'
  s.description    = 'Renders PDF pages to images and extracts page text with PDFKit.'
  s.license        = 'MIT'
  s.author         = 'Emerald'
  s.homepage       = 'https://github.com/Blasted-ctrl/Emerald'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
