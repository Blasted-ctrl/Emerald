package expo.modules.emeraldpdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.annotation.RequiresApi
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

class PdfException(message: String, cause: Throwable? = null) :
  CodedException("ERR_EMERALD_PDF", message, cause)

/**
 * Renders PDF pages to images and extracts page text using the platform's
 * built-in PdfRenderer. The original file is only ever opened read-only.
 */
class EmeraldPdfModule : Module() {
  // PdfRenderer is not thread-safe; serialise access.
  private val lock = Any()

  override fun definition() = ModuleDefinition {
    Name("EmeraldPdf")

    AsyncFunction("getInfo") { uri: String ->
      withRenderer(uri) { renderer ->
        val pages = ArrayList<Map<String, Any>>(renderer.pageCount)
        for (i in 0 until renderer.pageCount) {
          val page = renderer.openPage(i)
          try {
            pages.add(mapOf("width" to page.width.toDouble(), "height" to page.height.toDouble()))
          } finally {
            page.close()
          }
        }
        mapOf(
          "pageCount" to renderer.pageCount,
          "pages" to pages,
          "textSupported" to (Build.VERSION.SDK_INT >= 35)
        )
      }
    }

    AsyncFunction("renderPage") { uri: String, pageIndex: Int, pixelWidth: Int, outPath: String ->
      withRenderer(uri) { renderer ->
        if (pageIndex < 0 || pageIndex >= renderer.pageCount) {
          throw PdfException("Page ${pageIndex + 1} does not exist")
        }
        val page = renderer.openPage(pageIndex)
        try {
          // Cap the bitmap size: a 2400 px wide A4 page is ~32 MB while rendering.
          val width = pixelWidth.coerceIn(64, 2400)
          val height = (width.toDouble() * page.height / page.width).toInt().coerceIn(1, 6000)
          val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
          try {
            bitmap.eraseColor(Color.WHITE)
            val matrix = Matrix()
            matrix.setScale(width.toFloat() / page.width, height.toFloat() / page.height)
            page.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            val out = toFile(outPath)
            out.parentFile?.mkdirs()
            FileOutputStream(out).use { stream ->
              bitmap.compress(Bitmap.CompressFormat.JPEG, 90, stream)
            }
            mapOf("uri" to Uri.fromFile(out).toString(), "width" to width, "height" to height)
          } finally {
            bitmap.recycle()
          }
        } finally {
          page.close()
        }
      }
    }

    AsyncFunction("extractText") { uri: String, pageIndex: Int ->
      if (Build.VERSION.SDK_INT < 35) {
        mapOf("supported" to false, "text" to "")
      } else {
        withRenderer(uri) { renderer ->
          if (pageIndex < 0 || pageIndex >= renderer.pageCount) {
            throw PdfException("Page ${pageIndex + 1} does not exist")
          }
          mapOf("supported" to true, "text" to pageText(renderer, pageIndex))
        }
      }
    }
  }

  @RequiresApi(35)
  private fun pageText(renderer: PdfRenderer, pageIndex: Int): String {
    val page = renderer.openPage(pageIndex)
    try {
      return page.textContents.joinToString("\n") { it.text }
    } finally {
      page.close()
    }
  }

  private fun toFile(uriOrPath: String): File {
    val path = if (uriOrPath.startsWith("file:")) Uri.parse(uriOrPath).path else uriOrPath
    return File(path ?: throw PdfException("Invalid file path: $uriOrPath"))
  }

  private fun <T> withRenderer(uri: String, block: (PdfRenderer) -> T): T {
    val file = toFile(uri)
    if (!file.exists()) throw PdfException("The PDF file is missing: ${file.name}")
    synchronized(lock) {
      val descriptor = try {
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
      } catch (e: Exception) {
        throw PdfException("Could not open ${file.name}", e)
      }
      try {
        val renderer = try {
          PdfRenderer(descriptor)
        } catch (e: SecurityException) {
          throw PdfException("${file.name} is password protected", e)
        } catch (e: Exception) {
          throw PdfException("${file.name} is not a readable PDF", e)
        }
        try {
          return block(renderer)
        } finally {
          renderer.close()
        }
      } finally {
        descriptor.close()
      }
    }
  }
}
