import { AccessibilityInfo, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import {
  FALLBACK_OPTIONS,
  NewTicketInput,
  ReportContext,
  SupportApiError,
  TicketDetail,
  TicketOptions,
  TicketSummary,
  unwrapEnvelope,
} from '../utils/supportTicket';
import { getCurrentScreen } from './errorLog';

/**
 * Klien Tiket Bantuan. Servernya perantara Google Apps Script yang menyimpan tiket
 * sebagai GitHub Issue di repo private (tools/peka-support-relay).
 * PeKa tidak punya akun login, jadi tiap pemasangan dikenali dari nomor pemasangan
 * dan kunci rahasia acak yang dibuat sekali dan disimpan di HP.
 */

const INSTALL_KEY = 'peka_support_install_v1';
const NETWORK_MESSAGE =
  'Tidak bisa terhubung ke layanan bantuan. Periksa koneksi internet, lalu coba lagi.';

export function getSupportApiBase(): string {
  const extra = (Constants.expoConfig?.extra || {}) as { supportApiUrl?: string };
  return (process.env.EXPO_PUBLIC_SUPPORT_API_URL || extra.supportApiUrl || '').trim().replace(/\/+$/, '');
}

/** Aktif bila alamat perantara diisi (https, atau http lokal untuk uji). */
export function isSupportEnabled(): boolean {
  const base = getSupportApiBase();
  return /^https:\/\//.test(base) || /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?\//.test(`${base}/`);
}

interface InstallIdentity {
  id: string;
  secret: string;
}

let identity: InstallIdentity | null = null;

async function getIdentity(): Promise<InstallIdentity> {
  if (identity) return identity;
  try {
    const raw = await AsyncStorage.getItem(INSTALL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as InstallIdentity;
      if (parsed.id && parsed.secret) {
        identity = parsed;
        return parsed;
      }
    }
  } catch {
    // buat baru di bawah
  }
  const bytes = Crypto.getRandomBytes(32);
  const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const created = { id: Crypto.randomUUID(), secret };
  identity = created;
  try {
    await AsyncStorage.setItem(INSTALL_KEY, JSON.stringify(created));
  } catch {
    // tetap jalan untuk sesi ini
  }
  return created;
}

function deviceLabel(): { device: string; os: string } {
  const c = (Platform.constants || {}) as { Manufacturer?: string; Brand?: string; Model?: string };
  const device =
    Platform.OS === 'web'
      ? 'Browser web'
      : [c.Manufacturer || c.Brand, c.Model].filter(Boolean).join(' ') || Platform.OS;
  const os = Platform.OS === 'android' ? `Android API ${Platform.Version}` : `${Platform.OS} ${Platform.Version}`;
  return { device: device.slice(0, 100), os: os.slice(0, 40) };
}

function appVersion(): { version: string; build: string } {
  return {
    version: Application.nativeApplicationVersion || Constants.expoConfig?.version || '?',
    build: Application.nativeBuildVersion || '?',
  };
}

export async function collectReportContext(): Promise<ReportContext> {
  let screenReader = false;
  try {
    screenReader = await AccessibilityInfo.isScreenReaderEnabled();
  } catch {
    // tidak tersedia di semua platform
  }
  const { device, os } = deviceLabel();
  const { version, build } = appVersion();
  return {
    appVersion: version,
    buildVersion: build,
    device,
    os,
    screen: getCurrentScreen(),
    screenReader,
    reportedAt: new Date().toISOString(),
  };
}

/**
 * Semua permintaan dikirim sebagai satu POST berisi { action, install, app, ... }.
 * Apps Script tidak bisa membaca header permintaan, dan memakai text/plain menghindari
 * pemeriksaan CORS di versi web.
 */
async function request<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  if (!isSupportEnabled()) {
    throw new SupportApiError(0, 'disabled', 'Layanan bantuan belum diaktifkan oleh pengurus aplikasi.');
  }
  const install = await getIdentity();
  const { device, os } = deviceLabel();
  const { version, build } = appVersion();
  let res: Response;
  try {
    res = await fetch(getSupportApiBase(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, install, app: { version, build, os, device }, ...params }),
    });
  } catch {
    throw new SupportApiError(0, 'network', NETWORK_MESSAGE);
  }
  const json = await res.json().catch(() => null);
  return unwrapEnvelope<T>(res.status, json, NETWORK_MESSAGE);
}

export async function fetchTicketOptions(): Promise<TicketOptions> {
  const data = await request<Partial<TicketOptions>>('options');
  return {
    incident: Boolean(data.incident),
    categories: data.categories?.length ? data.categories : FALLBACK_OPTIONS.categories,
    priorities: data.priorities?.length ? data.priorities : FALLBACK_OPTIONS.priorities,
    oath: data.oath || FALLBACK_OPTIONS.oath,
  };
}

export function fetchTickets(): Promise<{ items: TicketSummary[]; incident: boolean }> {
  return request('list');
}

export function fetchTicket(id: number): Promise<TicketDetail> {
  return request('get', { id });
}

export function createTicket(input: NewTicketInput): Promise<{ id: number; message: string }> {
  return request('create', { ticket: input });
}

export function replyTicket(id: number, message: string): Promise<{ message: string }> {
  return request('reply', { id, message });
}

export function rateTicket(id: number, rating: number, feedback: string): Promise<{ message: string }> {
  return request('rate', { id, rating, feedback });
}
