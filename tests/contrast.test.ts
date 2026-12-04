import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getThemePalette } from '../src/theme/themeTokens';
import { ContrastTheme } from '../src/types/models';

function lum(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const THEMES: ContrastTheme[] = ['kmh_light', 'high_dark', 'yellow_black'];

for (const t of THEMES) {
  test(`kontras teks tema ${t} minimal 7:1, tepi minimal 3:1`, () => {
    const p = getThemePalette(t);
    const pairs: [string, string, string, number][] = [];
    for (const bg of ['bgPage', 'bgSurface', 'bgElevated'] as const) {
      for (const fg of ['textPrimary', 'textSecondary', 'textMuted'] as const) pairs.push([fg, bg, p[fg], 7]);
      pairs.push(['borderStrong', bg, p.borderStrong, 3]);
    }
    pairs.push(['primary', 'bgAccentSoft', p.primary, 7]);
    pairs.push(['primary', 'bgSurface', p.primary, 7]);
    pairs.push(['onPrimary', 'primary', p.onPrimary, 7]);
    pairs.push(['successText', 'successBg', p.successText, 7]);
    pairs.push(['warnText', 'warnBg', p.warnText, 7]);
    pairs.push(['dangerText', 'dangerBg', p.dangerText, 7]);
    const fails = pairs
      .map(([fg, bgName, color, min]) => {
        const bgColor = bgName in p ? p[bgName as keyof typeof p] : bgName;
        const r = ratio(color, bgColor);
        return r < min ? `${fg} di ${bgName}: ${r.toFixed(2)} (min ${min})` : null;
      })
      .filter(Boolean);
    assert.deepEqual(fails, []);
  });
}
