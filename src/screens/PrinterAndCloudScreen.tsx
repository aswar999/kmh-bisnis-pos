import React, { useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11yButton,
  A11yCard,
  A11ySwitchRow,
  A11yField,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import {
  PairedBluetoothPrinter,
  printTestReceipt,
  scanPairedBluetoothPrinters,
} from '../services/bluetoothPrinter';
import {
  checkDrivePermissionRole,
  createKmhSpreadsheetDirect,
  extractSpreadsheetId,
} from '../services/googleSheetsDirectSync';
import { announceShort, notify, confirmAction } from '../services/a11yFeedback';
import { BusinessUnitType } from '../types/models';
import { formatWaktuSingkat } from '../utils/formatters';
import { SupportTicketsSheet } from '../components/SupportTicketsSheet';
import { DEMO_GROUPS, DEMO_SCENARIOS } from '../data/demoScenarios';
import { pickBusinessLogo } from '../services/businessLogo';
import { cue } from '../services/sounds';
import {
  applyInAppUpdate,
  AppUpdateInfo,
  checkForAppUpdates,
  getInstalledAppVersion,
} from '../services/inAppUpdater';

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_DISCOVERY = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
};

export type SettingsSection = 'usaha' | 'bantuan' | 'tampilan' | 'suara' | 'struk' | 'sinkron' | 'pembaruan' | 'data';

/**
 * Isi halaman Pengaturan. Tiap kelompok dibuka sebagai halaman sendiri dari daftar Pengaturan
 * (src/app/pengaturan/[bagian].tsx). Tanpa section, semua kelompok tampil (cadangan).
 */
export const PrinterAndCloudScreen: React.FC<{ section?: SettingsSection }> = ({ section }) => {
  const show = (k: SettingsSection) => !section || section === k;
  const {
    printer,
    a11y,
    sheetsConfig,
    updatePrinter,
    updateA11y,
    updateSheetsConfig,
    pushSyncToGoogleSheets,
    pullSyncFromGoogleSheets,
    resetDemoOrEmpty,
    state,
    updateBusinessName,
    addBusinessUnit,
    renameBusinessUnit,
  } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [businessNameDraft, setBusinessNameDraft] = useState(state.businessName);
  const [newUnitName, setNewUnitName] = useState('');
  const [unitErr, setUnitErr] = useState('');
  const [bugReportOpen, setBugReportOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [newUnitType, setNewUnitType] = useState<BusinessUnitType>('campuran');

  const [scannedDevices, setScannedDevices] = useState<PairedBluetoothPrinter[]>([]);
  const [printerMsg, setPrinterMsg] = useState<string>('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string>(
    sheetsConfig.lastSyncMessage || ''
  );
  const [updateCheckInfo, setUpdateCheckInfo] = useState<AppUpdateInfo | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string>('');
  const [downloadPct, setDownloadPct] = useState<number | null>(null);

  const redirectUri = AuthSession.makeRedirectUri({ scheme: 'kmhbisnis' });

  const handleGoogleOAuthLogin = async () => {
    const clientId =
      sheetsConfig.oauthClientIdAndroid.trim() || sheetsConfig.oauthClientIdWeb.trim();
    if (!clientId) {
      const msg =
        'Masuk dengan Google belum disiapkan. Fitur ini belum aktif di versi ini. Hubungi tim lewat Tiket Bantuan.';
      setSyncStatusMsg(msg);
      notify(msg, 'error');
      return;
    }

    try {
      const req = new AuthSession.AuthRequest({
        clientId,
        redirectUri,
        responseType: AuthSession.ResponseType.Token,
        scopes: [
          'https://www.googleapis.com/auth/spreadsheets',
          'https://www.googleapis.com/auth/drive.metadata.readonly',
          'https://www.googleapis.com/auth/drive.file',
        ],
      });
      const res = await req.promptAsync(GOOGLE_DISCOVERY);
      if (res.type === 'success' && res.authentication?.accessToken) {
        const expiresIn = res.authentication.expiresIn || 3600;
        updateSheetsConfig({
          accessToken: res.authentication.accessToken,
          accessTokenExpiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
        });
        const okMsg = 'Login Google berhasil! Token akses tersimpan.';
        setSyncStatusMsg(okMsg);
        notify(okMsg, 'success');
      }
    } catch (err) {
      setSyncStatusMsg(`Login Google gagal: ${String(err)}`);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bgPage }}
      contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
      keyboardShouldPersistTaps="handled"
    >

      {/* BAGIAN 0: PROFIL USAHA (UNTUK SEMUA JENIS USAHA) */}
      {show('usaha') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
          Profil Usaha
          </A11yText>
        ) : null}
        <A11yField
          label="Nama usaha"
          value={businessNameDraft}
          onChangeText={setBusinessNameDraft}
          onEndEditing={() => {
            const clean = businessNameDraft.trim();
            if (clean && clean !== state.businessName) {
              updateBusinessName(clean);
              notify('Nama usaha disimpan', 'success');
            }
          }}
        />
        <A11yText variant="body" bold style={{ marginBottom: 4 }}>
          Unit usaha ({state.units.length})
        </A11yText>
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          Pakai lebih dari satu unit bila usaha Anda punya beberapa cabang atau bidang, mis. Kedai
          Kopi dan Jasa Pijat. Usaha tunggal cukup satu unit.
        </A11yText>
        {state.units.map((u) => (
          <A11yField
            key={u.id}
            label={`Nama unit ${u.name}`}
            defaultValue={u.name}
            onEndEditing={(e) => {
              const v = e.nativeEvent.text.trim();
              if (v && v !== u.name) {
                renameBusinessUnit(u.id, v);
                announceShort(`Unit diganti menjadi ${v}`);
              }
            }}
          />
        ))}
        <A11yField
          label="Tambah unit baru"
          placeholder="mis. Cabang Kampus"
          value={newUnitName}
          error={unitErr}
          onChangeText={(v) => {
            setNewUnitName(v);
            setUnitErr('');
          }}
        />
        <View style={styles.wrapRow}>
          {(
            [
              { id: 'produk', label: 'Produk' },
              { id: 'jasa', label: 'Jasa' },
              { id: 'campuran', label: 'Produk & Jasa' },
            ] as { id: BusinessUnitType; label: string }[]
          ).map((t) => (
            <A11yButton
              key={t.id}
              compact
              variant="secondary"
              role="radio"
              selected={newUnitType === t.id}
              label={t.label}
              accessibilityLabel={`Jenis unit baru: ${t.label}`}
              onPress={() => setNewUnitType(t.id)}
              style={{ marginRight: 8, marginBottom: 8 }}
            />
          ))}
        </View>
        <A11yButton
          compact
          variant="outline"
          label="+ Tambah Unit"
          onPress={() => {
            if (!newUnitName.trim()) {
              setUnitErr('Isi nama unit terlebih dahulu');
              notify('Isi nama unit terlebih dahulu', 'error');
              return;
            }
            addBusinessUnit(newUnitName, newUnitType);
            notify(`Unit ${newUnitName.trim()} ditambahkan`, 'success');
            setNewUnitName('');
          }}
        />
      </A11yCard>
      ) : null}

      {show('bantuan') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
          Bantuan
          </A11yText>
        ) : null}
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          Ada yang salah, aplikasi tertutup sendiri, atau punya saran? Buat tiket, lalu tim membalas di sini.
        </A11yText>
        <A11yButton
          variant="secondary"
          label="Tiket Bantuan"
          accessibilityHint="Melihat tiket Anda atau membuat tiket baru untuk melaporkan masalah"
          onPress={() => setBugReportOpen(true)}
        />
      </A11yCard>
      ) : null}

      {show('tampilan') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
          Tema dan Ukuran
          </A11yText>
        ) : null}

        <A11yText variant="body" bold style={{ marginBottom: 6 }}>
          Tema warna
        </A11yText>
        <View style={styles.wrapRow}>
          {[
            { id: 'kmh_light', label: 'Terang' },
            { id: 'high_dark', label: 'Gelap' },
            { id: 'yellow_black', label: 'Kuning di atas hitam' },
          ].map((t) => (
            <A11yButton
              key={t.id}
              compact
              variant="secondary"
              role="radio"
              selected={a11y.theme === t.id}
              label={t.label}
              onPress={() => {
                updateA11y({ theme: t.id as typeof a11y.theme });
                announceShort(`Tema ${t.label} aktif`);
              }}
              style={{ marginRight: 8, marginBottom: 8 }}
            />
          ))}
        </View>

        <A11yText variant="body" bold style={{ marginBottom: 6 }}>
          Ukuran teks dan tombol
        </A11yText>
        <View style={styles.wrapRow}>
          {[
            { id: 'normal', label: 'Normal' },
            { id: 'large', label: 'Besar' },
            { id: 'xlarge', label: 'Sangat besar' },
          ].map((s) => (
            <A11yButton
              key={s.id}
              compact
              variant="secondary"
              role="radio"
              selected={a11y.fontScale === s.id}
              label={s.label}
              onPress={() => {
                updateA11y({ fontScale: s.id as typeof a11y.fontScale });
                announceShort(`Ukuran ${s.label}`);
              }}
              style={{ marginRight: 8, marginBottom: 8 }}
            />
          ))}
        </View>

        <A11ySwitchRow
          label="Huruf OpenDyslexic"
          description="Huruf khusus yang membantu sebagian pembaca disleksia."
          value={a11y.useDyslexicFont}
          onValueChange={(next) => updateA11y({ useDyslexicFont: next })}
        />
      </A11yCard>
      ) : null}

      {show('suara') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
          Suara dan Getar
          </A11yText>
        ) : null}
        <A11ySwitchRow
          label="Suara hasil tindakan"
          description="Bunyi pendek saat berhasil, gagal, atau transaksi lunas. Ikut mode senyap HP."
          value={a11y.soundEffects !== false}
          onValueChange={(next) => {
            updateA11y({ soundEffects: next });
            if (next) cue('success');
          }}
        />
        <A11ySwitchRow
          label="Getar"
          description="Getar pendek padanan setiap suara, juga saat suara dimatikan."
          value={a11y.hapticFeedback}
          onValueChange={(next) => updateA11y({ hapticFeedback: next })}
        />
      </A11yCard>
      ) : null}

      {/* BAGIAN 2: PRINTER THERMAL BLUETOOTH ESC/POS (58mm & 80mm ALA KASIR PINTAR) */}
      {show('struk') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 6 }}>
          Printer Bluetooth
          </A11yText>
        ) : null}
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
          Mendukung printer thermal tanpa tinta 58mm (32 karakter) & 80mm (48 karakter) seperti Eppos, Panda, VSC, Iware, RPP02N.
        </A11yText>

        <A11yText variant="body" bold style={{ marginBottom: 6 }}>
          Ukuran Kertas Printer:
        </A11yText>
        <View style={styles.wrapRow}>
          {[58, 80].map((w) => (
            <A11yButton
              key={w}
              compact
              variant="secondary"
              role="radio"
              selected={printer.paperWidth === w}
              label={`${w} mm (${w === 58 ? '32 karakter - Saku' : '48 karakter - Meja'})`}
              onPress={() => updatePrinter({ paperWidth: w as 58 | 80 })}
              style={{ marginRight: 8, marginBottom: 8 }}
            />
          ))}
        </View>

        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="outline"
            role="switch"
            selected={printer.autoPrintOnCheckout}
            accessibilityLabel="Cetak otomatis saat bayar lunas"
            label={`Cetak Otomatis Saat Bayar Lunas: ${printer.autoPrintOnCheckout ? 'YA' : 'TIDAK'}`}
            onPress={() =>
              updatePrinter({ autoPrintOnCheckout: !printer.autoPrintOnCheckout })
            }
            style={{ marginBottom: 10 }}
          />
        </View>

        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="secondary"
            label="Pindai Printer Bluetooth Ter-Pairing"
            onPress={async () => {
              const res = await scanPairedBluetoothPrinters();
              setScannedDevices(res.devices);
              setPrinterMsg(res.message);
              notify(res.message, res.ok ? 'success' : 'error');
            }}
            style={{ marginRight: 8, marginBottom: 8 }}
          />
          <A11yButton
            compact
            variant="primary"
            label="Tes Cetak Struk"
            onPress={async () => {
              const res = await printTestReceipt(printer);
              setPrinterMsg(res.message);
              notify(res.message, res.ok ? 'success' : 'error');
            }}
            style={{ marginBottom: 8 }}
          />
        </View>

        {scannedDevices.length > 0 ? (
          <View style={{ marginVertical: 8 }}>
            <A11yText variant="body" bold style={{ marginBottom: 6 }}>
              Pilih Printer Utama:
            </A11yText>
            {scannedDevices.map((d) => (
              <A11yButton
                key={d.address}
                compact
                variant="outline"
                role="radio"
                selected={printer.printerAddress === d.address}
                label={`${d.name || 'Printer Bluetooth'} (${d.address})`}
                onPress={() => {
                  updatePrinter({ printerName: d.name, printerAddress: d.address });
                  announceShort(`Printer ${d.name} dipilih`);
                }}
                style={{ marginBottom: 6 }}
              />
            ))}
          </View>
        ) : null}

        {printerMsg ? (
          <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
            Info Printer: {printerMsg}
          </A11yText>
        ) : null}

        <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
          Logo Usaha
        </A11yText>
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          {printer.logoBase64
            ? 'Logo sudah dipasang. Logo tampil di struk gambar WhatsApp dan di struk cetak.'
            : 'Belum ada logo. Pilih gambar logo dari galeri supaya tampil di struk.'}
        </A11yText>
        {printer.logoBase64 ? (
          <Image
            accessible
            accessibilityRole="image"
            accessibilityLabel="Logo usaha yang terpasang"
            source={{ uri: `data:image/png;base64,${printer.logoBase64}` }}
            style={styles.logoPreview}
            resizeMode="contain"
          />
        ) : null}
        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="outline"
            label={printer.logoBase64 ? 'Ganti Logo' : 'Pilih Logo dari Galeri'}
            onPress={async () => {
              try {
                const logo = await pickBusinessLogo();
                if (!logo) return;
                updatePrinter({ logoBase64: logo });
                notify('Logo usaha dipasang', 'success');
              } catch (err) {
                notify(`Logo gagal dipasang: ${err instanceof Error ? err.message : String(err)}`, 'error');
              }
            }}
            style={{ marginRight: 8, marginBottom: 8 }}
          />
          {printer.logoBase64 ? (
            <A11yButton
              compact
              variant="outline"
              label="Hapus Logo"
              onPress={async () => {
                const ok = await confirmAction('Hapus logo?', 'Struk akan dicetak tanpa logo.', 'Hapus Logo');
                if (!ok) return;
                updatePrinter({ logoBase64: undefined });
                notify('Logo dihapus', 'success');
              }}
              style={{ marginBottom: 8 }}
            />
          ) : null}
        </View>

        <A11yField
          label="Judul Header Struk"
          value={printer.shopHeaderName}
          onChangeText={(v) => updatePrinter({ shopHeaderName: v })}
        />
        <A11yField
          label="Subjudul Unit Usaha di Struk"
          value={printer.shopSubtitle}
          onChangeText={(v) => updatePrinter({ shopSubtitle: v })}
        />
        <A11yField
          label="Nomor Kontak WhatsApp di Struk"
          value={printer.shopPhone}
          onChangeText={(v) => updatePrinter({ shopPhone: v })}
        />
        <A11yField
          label="Pesan Penutup Struk"
          value={printer.footerMessage}
          onChangeText={(v) => updatePrinter({ footerMessage: v })}
        />
      </A11yCard>
      ) : null}

      {/* BAGIAN 3: SINKRONISASI LANGSUNG GOOGLE SHEETS REST API v4 (TANPA GOOGLE SCRIPT) */}
      {show('sinkron') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 6 }}>
          Cadangan ke Google Sheets
          </A11yText>
        ) : null}
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
          Simpan salinan data usaha ke Google Sheets di akun Google Anda, supaya aman bila HP hilang atau rusak. Orang yang hanya diberi izin melihat file itu bisa membaca laporan tanpa bisa mengubah data.
        </A11yText>

        <A11yButton
          compact
          variant="secondary"
          label="Masuk dengan Akun Google"
          onPress={handleGoogleOAuthLogin}
          style={{ marginBottom: 12 }}
        />

        <A11yButton
          compact
          variant="outline"
          role="switch"
          selected={devOpen}
          label={devOpen ? 'Sembunyikan Pengaturan Pengembang' : 'Pengaturan Pengembang'}
          onPress={() => setDevOpen((v) => !v)}
          style={{ marginBottom: 12 }}
        />
        {devOpen ? (
          <>
            <A11yField
              label="Client ID Google"
              helperText="Hanya untuk pengembang aplikasi. Pengguna biasa tidak perlu mengisi."
              placeholder="xxxx.apps.googleusercontent.com"
              value={sheetsConfig.oauthClientIdAndroid}
              onChangeText={(v) => updateSheetsConfig({ oauthClientIdAndroid: v })}
            />
            <A11yField
              label="Token Akses Google"
              helperText="Hanya untuk pengembang aplikasi."
              placeholder="ya29.a0..."
              value={sheetsConfig.accessToken}
              onChangeText={(v) => updateSheetsConfig({ accessToken: v, accessTokenExpiresAt: undefined })}
            />
          </>
        ) : null}

        <A11yField
          label="Link atau ID Google Spreadsheet"
          helperText="Kosongkan lalu tekan 'Buat Spreadsheet Baru Otomatis' jika belum punya file"
          placeholder="https://docs.google.com/spreadsheets/d/..."
          value={sheetsConfig.spreadsheetId}
          onChangeText={(v) =>
            updateSheetsConfig({ spreadsheetId: extractSpreadsheetId(v) })
          }
        />

        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="outline"
            disabled={syncBusy}
            label="Buat Spreadsheet Baru di Drive"
            onPress={async () => {
              setSyncBusy(true);
              const res = await createKmhSpreadsheetDirect(sheetsConfig.accessToken);
              if (res.ok && res.spreadsheetId) {
                updateSheetsConfig({
                  spreadsheetId: res.spreadsheetId,
                  spreadsheetUrl: res.spreadsheetUrl || '',
                  drivePermissionRole: 'editor',
                });
              }
              setSyncStatusMsg(res.message);
              notify(res.message, res.ok ? 'success' : 'error');
              setSyncBusy(false);
            }}
            style={{ marginRight: 8, marginBottom: 8 }}
          />

          <A11yButton
            compact
            variant="outline"
            disabled={syncBusy}
            label="Cek Hak Akses Drive"
            onPress={async () => {
              setSyncBusy(true);
              const res = await checkDrivePermissionRole(
                sheetsConfig.accessToken,
                extractSpreadsheetId(sheetsConfig.spreadsheetId)
              );
              if (res.ok) {
                updateSheetsConfig({
                  drivePermissionRole: res.canEdit ? 'editor' : 'reader',
                  spreadsheetUrl: res.webViewLink || sheetsConfig.spreadsheetUrl,
                });
              }
              setSyncStatusMsg(res.message);
              notify(res.message, res.ok ? 'success' : 'error');
              setSyncBusy(false);
            }}
            style={{ marginBottom: 8 }}
          />
        </View>

        <View style={styles.wrapRow}>
          <A11yButton
            variant="primary"
            disabled={syncBusy || sheetsConfig.drivePermissionRole === 'reader'}
            label={`Kirim ke Spreadsheet (${sheetsConfig.pendingSyncCount} antrean)`}
            onPress={async () => {
              setSyncBusy(true);
              const res = await pushSyncToGoogleSheets();
              setSyncStatusMsg(res.message);
              notify(res.message, res.ok ? 'success' : 'error');
              setSyncBusy(false);
            }}
            style={{ flex: 1, marginRight: 8, marginBottom: 8 }}
          />
          <A11yButton
            variant="secondary"
            disabled={syncBusy}
            label="Tarik Data Terbaru"
            onPress={async () => {
              setSyncBusy(true);
              const res = await pullSyncFromGoogleSheets((summary) =>
                confirmAction('Ganti data di HP?', summary, 'Ganti Data di HP')
              );
              setSyncStatusMsg(res.message);
              notify(res.message, res.ok ? 'success' : res.cancelled ? 'info' : 'error');
              setSyncBusy(false);
            }}
            style={{ flex: 1, marginBottom: 8 }}
          />
        </View>

        {sheetsConfig.spreadsheetUrl ? (
          <A11yButton
            compact
            variant="outline"
            label="Buka File Google Spreadsheet di Browser/Drive"
            onPress={() => Linking.openURL(sheetsConfig.spreadsheetUrl)}
            style={{ marginBottom: 8 }}
          />
        ) : null}

        {sheetsConfig.lastSyncedAt ? (
          <A11yText variant="caption" color={palette.textSecondary}>
            Sinkronisasi terakhir: {formatWaktuSingkat(sheetsConfig.lastSyncedAt)} | Hak akses:{' '}
            {sheetsConfig.drivePermissionRole.toUpperCase()}
          </A11yText>
        ) : null}

        {syncStatusMsg ? (
          <A11yText variant="caption" bold style={{ marginTop: 6 }}>
            Status Cloud: {syncStatusMsg}
          </A11yText>
        ) : null}
      </A11yCard>
      ) : null}

      {/* BAGIAN 4: PEMBARUAN APLIKASI LANGSUNG DARI DALAM APLIKASI (GITHUB & OTA) */}
      {show('pembaruan') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 6 }}>
          Pembaruan Aplikasi
          </A11yText>
        ) : null}
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
          Versi terpasang saat ini: v{getInstalledAppVersion()}. Aplikasi dapat memperbarui dirinya langsung dari dalam layar ini tanpa perlu membuka browser atau mengunduh ulang secara manual.
        </A11yText>

        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="secondary"
            disabled={downloadPct !== null}
            label="Cek Pembaruan"
            onPress={async () => {
              setUpdateStatusMsg('Memeriksa versi terbaru...');
              const info = await checkForAppUpdates();
              setUpdateCheckInfo(info.hasUpdate ? info : null);
              setUpdateStatusMsg(info.message);
              notify(info.message, info.hasUpdate ? 'info' : 'success', info.hasUpdate ? 'notify' : false);
            }}
            style={{ marginRight: 8, marginBottom: 8 }}
          />

          {updateCheckInfo && updateCheckInfo.hasUpdate ? (
            <A11yButton
              compact
              variant="primary"
              disabled={downloadPct !== null}
              label={
                downloadPct !== null
                  ? `Mengunduh ${downloadPct}%...`
                  : `Pasang Versi ${updateCheckInfo.latestVersion} Sekarang`
              }
              onPress={async () => {
                setDownloadPct(0);
                const res = await applyInAppUpdate(updateCheckInfo, (p) =>
                  setDownloadPct(p)
                );
                setDownloadPct(null);
                setUpdateStatusMsg(res.message);
                notify(res.message, res.ok ? 'success' : 'error');
              }}
              style={{ marginBottom: 8 }}
            />
          ) : null}
        </View>

        {updateStatusMsg ? (
          <A11yText variant="caption" bold style={{ marginTop: 4 }}>
            Status Update: {updateStatusMsg}
          </A11yText>
        ) : null}
      </A11yCard>
      ) : null}

      {/* BAGIAN 5: DATA CONTOH VS MULAI PEMBUKUAN BERSIH */}
      {show('data') ? (
      <A11yCard>
        {/* Judul kartu hanya di tampilan gabungan; halaman sendiri sudah punya judul di kepala */}
        {!section ? (
          <A11yText variant="section" isHeader style={{ marginBottom: 6 }}>
          Data Simulasi dan Pengosongan
          </A11yText>
        ) : null}
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
          Simulasi usaha produk, jasa, atau keduanya berguna untuk belajar memakai fitur kasir dan
          laporan. Semua tombol di bawah MENGHAPUS semua data yang ada sekarang.
        </A11yText>
        {DEMO_GROUPS.map((group) => (
          <View key={group} style={{ marginBottom: 4 }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
              {group}
            </A11yText>
            <View style={styles.wrapRow}>
              {DEMO_SCENARIOS.filter((sc) => sc.group === group).map((sc) => (
                <A11yButton
                  key={sc.id}
                  compact
                  variant="outline"
                  label={sc.label.includes('Besar') ? 'Skala Besar' : 'Skala Kecil'}
                  accessibilityLabel={`Simulasi ${sc.label}`}
                  accessibilityHint={sc.description}
                  onPress={async () => {
                    const ok = await confirmAction(
                      `Ganti dengan simulasi ${sc.label}?`,
                      `${sc.description} Semua produk, stok, dan transaksi saat ini akan dihapus dan diganti data simulasi. Tindakan ini tidak bisa dibatalkan.`,
                      'Hapus & Muat Simulasi'
                    );
                    if (!ok) return;
                    resetDemoOrEmpty('demo', sc.id);
                    notify(`Simulasi ${sc.label} dimuat`, 'success');
                  }}
                  style={{ marginRight: 8, marginBottom: 8 }}
                />
              ))}
            </View>
          </View>
        ))}
        <View style={styles.wrapRow}>
          <A11yButton
            compact
            variant="danger"
            label="Mulai Pembukuan Kosong"
            onPress={async () => {
              const ok = await confirmAction(
                'Hapus semua data?',
                'Semua produk, bahan, stok, dan transaksi akan dihapus. Nama usaha tetap. Tindakan ini tidak bisa dibatalkan.',
                'Hapus Semua'
              );
              if (!ok) return;
              resetDemoOrEmpty('clean');
              notify('Semua data dikosongkan, siap untuk pembukuan nyata', 'success');
            }}
            style={{ marginBottom: 8 }}
          />
        </View>
      </A11yCard>
      ) : null}

      <SupportTicketsSheet visible={bugReportOpen} onClose={() => setBugReportOpen(false)} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  // Pratinjau logo seperti di kertas struk: selalu putih, apa pun temanya.
  logoPreview: {
    width: 140,
    height: 90,
    marginBottom: 8,
    backgroundColor: '#ffffff',
    borderRadius: 8,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
});
