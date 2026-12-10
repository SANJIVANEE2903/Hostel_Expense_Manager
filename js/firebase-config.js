/* =====================================================================
   Kharcha Split — firebase-config.js   (VERSION 2: online sync)

   Leave this as null to use the app fully offline (data stays on each
   phone). To let roommates share groups across phones:

   1. Create a free project at https://console.firebase.google.com
   2. Add a "Web app" and copy its firebaseConfig object here.
   3. Turn on Authentication → Sign-in method → Anonymous.
   4. Create a Firestore database and paste the rules from
      firestore.rules (in this folder).

   Full step-by-step guide: README.md → "Version 2: Online sync".
   This config is safe to publish; your security rules protect the data.
   ===================================================================== */

window.KS_FIREBASE_CONFIG = null;

/* Example (replace with your own values and remove the line above):

window.KS_FIREBASE_CONFIG = {
  apiKey: "AIzaSy...",
  authDomain: "kharcha-split-12345.firebaseapp.com",
  projectId: "kharcha-split-12345",
  storageBucket: "kharcha-split-12345.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};
*/
