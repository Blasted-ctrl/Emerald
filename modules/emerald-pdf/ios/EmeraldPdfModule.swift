import ExpoModulesCore
import PDFKit
import UIKit

struct PdfError: Error, CustomStringConvertible {
  let description: String
}

/// iOS implementation backed by PDFKit. Mirrors the Android module's API.
/// Not yet compiled or tested on a device (Emerald targets Android first).
public final class EmeraldPdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EmeraldPdf")

    AsyncFunction("getInfo") { (uri: URL) -> [String: Any] in
      let doc = try Self.open(uri)
      var pages: [[String: Double]] = []
      for i in 0..<doc.pageCount {
        let bounds = doc.page(at: i)?.bounds(for: .mediaBox) ?? .zero
        pages.append(["width": Double(bounds.width), "height": Double(bounds.height)])
      }
      return ["pageCount": doc.pageCount, "pages": pages, "textSupported": true]
    }

    AsyncFunction("renderPage") { (uri: URL, pageIndex: Int, pixelWidth: Int, outPath: URL) -> [String: Any] in
      let doc = try Self.open(uri)
      guard let page = doc.page(at: pageIndex) else { throw PdfError(description: "Page \(pageIndex + 1) does not exist") }
      let bounds = page.bounds(for: .mediaBox)
      let width = max(64, min(2400, pixelWidth))
      let height = Int(Double(width) * Double(bounds.height) / Double(max(1, bounds.width)))
      let size = CGSize(width: width, height: height)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      let image = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
        UIColor.white.setFill()
        ctx.fill(CGRect(origin: .zero, size: size))
        ctx.cgContext.translateBy(x: 0, y: size.height)
        ctx.cgContext.scaleBy(x: size.width / bounds.width, y: -size.height / bounds.height)
        page.draw(with: .mediaBox, to: ctx.cgContext)
      }
      guard let data = image.jpegData(compressionQuality: 0.9) else { throw PdfError(description: "Could not encode page image") }
      try FileManager.default.createDirectory(at: outPath.deletingLastPathComponent(), withIntermediateDirectories: true)
      try data.write(to: outPath)
      return ["uri": outPath.absoluteString, "width": width, "height": height]
    }

    AsyncFunction("extractText") { (uri: URL, pageIndex: Int) -> [String: Any] in
      let doc = try Self.open(uri)
      guard let page = doc.page(at: pageIndex) else { throw PdfError(description: "Page \(pageIndex + 1) does not exist") }
      return ["supported": true, "text": page.string ?? ""]
    }
  }

  private static func open(_ uri: URL) throws -> PDFDocument {
    guard let doc = PDFDocument(url: uri) else { throw PdfError(description: "\(uri.lastPathComponent) is not a readable PDF") }
    if doc.isLocked { throw PdfError(description: "\(uri.lastPathComponent) is password protected") }
    return doc
  }
}
