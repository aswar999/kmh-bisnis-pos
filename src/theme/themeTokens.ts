import { ContrastTheme, FontScaleChoice } from '../types/models';

/** Atkinson Hyperlegible Next, dimuat di App.tsx. Tiap ketebalan adalah keluarga huruf sendiri. */
export const FONT = {
  regular: 'AtkinsonHyperlegibleNext_400Regular',
  semibold: 'AtkinsonHyperlegibleNext_600SemiBold',
  bold: 'AtkinsonHyperlegibleNext_700Bold',
} as const;

export interface ThemePalette {
  bgPage: string;
  bgSurface: string;
  bgElevated: string;
  bgAccentSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  primary: string;
  onPrimary: string;
  successBg: string;
  successText: string;
  successBorder: string;
  warnBg: string;
  warnText: string;
  warnBorder: string;
  dangerBg: string;
  dangerText: string;
  dangerBorder: string;
  /** Lapisan gelap di belakang lembar dan dialog. */
  scrim: string;
}

export function getThemePalette(theme: ContrastTheme): ThemePalette {
  if (theme === 'yellow_black') {
    return {
      bgPage: '#000000',
      bgSurface: '#0D0D00',
      bgElevated: '#1C1C00',
      bgAccentSoft: '#292900',
      textPrimary: '#FFFF00',
      textSecondary: '#FFF59D',
      textMuted: '#FDE047',
      border: '#EAB308',
      borderStrong: '#FFFF00',
      primary: '#FFFF00',
      onPrimary: '#000000',
      successBg: '#002400',
      successText: '#7FFF00',
      successBorder: '#7FFF00',
      warnBg: '#2B1D00',
      warnText: '#FFFF00',
      warnBorder: '#FFFF00',
      dangerBg: '#2E0000',
      dangerText: '#FF9999',
      dangerBorder: '#FF6666',
      scrim: 'rgba(0,0,0,0.65)',
    };
  }

  if (theme === 'high_dark') {
    return {
      bgPage: '#09090B',
      bgSurface: '#151519',
      bgElevated: '#222228',
      bgAccentSoft: '#2D1215',
      textPrimary: '#FAFAFA',
      textSecondary: '#E4E4E7',
      textMuted: '#D4D4D8',
      border: '#71717A',
      borderStrong: '#FAFAFA',
      primary: '#FCA5A5',
      onPrimary: '#09090B',
      successBg: '#052E16',
      successText: '#86EFAC',
      successBorder: '#4ADE80',
      warnBg: '#422006',
      warnText: '#FDE047',
      warnBorder: '#FACC15',
      dangerBg: '#450A0A',
      dangerText: '#FECACA',
      dangerBorder: '#F87171',
      scrim: 'rgba(0,0,0,0.65)',
    };
  }

  // Default: PeKa Warm Accessible Light (rasio kontras WCAG 2.2 AA/AAA >= 7:1 untuk teks utama)
  return {
    bgPage: '#F6F5F2',
    bgSurface: '#FFFFFF',
    bgElevated: '#EFECE6',
    bgAccentSoft: '#FEF2F2',
    textPrimary: '#141413',
    textSecondary: '#383532',
    textMuted: '#44403C',
    border: '#A8A29E',
    borderStrong: '#292524',
    primary: '#991B1B',
    onPrimary: '#FFFFFF',
    successBg: '#ECFDF5',
    successText: '#065F46',
    successBorder: '#059669',
    warnBg: '#FFFBEB',
    warnText: '#78350F',
    warnBorder: '#D97706',
    dangerBg: '#FEF2F2',
    dangerText: '#991B1B',
    dangerBorder: '#DC2626',
      scrim: 'rgba(0,0,0,0.65)',
  };
}

export function getScaleMultiplier(scale: FontScaleChoice): number {
  if (scale === 'large') return 1.15;
  if (scale === 'xlarge') return 1.3;
  return 1.0;
}

/** Tinggi bilah tab bawah (tanpa area aman HP), dipakai juga oleh kotak pesan. */
export const TAB_BAR_HEIGHT = 68;
