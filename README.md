# Badminton Doubles Live 🏸

A mobile-first, real-time **Badminton Doubles Tournament** scoreboard and fan hub built for **GitHub Pages** with **Firebase Firestore** (Modular Web SDK v10+).

## Features

- **Round-Robin + Knockouts**: 6-team round-robin group stage (15 matches) followed by Semi-Finals (Top 4) and Championship Final.
- **Live Standings**: Automatic **Played (`P`)**, **Won (`W`)**, **Lost (`L`)**, **Point Difference (`PD`)**, and **Points (`Pts`)** calculations with automatic Qualification (**`Q`**) and Elimination (**`E`**) badges.
- **PIN-Protected Admin Mode** *(default PIN: `9999`)*:
  - Edit tournament title, doubles team names, and player names live
  - **Team Name Randomiser**: Paste or edit a list of candidate team names and roll a random name for any individual team (`🎲`) or randomize unique names across all teams at once
  - Add/remove teams, rebuild round-robin fixtures, update Admin/Scorer PINs, and reset scores/polls
- **PIN-Protected Scorer Mode** *(default PIN: `1234`)*:
  - Large touch-friendly `+1` / `-1` score buttons
  - Server toggle with live shuttlecock service indicator
  - Best-of-3 Set Switcher (`Set 1`, `Set 2`, `Set 3`)
  - Automatic BWF set-win (`21` with 2-point lead, cap at `30`) & match-win detection
  - One-click **Seed Semi-Finals (Top 4)** (`#1 vs #4`, `#2 vs #3`) and **Seed Final**
- **Audience Mode (Default Read-Only)**:
  - Live real-time updates via Firestore `onSnapshot`
  - **Share Link** button (Web Share API with clipboard fallback)
  - One-vote-per-device polls for **Player of the Match** (all 4 doubles players on court) and **Player of the Tournament** with live leaderboards
- **Zero-Config Local Demo Fallback**: Before adding your Firebase keys, the app runs locally using `localStorage` + `BroadcastChannel` so you can preview multi-tab syncing right away.

---

## Project Structure

```text
.
├── index.html          # Single-page mobile-first app layout
├── styles.css          # Responsive dark court-theme styles
├── app.js              # Tournament state, scoring rules, polls, Firestore v10+ sync
├── firebase-config.js  # Firebase configuration placeholders (paste your keys here)
├── firestore.rules     # Schema-validated Firestore Security Rules
├── .gitignore
└── README.md
```

---

## 1. Firebase Firestore Setup

1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a new project (or select an existing one).
2. Register a **Web app** (`</>`):
   - Copy the `firebaseConfig` object (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
   - Open [`firebase-config.js`](firebase-config.js) and replace the `"YOUR_..."` placeholders with your real values.
3. Enable **Cloud Firestore**:
   - In the Firebase Console, open **Build → Firestore Database → Create database**.
   - Choose **Standard edition** and select a region close to your venue.
4. Apply the **Security Rules**:
   - Open the **Rules** tab in Firestore Database.
   - Copy the contents of [`firestore.rules`](firestore.rules) and publish them.
   - *(Note: Because this is a zero-backend static GitHub Pages app without Firebase Auth, `firestore.rules` enforces strict schema/type/size validation, non-enumerable `meta`/`votes` subcollections, and immutable one-vote-per-device vote receipts. For public events, consider changing the Scorer PIN via Scorer Mode → PIN & Reset.)*

---

## 2. Enable GitHub Pages

1. Push this repository to GitHub on the `main` branch.
2. Open your repository on GitHub and go to **Settings → Pages**.
3. Under **Build and deployment**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / `/ (root)`
4. Click **Save**. GitHub Pages will publish your site within ~1–2 minutes at:
   - `https://<your-github-username>.github.io/badminton-live/`

---

## 3. Local Preview

Because the app uses ES modules (`<script type="module">`), serve the folder over HTTP rather than opening `index.html` via `file://`:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

---

## Optional Multi-Tournament URL Support

You can host multiple separate tournaments using the same deployment by appending `?t=<tournament-id>` to the URL (for example: `?t=club-spring-2026`). The **Share** button automatically shares the active tournament link.
