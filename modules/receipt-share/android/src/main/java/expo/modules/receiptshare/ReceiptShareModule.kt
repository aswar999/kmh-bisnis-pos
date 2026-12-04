package expo.modules.receiptshare

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Membagikan gambar struk bersama teksnya dalam satu kiriman.
 * Di WhatsApp, teks menjadi keterangan gambar, jadi tetap bisa dibaca pembaca layar.
 */
class ReceiptShareModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "Aplikasi belum siap", null)

  private fun isInstalled(pkg: String): Boolean =
    try {
      context.packageManager.getPackageInfo(pkg, 0)
      true
    } catch (_: PackageManager.NameNotFoundException) {
      false
    }

  override fun definition() = ModuleDefinition {
    Name("ReceiptShare")

    /** Paket WhatsApp yang terpasang: "com.whatsapp" dan/atau "com.whatsapp.w4b". */
    AsyncFunction("installedWhatsApp") {
      listOf("com.whatsapp", "com.whatsapp.w4b").filter { isInstalled(it) }
    }

    /**
     * fileUri: file PNG (file://...). text: isi struk yang mudah dibaca.
     * phone: nomor tujuan format 62..., boleh kosong. whatsappPackage: paket tujuan, boleh kosong
     * untuk menampilkan pilihan aplikasi.
     */
    AsyncFunction("shareImage") { fileUri: String, text: String, phone: String?, whatsappPackage: String? ->
      val source = File(Uri.parse(fileUri).path ?: throw CodedException("ERR_FILE", "Gambar struk tidak ditemukan", null))
      if (!source.exists()) throw CodedException("ERR_FILE", "Gambar struk tidak ditemukan", null)

      val dir = File(context.cacheDir, "peka-receipts").apply { mkdirs() }
      // Hapus gambar struk lama supaya tidak menumpuk
      dir.listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 86_400_000L) it.delete() }
      val target = File(dir, "struk-${System.currentTimeMillis()}.png")
      source.copyTo(target, overwrite = true)

      val uri = FileProvider.getUriForFile(context, "${context.packageName}.receiptshare", target)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_TEXT, text)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (!whatsappPackage.isNullOrBlank()) {
          setPackage(whatsappPackage)
          // Langsung membuka obrolan nomor pembeli bila diisi
          if (!phone.isNullOrBlank()) putExtra("jid", "$phone@s.whatsapp.net")
        }
      }
      val intent = if (whatsappPackage.isNullOrBlank()) Intent.createChooser(send, "Kirim struk") else send
      val activity = appContext.currentActivity
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    }
  }
}
