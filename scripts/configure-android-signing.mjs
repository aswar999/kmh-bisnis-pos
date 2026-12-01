import fs from 'node:fs';
import path from 'node:path';

const androidAppDir = path.resolve('android', 'app');
const buildGradlePath = path.join(androidAppDir, 'build.gradle');
const gradlePropsPath = path.resolve('android', 'gradle.properties');

// Pastikan alokasi RAM JVM memadai untuk Hermes & Gradle di GitHub Actions runner
if (fs.existsSync(gradlePropsPath)) {
  let props = fs.readFileSync(gradlePropsPath, 'utf8');
  if (props.includes('org.gradle.jvmargs=')) {
    props = props.replace(
      /org\.gradle\.jvmargs=.*/g,
      'org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8'
    );
  } else {
    props += '\norg.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8\n';
  }
  fs.writeFileSync(gradlePropsPath, props, 'utf8');
}

const b64 = process.env.KMH_KEYSTORE_BASE64 || '';
if (!b64.trim()) {
  console.log('ℹ️ KMH_KEYSTORE_BASE64 tidak ditemukan, menggunakan signing bawaan.');
  process.exit(0);
}

const keystorePath = path.join(androidAppDir, 'kmh-release.keystore');
fs.writeFileSync(keystorePath, Buffer.from(b64.trim(), 'base64'));
console.log('✅ Keystore rilis KMH ditulis ke android/app/kmh-release.keystore');

if (!fs.existsSync(buildGradlePath)) {
  console.error('❌ android/app/build.gradle tidak ditemukan.');
  process.exit(1);
}

let gradle = fs.readFileSync(buildGradlePath, 'utf8');

const releaseSigningBlock = `
        kmhRelease {
            storeFile file('kmh-release.keystore')
            storePassword System.getenv('KMH_KEYSTORE_PASSWORD')
            keyAlias System.getenv('KMH_KEY_ALIAS')
            keyPassword System.getenv('KMH_KEY_PASSWORD')
        }`;

if (!gradle.includes('kmhRelease {')) {
  gradle = gradle.replace(
    /signingConfigs\s*\{/,
    `signingConfigs {${releaseSigningBlock}`
  );
  // Ganti signingConfigs.debug di dalam blok release menjadi signingConfigs.kmhRelease
  gradle = gradle.replace(
    /(release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
    '$1signingConfig signingConfigs.kmhRelease'
  );
  // Gunakan key yang sama pada debug (Dev Client) agar tanda tangan paket konsisten di HP pengembang
  gradle = gradle.replace(
    /(debug\s*\{[\s\S]*?)storeFile\s+file\(['"]debug\.keystore['"]\)[\s\S]*?keyPassword\s+['"]android['"]/,
    `$1storeFile file('kmh-release.keystore')
            storePassword System.getenv('KMH_KEYSTORE_PASSWORD')
            keyAlias System.getenv('KMH_KEY_ALIAS')
            keyPassword System.getenv('KMH_KEY_PASSWORD')`
  );
  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
  console.log('✅ Konfigurasi signingConfigs.kmhRelease berhasil diterapkan ke build.gradle');
}
