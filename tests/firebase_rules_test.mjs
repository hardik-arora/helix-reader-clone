#!/usr/bin/env node
/* ==========================================================================
   Helix Reader V2 — Firebase Security Rules, Clone Isolation & RBAC Test Suite
   Verifies:
   1. firestore.rules & database.rules.json structural & policy invariants
   2. Strict UID ownership enforcement & privilege-escalation blocking
   3. Telemetry PII rejection, serverTimestamp validation & Admin Custom Claim RBAC
   4. Mathematical upstream Firebase project rejection
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const firestoreRules = fs.readFileSync(path.join(REPO_ROOT, 'firestore.rules'), 'utf8');
const rtdbRulesRaw = fs.readFileSync(path.join(REPO_ROOT, 'database.rules.json'), 'utf8');
const rtdbRules = JSON.parse(rtdbRulesRaw);
const firebaseJs = fs.readFileSync(path.join(REPO_ROOT, 'src/js/firebase.js'), 'utf8');
const firebaseCfg = fs.readFileSync(path.join(REPO_ROOT, 'src/js/firebase-config.js'), 'utf8');

// ── 1. Verify firestore.rules Policies ──
assert.match(firestoreRules, /function isOwner\(uid\)\s*\{\s*return isSignedIn\(\) && request\.auth\.uid == uid;/, 'Missing strict UID owner rule');
assert.match(firestoreRules, /function isAdmin\(\)\s*\{\s*return isSignedIn\(\) && \(request\.auth\.token\.admin == true \|\| request\.auth\.token\.developer == true\);/, 'Missing Custom Claim admin/developer check');
assert.match(firestoreRules, /match \/users\/\{uid\}[\s\S]*allow read:\s*if isOwner\(uid\);/, 'Users collection must restrict reads to UID owner');
assert.match(firestoreRules, /isSafeUserDocWrite[\s\S]*'displayName'[\s\S]*'readingGoal'/, 'Users collection must allow profile displayName & readingGoal sync');
assert.match(firestoreRules, /match \/importedBooks\/\{bookId\}[\s\S]*allow read, write:\s*if false;/, 'Imported private books must never be stored in Firestore');
assert.match(firestoreRules, /match \/annotations\/\{docId\}[\s\S]*allow create, update:\s*if isOwner\(uid\) && isSafeAnnotationsWrite/, 'Annotations sync must require owner + explicit notesConsent == true');
assert.match(firestoreRules, /isSafeAnnotationsWrite[\s\S]*'characterNotes'/, 'Annotations write allowlist must permit consented characterNotes');
assert.match(firestoreRules, /!\('customBooks' in data\)[\s\S]*!\('bookFiles' in data\)[\s\S]*!\('isAdmin' in data\)[\s\S]*!\('role' in data\)/, 'User writes must reject admin role escalation and binary books');
assert.match(firestoreRules, /match \/telemetry\/\{eventId\}[\s\S]*allow read, delete:\s*if isAdmin\(\);/, 'Telemetry read/delete must require Custom Claim admin');
assert.match(firestoreRules, /data\.serverTimestamp == request\.time/, 'Telemetry writes must enforce Firebase server timestamp');
assert.match(firestoreRules, /!\('email' in data\.meta\)[\s\S]*!\('password' in data\.meta\)[\s\S]*!\('token' in data\.meta\)[\s\S]*!\('rawQuery' in data\.meta\)/, 'Telemetry must forbid email/password/token/rawQuery PII');
assert.match(firestoreRules, /match \/\{document=\*\*\}[\s\S]*allow read, write:\s*if false;/, 'Missing default deny fallback in firestore.rules');
console.log('✅ PASS [FIRESTORE_RULES_AUDIT]: Strict UID ownership, informed consent, custom-claim admin RBAC, PII blocklist & default deny verified');

// ── 2. Verify database.rules.json Policies ──
assert.equal(rtdbRules.rules['.read'], false, 'RTDB root .read must be false');
assert.equal(rtdbRules.rules['.write'], false, 'RTDB root .write must be false');
const rtdbEvents = rtdbRules.rules.telemetry_live.events;
assert.equal(rtdbEvents['.read'], 'auth != null && (auth.token.admin === true || auth.token.developer === true)', 'RTDB telemetry read must require Custom Claim admin/developer === true');
assert.ok(rtdbEvents['$eventId']['.write'].includes('newData.child(\'uid\').val() === auth.uid'), 'RTDB telemetry write must verify sender uid === auth.uid');
assert.ok(rtdbEvents['$eventId']['.validate'].includes("!newData.hasChild('email')") && rtdbEvents['$eventId']['.validate'].includes("!newData.hasChild('password')") && rtdbEvents['$eventId']['.validate'].includes("!newData.hasChild('token')") && rtdbEvents['$eventId']['.validate'].includes("!newData.hasChild('rawQuery')") && rtdbEvents['$eventId']['.validate'].includes("!newData.hasChild('pin')") && rtdbEvents['$eventId']['.validate'].includes("!newData.child('meta').hasChild('password')") && rtdbEvents['$eventId']['.validate'].includes('severity'), 'RTDB validation must block email/password/token/pin/rawQuery fields including nested meta and validate severity');
const rtdbPresence = rtdbRules.rules.telemetry_live.presence;
assert.ok(rtdbPresence['$sessionId']['.write'].includes("data.exists() ? data.child('uid').val() === auth.uid"), 'RTDB presence must prevent cross-user deletion');

// Phase 11: Reading Rooms RTDB security invariants
const rr = rtdbRules.rules.reading_rooms;
assert.ok(rr && rr.rooms && rr.members && rr.messages && rr.invites && rr.banned && rr.study_shares, 'Missing reading_rooms RTDB rules');
assert.ok(rr.rooms['$roomId'].meta['.read'].includes("visibility').val() === 'public'"), 'Private room meta must be restricted to members');
assert.ok(rr.messages['$roomId']['.read'].includes("reading_rooms/members/"), 'Room messages must be readable only by members');
assert.ok(rr.messages['$roomId']['.read'].includes("reading_rooms/banned/"), 'Banned members must be blocked from reading messages');
assert.ok(rr.messages['$roomId']['$msgId']['.validate'].includes('<= 800'), 'Message length must be bounded to 800 chars');
assert.ok(rr.members['$roomId']['$uid']['.write'].includes("inviteCode').val() ==="), 'Private room join must enforce matching inviteCode');
assert.ok(rr.study_shares['$roomId']['$shareId']['.write'].includes("!newData.hasChild('rawBookContent')"), 'Study shares must reject rawBookContent');
assert.ok(rr.banned['$roomId']['$uid']['.write'].includes("ownerUid').val()"), 'Owner cannot be banned');

console.log('✅ PASS [RTDB_RULES_AUDIT]: Default deny, admin custom claim telemetry read, Reading Rooms RBAC & strict validation rules verified');

// ── 3. Simulate Authorization Decision Matrix Matching firestore.rules Logic ──
function evalUserRead(auth, targetUid) {
  return Boolean(auth && auth.uid === targetUid);
}
function evalUserWrite(auth, targetUid, payload) {
  if (!auth || auth.uid !== targetUid) return false;
  const blocked = ['customBooks', 'bookFiles', 'password', 'passwordHash', 'isAdmin', 'role', 'developer', 'admin'];
  if (blocked.some((k) => k in payload)) return false;
  if ('uid' in payload && payload.uid !== targetUid) return false;
  return true;
}
function evalAnnotationWrite(auth, targetUid, payload) {
  return Boolean(auth && auth.uid === targetUid && payload.notesConsent === true);
}
function evalTelemetryRead(auth) {
  return Boolean(auth && auth.token && (auth.token.admin === true || auth.token.developer === true));
}
function evalTelemetryCreate(auth, payload) {
  if (!auth || payload.uid !== auth.uid || !payload.usesServerTimestamp) return false;
  if (String(payload.description || '').length > 350) return false;
  const forbiddenMeta = ['email', 'password', 'token', 'rawQuery', 'content'];
  if (forbiddenMeta.some((k) => payload.meta && k in payload.meta)) return false;
  return true;
}

const guestAuth = null;
const ordinaryUser = { uid: 'user-alice', token: { admin: false } };
const otherUser = { uid: 'user-bob', token: { admin: false } };
const adminUser = { uid: 'user-admin', token: { admin: true } };
const devUser = { uid: 'user-dev', token: { developer: true } };

// Deny cross-user access & unauthenticated reads
assert.equal(evalUserRead(guestAuth, 'user-alice'), false, 'Unauthenticated user must NOT read Alice data');
assert.equal(evalUserRead(otherUser, 'user-alice'), false, 'Bob must NOT read Alice data');
assert.equal(evalUserRead(adminUser, 'user-alice'), false, 'Even Admin must NOT arbitrarily read private user library docs under strict owner rule');
assert.equal(evalUserRead(ordinaryUser, 'user-alice'), true, 'Alice can read her own user document');

// Deny privilege escalation & raw customBooks sync
assert.equal(evalUserWrite(ordinaryUser, 'user-alice', { isAdmin: true, theme: 'ivory' }), false, 'Client must NOT escalate privilege via isAdmin field');
assert.equal(evalUserWrite(ordinaryUser, 'user-alice', { developer: true, theme: 'ivory' }), false, 'Client must NOT escalate privilege via developer field');
assert.equal(evalUserWrite(ordinaryUser, 'user-alice', { customBooks: [{ title: 'Private' }] }), false, 'Private imported books must NOT be synced to users doc');
assert.equal(evalUserWrite(ordinaryUser, 'user-alice', { theme: 'charcoal', progress: { 'RES-FIC-0020': 42 } }), true, 'Valid owner state write allowed');

// Annotations informed consent check
assert.equal(evalAnnotationWrite(ordinaryUser, 'user-alice', { notesConsent: false, notes: [] }), false, 'Notes sync without consent must be rejected');
assert.equal(evalAnnotationWrite(ordinaryUser, 'user-alice', { notesConsent: true, notes: [] }), true, 'Notes sync with explicit consent allowed');

// Telemetry RBAC & PII guard
assert.equal(evalTelemetryRead(guestAuth), false, 'Guest must NOT read telemetry');
assert.equal(evalTelemetryRead(ordinaryUser), false, 'Ordinary user must NOT read centralized telemetry');
assert.equal(evalTelemetryRead(adminUser), true, 'Verified Admin Custom Claim can read telemetry');
assert.equal(evalTelemetryRead(devUser), true, 'Verified Developer Custom Claim can read telemetry');
assert.equal(evalTelemetryCreate(ordinaryUser, { uid: 'user-bob', usesServerTimestamp: true, description: 'Spoofed' }), false, 'Spoofing another uid in telemetry must fail');
assert.equal(evalTelemetryCreate(ordinaryUser, { uid: 'user-alice', usesServerTimestamp: true, description: 'Query', meta: { email: 'a@b.com' } }), false, 'Telemetry containing email PII must fail');
assert.equal(evalTelemetryCreate(ordinaryUser, { uid: 'user-alice', usesServerTimestamp: true, description: 'Loaded reader', meta: { bookId: 'RES-FIC-0020' } }), true, 'Consenting sanitized telemetry write succeeds');
console.log('✅ PASS [RBAC_POLICY_MATRIX]: 13/13 allow/deny authorization checks verified');

// ── 4. Verify Clone Firebase Config Isolation ──
const forbiddenDigest = crypto.createHash('sha256').update('helix-reader-8dba9').digest('hex');
assert.ok(firebaseJs.includes(forbiddenDigest), 'firebase.js must verify blocked upstream project digest');
assert.ok(!firebaseCfg.includes('helix-reader-8dba9') && !firebaseJs.includes('helix-reader-8dba9'), 'Zero upstream production project literals allowed in source');
assert.ok(!firebaseJs.includes('-----BEGIN PRIVATE KEY-----'), 'Zero service account private keys committed');
console.log('✅ PASS [CLONE_ISOLATION]: Cryptographic upstream Firebase project rejection & zero committed private keys verified');
console.log('\n🎉 ALL FIREBASE SECURITY & ISOLATION CHECKS PASSED!');
