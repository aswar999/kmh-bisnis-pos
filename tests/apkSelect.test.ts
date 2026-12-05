import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectReleaseApk } from '../src/utils/apkSelect';

const a = (name: string) => ({ name, browser_download_url: `https://contoh/${name}` });
const assets = [
  a('peka-release-v1.5.1.apk'),
  a('peka-release-v1.5.1-arm64-v8a.apk'),
  a('peka-release-v1.5.1-armeabi-v7a.apk'),
  a('peka-dev-client.apk'),
];

test('HP 64-bit mendapat APK arm64, HP 32-bit mendapat armeabi', () => {
  assert.equal(selectReleaseApk(assets, ['arm64-v8a', 'armeabi-v7a', 'armeabi'])!.name, 'peka-release-v1.5.1-arm64-v8a.apk');
  assert.equal(selectReleaseApk(assets, ['armeabi-v7a', 'armeabi'])!.name, 'peka-release-v1.5.1-armeabi-v7a.apk');
});

test('jenis prosesor tidak diketahui atau tidak ada APK-nya: APK universal, bukan dev-client', () => {
  assert.equal(selectReleaseApk(assets, null)!.name, 'peka-release-v1.5.1.apk');
  assert.equal(selectReleaseApk(assets, ['x86_64'])!.name, 'peka-release-v1.5.1.apk');
  assert.equal(selectReleaseApk([a('peka-dev-client.apk'), a('peka-release-v1.5.0.apk')], ['arm64-v8a'])!.name, 'peka-release-v1.5.0.apk', 'rilis lama tanpa APK per prosesor');
});
