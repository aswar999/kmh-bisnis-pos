package expo.modules.nativetextfield

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * EditText Android asli yang dibungkus untuk React Native.
 *
 * Tujuannya meniru perilaku kolom isian aplikasi native (WhatsApp, dll.):
 * - Label dipasang sebagai hint EditText, tanpa contentDescription, sehingga TalkBack
 *   membaca persis seperti kolom native ("Nama menu, kotak edit").
 * - Tombol aksi keyboard (Berikutnya / Selesai / Cari) diatur lewat imeOptions asli.
 * - Kursor, seleksi, salin-tempel, dan gerakan TalkBack ditangani sepenuhnya oleh Android.
 */
class NativeTextFieldView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // Biarkan Android yang mengukur & menata EditText di dalam kotak yang ditentukan Yoga.
  override val shouldUseAndroidLayout = true

  val onChangeText by EventDispatcher()
  val onSubmit by EventDispatcher()
  val onFocusChange by EventDispatcher()

  private var suppressChangeEvent = false
  private var nativeEventCount = 0

  // Nilai dari JS diterapkan setelah semua prop selesai di-update (lihat applyPendingValue).
  private var pendingValue: String? = null
  private var pendingEventCount = 0

  private var inputKind = "text"
  private var autoCapitalize = "sentences"
  private var multiline = false
  private var imeActionName = "done"

  private val inputMethodManager: InputMethodManager?
    get() = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager

  val editText: EditText = EditText(context).also { field ->
    field.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    // Bingkai, warna latar, dan sudut membulat digambar oleh style React Native di pembungkus.
    field.background = null
    val padH = dp(14f)
    val padV = dp(10f)
    field.setPadding(padH, padV, padH, padV)
    field.gravity = Gravity.CENTER_VERTICAL or Gravity.START
    field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
    field.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_FULLSCREEN
    field.isSingleLine = true

    field.addTextChangedListener(object : TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
      override fun afterTextChanged(s: Editable?) {
        if (suppressChangeEvent) return
        nativeEventCount += 1
        onChangeText(mapOf("text" to (s?.toString() ?: ""), "eventCount" to nativeEventCount))
      }
    })

    field.setOnEditorActionListener { _, actionId, event ->
      val isEnterKey = event != null &&
        event.keyCode == KeyEvent.KEYCODE_ENTER &&
        event.action == KeyEvent.ACTION_DOWN
      // Enter pada kolom banyak baris = baris baru, perilaku bawaan Android.
      if (multiline && (actionId == EditorInfo.IME_NULL || isEnterKey)) {
        return@setOnEditorActionListener false
      }
      onSubmit(mapOf("text" to (field.text?.toString() ?: "")))
      if (imeActionName == "next") {
        // Fokus berikutnya dipindahkan oleh JS (urutan form), keyboard tetap terbuka.
        true
      } else {
        hideKeyboardAndBlur()
        true
      }
    }

    field.setOnFocusChangeListener { _, hasFocus ->
      onFocusChange(mapOf("focused" to hasFocus, "text" to (field.text?.toString() ?: "")))
    }

    addView(field)
  }

  // ==================== Prop setter ====================

  fun setValue(value: String?) {
    pendingValue = value ?: ""
  }

  fun setMostRecentEventCount(count: Int?) {
    pendingEventCount = count ?: 0
  }

  /**
   * Menerapkan nilai dari JS hanya bila JS sudah melihat ketikan terakhir dari Android.
   * Tanpa ini, ketikan cepat bisa "mundur" karena nilai lama dari JS menimpa teks baru.
   */
  fun applyPendingValue() {
    val next = pendingValue ?: return
    pendingValue = null
    if (pendingEventCount < nativeEventCount) return
    val current = editText.text?.toString() ?: ""
    if (current == next) return
    suppressChangeEvent = true
    editText.setText(next)
    editText.setSelection(next.length)
    suppressChangeEvent = false
  }

  fun setHint(hint: String?) {
    editText.hint = hint ?: ""
  }

  fun setInputKind(kind: String?) {
    inputKind = kind ?: "text"
    applyInputType()
  }

  fun setAutoCapitalize(mode: String?) {
    autoCapitalize = mode ?: "sentences"
    applyInputType()
  }

  fun setMultiline(value: Boolean?) {
    multiline = value ?: false
    applyInputType()
  }

  fun setImeAction(action: String?) {
    imeActionName = action ?: "done"
    val ime = when (imeActionName) {
      "next" -> EditorInfo.IME_ACTION_NEXT
      "search" -> EditorInfo.IME_ACTION_SEARCH
      "go" -> EditorInfo.IME_ACTION_GO
      "send" -> EditorInfo.IME_ACTION_SEND
      else -> EditorInfo.IME_ACTION_DONE
    }
    val nextOptions = ime or EditorInfo.IME_FLAG_NO_FULLSCREEN
    if (editText.imeOptions != nextOptions) {
      editText.imeOptions = nextOptions
      // Perbarui tombol keyboard yang sedang tampil tanpa menutupnya.
      if (editText.hasFocus()) inputMethodManager?.restartInput(editText)
    }
  }

  fun setEditable(value: Boolean?) {
    val enabled = value ?: true
    editText.isEnabled = enabled
    editText.isFocusable = enabled
    editText.isFocusableInTouchMode = enabled
  }

  fun setFontSize(size: Double?) {
    editText.setTextSize(TypedValue.COMPLEX_UNIT_SP, (size ?: 16.0).toFloat())
  }

  fun setTextColor(color: String?) {
    parseColor(color)?.let { editText.setTextColor(it) }
  }

  fun setHintColor(color: String?) {
    parseColor(color)?.let { editText.setHintTextColor(it) }
  }

  fun setFontFamily(family: String?) {
    editText.typeface = if (family.isNullOrBlank()) {
      Typeface.DEFAULT
    } else {
      ReactFontManager.getInstance().getTypeface(family, Typeface.NORMAL, context.assets)
    }
  }

  // ==================== Fungsi yang dipanggil dari JS ====================

  fun focusAndShowKeyboard() {
    editText.requestFocus()
    editText.post {
      editText.setSelection(editText.text?.length ?: 0)
      inputMethodManager?.showSoftInput(editText, 0)
    }
  }

  fun hideKeyboardAndBlur() {
    inputMethodManager?.hideSoftInputFromWindow(editText.windowToken, 0)
    editText.clearFocus()
  }

  // ==================== Utilitas ====================

  private fun applyInputType() {
    val capFlag = when (autoCapitalize) {
      "none" -> 0
      "characters" -> InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
      "words" -> InputType.TYPE_TEXT_FLAG_CAP_WORDS
      else -> InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
    }
    val type = when (inputKind) {
      "number" -> InputType.TYPE_CLASS_NUMBER
      "decimal" -> InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
      "phone" -> InputType.TYPE_CLASS_PHONE
      "email" -> InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
      else -> InputType.TYPE_CLASS_TEXT or capFlag or
        (if (multiline) InputType.TYPE_TEXT_FLAG_MULTI_LINE else 0)
    }
    if (editText.inputType != type) editText.inputType = type
    if (multiline) {
      editText.isSingleLine = false
      editText.maxLines = 8
      editText.gravity = Gravity.TOP or Gravity.START
    } else {
      editText.isSingleLine = true
      editText.gravity = Gravity.CENTER_VERTICAL or Gravity.START
    }
  }

  private fun parseColor(color: String?): Int? =
    try {
      if (color.isNullOrBlank()) null else Color.parseColor(color)
    } catch (_: IllegalArgumentException) {
      null
    }

  private fun dp(value: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics).toInt()
}
