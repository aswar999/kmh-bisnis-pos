package expo.modules.escposbluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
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
