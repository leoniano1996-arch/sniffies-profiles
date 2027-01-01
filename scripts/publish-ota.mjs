#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'android/app/src/main/assets/scripts');
const OTA_DIR = path.join(ROOT, 'ota');
const OTA_SCRIPTS_DIR = path.join(OTA_DIR, 'scripts');
const MANIFEST_PATH = path.join(OTA_DIR, 'manifest.json');
const SIG_PATH = path.join(OTA_DIR, 'manifest.sig');

const DEFAULT_KEY_PATH = process.env.SNF_OTA_KEY || '/workspace/sniffies-work/keystore/ota-signing-key';
const RAW_BASE = 'https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ota/scripts/';
const PUBLIC_KEY_SPKI_B64 = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEGmcYPPVKfVG1Zaa/c140NGtofikBJZutAIH+txh21FvURWMK260NUmDktpyRtrs3n4+gtTzzD5zAx+BsanUFfw==';

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function parseVersionTag(code) {
  const m = code.match(/^\s*\/\/\s*@version\s+(.+)$/m);
  return m ? m[1].trim() : null;
}

function readGradleVersion() {
  const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle.kts'), 'utf8');
  const codeM = gradle.match(/versionCode\s*=\s*(\d+)/);
  const nameM = gradle.match(/versionName\s*=\s*"([^"]+)"/);
  return {
    versionCode: codeM ? parseInt(codeM[1], 10) : 18,
    versionName: nameM ? nameM[1] : '1.4.7',
  };
}

function verifyOta() {
  const manifestBytes = fs.readFileSync(MANIFEST_PATH);
  const sigB64 = fs.readFileSync(SIG_PATH, 'utf8').trim();
  const pubKey = crypto.createPublicKey({
    key: Buffer.from(PUBLIC_KEY_SPKI_B64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  const ok = crypto.verify('sha256', manifestBytes, pubKey, Buffer.from(sigB64, 'base64'));
  if (!ok) {
    console.error('FAIL: manifest.sig signature verification failed');
    process.exit(1);
  }
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  for (const s of manifest.scripts || []) {
    const f = path.join(OTA_SCRIPTS_DIR, s.file);
    const buf = fs.readFileSync(f);
    const actual = sha256Hex(buf);
    if (actual !== s.sha256) {
      console.error('FAIL: sha256 mismatch for', s.id, s.file);
      process.exit(1);
    }
  }
  console.log('OK: manifest signature and', (manifest.scripts || []).length, 'script hashes verified (set', manifest.scriptSetVersion + ')');
}

function publishOta(versionArg) {
  const { versionCode, versionName } = readGradleVersion();
  let setVersion = versionArg;
  if (!setVersion) {
    let nextPatch = 1;
    if (fs.existsSync(MANIFEST_PATH)) {
      try {
        const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
        const prevVer = String(prev.scriptSetVersion || '');
        if (prevVer.startsWith(versionName + '.')) {
          const n = parseInt(prevVer.slice(versionName.length + 1), 10);
          if (!Number.isNaN(n)) nextPatch = n + 1;
        }
      } catch (_) {}
    }
    setVersion = versionName + '.' + nextPatch;
  }

  fs.mkdirSync(OTA_SCRIPTS_DIR, { recursive: true });
  const assetManifest = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'manifest.json'), 'utf8'));
  const scripts = [];

  for (const entry of assetManifest.scripts) {
    const srcPath = path.join(ASSETS_DIR, entry.file);
    const dstPath = path.join(OTA_SCRIPTS_DIR, entry.file);
    const buf = fs.readFileSync(srcPath);
    fs.writeFileSync(dstPath, buf);
    const code = buf.toString('utf8');
    scripts.push({
      id: entry.id,
      file: entry.file,
      version: parseVersionTag(code) || versionName,
      sha256: sha256Hex(buf),
      url: RAW_BASE + entry.file,
      minAppVersionCode: versionCode,
    });
  }

  const manifestObj = {
    schema: 1,
    scriptSetVersion: setVersion,
    generatedAt: new Date().toISOString(),
    minAppVersionCode: versionCode,
    scripts,
  };
  const manifestText = JSON.stringify(manifestObj, null, 2) + '\n';
  const manifestBytes = Buffer.from(manifestText, 'utf8');
  fs.writeFileSync(MANIFEST_PATH, manifestBytes);

  if (!fs.existsSync(DEFAULT_KEY_PATH)) {
    console.error('Missing OTA private signing key at', DEFAULT_KEY_PATH);
    process.exit(1);
  }
  const privPem = fs.readFileSync(DEFAULT_KEY_PATH, 'utf8');
  const sig = crypto.sign('sha256', manifestBytes, privPem);
  fs.writeFileSync(SIG_PATH, sig.toString('base64') + '\n', 'utf8');
  console.log('Published OTA', setVersion, 'with', scripts.length, 'scripts to', OTA_DIR);
}

const args = process.argv.slice(2);
if (args.includes('--verify')) {
  verifyOta();
} else {
  const idx = args.indexOf('--version');
  const ver = idx >= 0 ? args[idx + 1] : null;
  publishOta(ver);
  verifyOta();
}
