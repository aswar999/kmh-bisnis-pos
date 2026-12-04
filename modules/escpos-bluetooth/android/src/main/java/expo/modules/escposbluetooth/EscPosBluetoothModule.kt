package expo.modules.escposbluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.UUID

/**
 * Cetak ESC/POS langsung ke printer thermal Bluetooth klasik (profil SPP / RFCOMM),
 * tanpa aplikasi pendamping. Printer harus sudah di-pairing di Pengaturan Bluetooth HP.
 */
class EscPosBluetoothModule : Module() {
  private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "Aplikasi belum siap", null)

  private fun adapter(): BluetoothAdapter? =
    (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  private fun hasConnectPermission(): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
      context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

  override fun definition() = ModuleDefinition {
    Name("EscPosBluetooth")

    AsyncFunction("isBluetoothEnabled") {
      adapter()?.isEnabled == true
    }

    /** Daftar perangkat yang sudah di-pairing: [{ name, address }] */
    @SuppressLint("MissingPermission")
    AsyncFunction("getPairedDevices") {
      if (!hasConnectPermission()) {
        throw CodedException("ERR_PERMISSION", "Izin Bluetooth belum diberikan", null)
      }
      val bt = adapter() ?: throw CodedException("ERR_NO_BLUETOOTH", "HP ini tidak punya Bluetooth", null)
      if (!bt.isEnabled) {
        throw CodedException("ERR_BLUETOOTH_OFF", "Bluetooth HP sedang mati", null)
      }
      bt.bondedDevices.map { device ->
        mapOf("name" to (device.name ?: device.address), "address" to device.address)
      }
    }

    /**
     * Ubah gambar (PNG/JPEG base64) menjadi perintah gambar raster ESC/POS (GS v 0), hitam putih
     * dengan dithering, diperkecil supaya muat di maxWidth x maxHeight titik. Bagian transparan
     * dianggap putih. Hasilnya dipecah per 64 baris agar printer murah tidak kehabisan buffer.
     */
    AsyncFunction("rasterizeImage") { base64: String, maxWidth: Int, maxHeight: Int ->
      val data = Base64.decode(base64, Base64.DEFAULT)
      val src = BitmapFactory.decodeByteArray(data, 0, data.size)
        ?: throw CodedException("ERR_IMAGE", "Logo tidak bisa dibaca", null)
      val scale = minOf(1f, maxWidth.toFloat() / src.width, maxHeight.toFloat() / src.height)
      val w = maxOf(1, (src.width * scale).toInt())
      val h = maxOf(1, (src.height * scale).toInt())
      val bmp = if (w == src.width && h == src.height) src else Bitmap.createScaledBitmap(src, w, h, true)

      val pixels = IntArray(w * h)
      bmp.getPixels(pixels, 0, w, 0, 0, w, h)
      val gray = FloatArray(w * h)
      for (i in pixels.indices) {
        val p = pixels[i]
        val a = ((p ushr 24) and 0xff) / 255f
        val lum = 0.299f * ((p shr 16) and 0xff) + 0.587f * ((p shr 8) and 0xff) + 0.114f * (p and 0xff)
        gray[i] = lum * a + 255f * (1f - a)
      }

      val bytesPerRow = (w + 7) / 8
      val bits = ByteArray(bytesPerRow * h)
      for (y in 0 until h) {
        for (x in 0 until w) {
          val i = y * w + x
          val old = gray[i]
          val black = old < 128f
          val err = old - (if (black) 0f else 255f)
          if (black) {
            val idx = y * bytesPerRow + x / 8
            bits[idx] = (bits[idx].toInt() or (0x80 ushr (x % 8))).toByte()
          }
          // Floyd-Steinberg: sebarkan sisa ke tetangga
          if (x + 1 < w) gray[i + 1] += err * 7 / 16
          if (y + 1 < h) {
            if (x > 0) gray[i + w - 1] += err * 3 / 16
            gray[i + w] += err * 5 / 16
            if (x + 1 < w) gray[i + w + 1] += err * 1 / 16
          }
        }
      }

      val out = java.io.ByteArrayOutputStream()
      var row = 0
      while (row < h) {
        val band = minOf(64, h - row)
        out.write(byteArrayOf(0x1D, 0x76, 0x30, 0x00,
          (bytesPerRow and 0xff).toByte(), ((bytesPerRow shr 8) and 0xff).toByte(),
          (band and 0xff).toByte(), ((band shr 8) and 0xff).toByte()))
        out.write(bits, row * bytesPerRow, band * bytesPerRow)
        row += band
      }
      Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    /** Kirim byte ESC/POS (base64) ke printer, lalu tutup koneksi. */
    @SuppressLint("MissingPermission")
    AsyncFunction("printBase64") { address: String, base64: String ->
      if (!hasConnectPermission()) {
        throw CodedException("ERR_PERMISSION", "Izin Bluetooth belum diberikan", null)
      }
      val bt = adapter() ?: throw CodedException("ERR_NO_BLUETOOTH", "HP ini tidak punya Bluetooth", null)
      if (!bt.isEnabled) {
        throw CodedException("ERR_BLUETOOTH_OFF", "Bluetooth HP sedang mati", null)
      }
      val bytes = Base64.decode(base64, Base64.DEFAULT)
      val device = bt.getRemoteDevice(address)
      // Pencarian perangkat memperlambat dan sering menggagalkan koneksi RFCOMM.
      bt.cancelDiscovery()

      var socket: BluetoothSocket? = null
      try {
        val secure = device.createRfcommSocketToServiceRecord(sppUuid)
        socket = try {
          secure.connect()
          secure
        } catch (first: IOException) {
          // Sebagian printer murah hanya mau koneksi tanpa enkripsi.
          try { secure.close() } catch (_: IOException) {}
          device.createInsecureRfcommSocketToServiceRecord(sppUuid).also { it.connect() }
        }
        val out = socket!!.outputStream
        // Kirim bertahap agar buffer printer kecil tidak kepenuhan.
        var offset = 0
        while (offset < bytes.size) {
          val len = minOf(512, bytes.size - offset)
          out.write(bytes, offset, len)
          out.flush()
          offset += len
          Thread.sleep(20)
        }
        // Beri waktu printer menerima sisa data sebelum koneksi ditutup.
        Thread.sleep(300)
        true
      } catch (e: IOException) {
        throw CodedException("ERR_PRINT_FAILED", "Printer tidak bisa dihubungi: ${e.message}", e)
      } finally {
        try { socket?.close() } catch (_: IOException) {}
      }
    }
  }
}
