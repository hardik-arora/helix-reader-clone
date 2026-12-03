/* ==========================================================================
   Helix Reader V2 — Clone Firebase Configuration
   By default, clone cloud config is unset (`null`) so the app operates safely
   in local-only mode without contacting any upstream production Firebase
   project. To enable cloud Firebase Auth, Firestore sync, and RTDB telemetry,
   populate `firebaseConfig` below with YOUR clone project's Web App settings
   (or save runtime config inside Developer Settings).
   ========================================================================== */
window.HELIX_FIREBASE_CONFIG = {
  firebaseConfig: null,
  useEmulators: false,
  emulatorHosts: {
    authUrl: 'http://127.0.0.1:9099',
    firestoreHost: '127.0.0.1',
    firestorePort: 8080,
    databaseHost: '127.0.0.1',
    databasePort: 9000
  }
};
