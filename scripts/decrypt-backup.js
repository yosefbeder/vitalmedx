#!/usr/bin/env node
'use strict';
// v2.44 open an encrypted backup that came on Telegram:
//   node scripts/decrypt-backup.js backup-2026-12-14.db.gz.enc
// asks for the backup password, writes backup-2026-12-14.db next to it.
const fs = require('node:fs'), zlib = require('node:zlib'), crypto = require('node:crypto'), readline = require('node:readline');
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('اكتب اسم الملف: node scripts/decrypt-backup.js backup-....db.gz.enc'); process.exit(1); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('باسورد النسخ الاحتياطي: ', pass => {
  rl.close();
  try {
    const b = fs.readFileSync(file); if (b.subarray(0, 4).toString() !== 'VMX1') throw new Error('الملف ده مش نسخة متشفرة من المنصة');
    const salt = b.subarray(4, 20), iv = b.subarray(20, 32), tag = b.subarray(32, 48), ct = b.subarray(48);
    const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(pass, salt, 32), iv); d.setAuthTag(tag);
    const out = zlib.gunzipSync(Buffer.concat([d.update(ct), d.final()])), dest = file.replace(/\.gz\.enc$/, '').replace(/\.enc$/, '');
    fs.writeFileSync(dest, out); console.log('✅ اتفكت: ' + dest);
  } catch (e) { console.error('❌ ' + (/auth|unable/i.test(e.message) ? 'الباسورد غلط أو الملف بايظ' : e.message)); process.exit(1); }
});
