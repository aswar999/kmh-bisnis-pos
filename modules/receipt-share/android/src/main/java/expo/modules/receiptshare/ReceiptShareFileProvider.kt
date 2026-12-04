package expo.modules.receiptshare

import androidx.core.content.FileProvider

/** Kelas sendiri supaya tidak bentrok dengan FileProvider milik pustaka lain saat manifest digabung. */
class ReceiptShareFileProvider : FileProvider()
