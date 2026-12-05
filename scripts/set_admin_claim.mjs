#!/usr/bin/env node
/* ==========================================================================
   Helix Reader V2 — Server-Side Firebase Admin Custom Claim Provisioner
   Assigns { admin: true } (or revokes it) using Firebase Admin SDK and
   Application Default Credentials. NEVER commit service account JSON keys.

   Usage:
     export GOOGLE_APPLICATION_CREDENTIALS="/path/to/clone-service-account.json"
     npm install firebase-admin --no-save
     node scripts/set_admin_claim.mjs <FIREBASE_USER_UID> [true|false]
   ========================================================================== */
import { createRequire } from 'node:module';

const uid = process.argv[2];
const grantArg = process.argv[3] !== 'false';

if (!uid) {
  console.error('Usage: GOOGLE_APPLICATION_CREDENTIALS=/path/key.json node scripts/set_admin_claim.mjs <UID> [true|false]');
  process.exit(1);
}

const require = createRequire(import.meta.url);
let admin;
try {
  admin = require('firebase-admin');
} catch (_) {
  console.error('firebase-admin is not installed. Run: npm install firebase-admin --no-save');
  process.exit(1);
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault()
  });
}

const existing = (await admin.auth().getUser(uid)).customClaims || {};
await admin.auth().setCustomUserClaims(uid, { ...existing, admin: grantArg, developer: grantArg });
const updated = await admin.auth().getUser(uid);
console.log(`Updated custom claims for ${updated.uid} (${updated.email || 'no-email'}):`, updated.customClaims);
