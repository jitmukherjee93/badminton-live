/**
 * Firebase Configuration for Badminton Live Tournament
 * ---------------------------------------------------
 * 1. Open the Firebase Console (https://console.firebase.google.com/).
 * 2. Create or select a project, then click "Add app" -> Web (</>).
 * 3. Copy your firebaseConfig values below, replacing the placeholder strings.
 * 4. Enable Cloud Firestore in the Firebase Console and apply firestore.rules.
 *
 * NOTE: While placeholders remain unchanged, the app automatically runs in
 * Local Demo Mode (synced across tabs in the same browser via localStorage).
 */

export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

/**
 * Optional Tournament Defaults
 */
export const APP_CONFIG = {
  // Default Firestore document ID under the "tournaments" collection.
  // You can also override this via URL query string: ?t=my-tournament-id
  defaultTournamentId: "badminton-doubles-2026",

  // Default 4-digit PIN for unlocking Scorer Mode (changeable inside Scorer Mode).
  defaultScorerPin: "1234"
};

/**
 * Checks whether real Firebase credentials have been pasted above.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const values = Object.values(firebaseConfig);
  return values.every(
    (val) =>
      typeof val === "string" &&
      val.trim().length > 0 &&
      !val.includes("YOUR_")
  );
}
