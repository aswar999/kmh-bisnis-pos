package expo.modules.nativetextfield

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NativeTextFieldModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NativeTextField")

    View(NativeTextFieldView::class) {
      Events("onChangeText", "onSubmit", "onFocusChange")

      // value + mostRecentEventCount dikirim bersama agar ketikan cepat tidak tertimpa.
      Prop("value") { view: NativeTextFieldView, value: String? -> view.setValue(value) }
      Prop("mostRecentEventCount") { view: NativeTextFieldView, count: Int? ->
        view.setMostRecentEventCount(count)
      }
      Prop("hint") { view: NativeTextFieldView, hint: String? -> view.setHint(hint) }
      Prop("inputKind") { view: NativeTextFieldView, kind: String? -> view.setInputKind(kind) }
      Prop("autoCapitalize") { view: NativeTextFieldView, mode: String? -> view.setAutoCapitalize(mode) }
      Prop("multiline") { view: NativeTextFieldView, value: Boolean? -> view.setMultiline(value) }
      Prop("imeAction") { view: NativeTextFieldView, action: String? -> view.setImeAction(action) }
      Prop("editable") { view: NativeTextFieldView, value: Boolean? -> view.setEditable(value) }
      Prop("fontSize") { view: NativeTextFieldView, size: Double? -> view.setFontSize(size) }
      Prop("textColor") { view: NativeTextFieldView, color: String? -> view.setTextColor(color) }
      Prop("hintColor") { view: NativeTextFieldView, color: String? -> view.setHintColor(color) }
      Prop("fontFamily") { view: NativeTextFieldView, family: String? -> view.setFontFamily(family) }

      OnViewDidUpdateProps { view: NativeTextFieldView ->
        view.applyPendingValue()
      }

      AsyncFunction("focus") { view: NativeTextFieldView ->
        view.focusAndShowKeyboard()
      }
      AsyncFunction("blur") { view: NativeTextFieldView ->
        view.hideKeyboardAndBlur()
      }
    }
  }
}
