/* ==========================================================================
   Helix Reader V2 — Clone Firebase Configuration Template
   Copy values from your own clone-specific Firebase Console Web App setup
   into `src/js/firebase-config.js` OR paste via Developer Settings at runtime.
   NEVER reuse the original repository's production Firebase project.
   ========================================================================== */
window.HELIX_FIREBASE_CONFIG_EXAMPLE = {
  // Replace with your clone project's public Web App configuration:
  firebaseConfig: {
    apiKey: 'YOUR_CLONE_FIREBASE_WEB_API_KEY',
    authDomain: 'your-clone-project.firebaseapp.com',
    databaseURL: 'https://your-clone-project-default-rtdb.firebaseio.com',
    projectId: 'your-clone-project',
    storageBucket: 'your-clone-project.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000'
  },
  // Set useEmulators: true to target local Firebase Emulator Suite (requires Java + firebase-tools)
  useEmulators: false,
  emulatorHosts: {
    authUrl: 'http://127.0.0.1:9099',
    firestoreHost: '127.0.0.1',
    firestorePort: 8080,
    databaseHost: '127.0.0.1',
    databasePort: 9000
  }
};
