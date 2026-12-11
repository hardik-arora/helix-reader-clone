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

const targetArg = process.argv[2];
const grantArg = process.argv[3] !== 'false';

if (!targetArg) {
  console.error('Usage: GOOGLE_APPLICATION_CREDENTIALS=/path/key.json node scripts/set_admin_claim.mjs <UID_OR_EMAIL> [true|false]');
  process.exit(1);
}

const require = createRequire(import.meta.url);
let initializeApp;
let getApps;
let applicationDefault;
let getAuth;
try {
  ({ initializeApp, getApps, applicationDefault } = require('firebase-admin/app'));
  ({ getAuth } = require('firebase-admin/auth'));
} catch (_) {
  try {
    const admin = require('firebase-admin');
    initializeApp = admin.initializeApp?.bind(admin);
    getApps = () => admin.apps || [];
    applicationDefault = admin.credential?.applicationDefault?.bind(admin.credential);
    getAuth = () => admin.auth();
  } catch (__) {
    console.error('firebase-admin is not installed. Run in /tmp/helix-admin: npm install --no-save firebase-admin');
    process.exit(1);
  }
}

if (!getApps().length) {
  initializeApp({
    credential: applicationDefault()
  });
}

const auth = getAuth();
const targetUser = targetArg.includes('@') ? await auth.getUserByEmail(targetArg) : await auth.getUser(targetArg);
const existing = targetUser.customClaims || {};
await auth.setCustomUserClaims(targetUser.uid, { ...existing, admin: grantArg, developer: grantArg });
const updated = await auth.getUser(targetUser.uid);
console.log(`Updated custom claims for ${updated.uid} (${updated.email || 'no-email'}):`, updated.customClaims);
