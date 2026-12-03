package expo.modules.uisounds

import android.media.AudioAttributes
import android.media.SoundPool
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Pemutar suara antarmuka memakai SoundPool dengan jenis "sonifikasi bantuan".
 * - Tidak meminta fokus audio, jadi TalkBack dan musik tidak terpotong.
 * - Tidak mengubah mode audio atau speaker, jadi suara ikut jalur aktif
 *   (headset Bluetooth, earphone, atau speaker) sama seperti TalkBack.
 * - Ikut mode senyap HP karena memakai volume suara sistem.
 */
class UiSoundsModule : Module() {
  private var pool: SoundPool? = null
  private val ids = mutableMapOf<String, Int>()
  private val ready = mutableSetOf<Int>()

  private fun pool(): SoundPool =
    pool ?: SoundPool.Builder()
      .setMaxStreams(3)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      .build()
      .also { p ->
        p.setOnLoadCompleteListener { _, sampleId, status -> if (status == 0) ready.add(sampleId) }
        pool = p
      }

  override fun definition() = ModuleDefinition {
    Name("UiSounds")

    /** name: nama suara. fileUri: file WAV lokal (file://...). */
    Function("load") { name: String, fileUri: String ->
      if (ids.containsKey(name)) return@Function true
      val path = fileUri.removePrefix("file://")
      ids[name] = pool().load(path, 1)
      true
    }

    /** Putar suara yang sudah dimuat. Mengembalikan false bila belum siap. */
    Function("play") { name: String, volume: Double ->
      val id = ids[name] ?: return@Function false
      if (!ready.contains(id)) return@Function false
      val v = volume.toFloat().coerceIn(0f, 1f)
      pool().play(id, v, v, 1, 0, 1f) != 0
    }

    OnDestroy {
      pool?.release()
      pool = null
      ids.clear()
      ready.clear()
    }
  }
}
