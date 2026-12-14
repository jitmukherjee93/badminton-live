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
  apiKey: "AIzaSyCIh0hpRGXpESJU8fROQG5lceJHfztu3vY",
  authDomain: "badminton-live-jit.firebaseapp.com",
  projectId: "badminton-live-jit",
  storageBucket: "badminton-live-jit.firebasestorage.app",
  messagingSenderId: "378068829020",
  appId: "1:378068829020:web:98506e5009fa3e11aa3799"
};

/**
 * Optional Tournament Defaults
 */
export const APP_CONFIG = {
  // Default Firestore document ID under the "tournaments" collection.
  // You can also override this via URL query string: ?t=my-tournament-id
  defaultTournamentId: "badminton-doubles-2026",

  // Default 4-digit PIN for unlocking Scorer Mode (changeable inside Admin Mode).
  defaultScorerPin: "1234",

  // Default 4-digit PIN for unlocking Admin Mode (changeable inside Admin Mode).
  defaultAdminPin: "9999"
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
