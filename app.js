import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, APP_CONFIG, isFirebaseConfigured } from "./firebase-config.js";

// ============================================================================
// Constants & Utilities
// ============================================================================
const STORAGE_DEVICE_KEY = "badminton_live_device_id";
const STORAGE_VOTED_POTM_KEY = "badminton_live_voted_potm";
const STORAGE_VOTED_POTT_KEY = "badminton_live_voted_pott";
const STORAGE_SCORER_SESSION_KEY = "badminton_live_scorer_unlocked";
const STORAGE_ADMIN_SESSION_KEY = "badminton_live_admin_unlocked";
const STORAGE_PLAYER_POOL_KEY = "badminton_live_player_pool";
const STORAGE_TEAM_NAMES_LOCKED_KEY = "badminton_live_team_names_locked";
const DEFAULT_PLAYERS_PER_TEAM = 5;

function getPlayersPerTeam() {
  const el = document.getElementById("admin-players-per-team");
  const val = el ? Number(el.value) : DEFAULT_PLAYERS_PER_TEAM;
  return Math.max(1, Math.min(12, val || DEFAULT_PLAYERS_PER_TEAM));
}

function getTournamentId() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("t");
  if (raw && /^[a-zA-Z0-9_-]{3,48}$/.test(raw)) {
    return raw;
  }
  return APP_CONFIG.defaultTournamentId;
}

const TOURNAMENT_ID = getTournamentId();

function getOrCreateDeviceId() {
  let id = localStorage.getItem(STORAGE_DEVICE_KEY);
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_DEVICE_KEY, id);
  }
  return id;
}

const DEVICE_ID = getOrCreateDeviceId();

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function showToast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.classList.add("hidden");
  }, 2800);
}

// ============================================================================
// Default Seed Data
// ============================================================================
function createDefaultTeams() {
  return [
    {
      id: "t1",
      name: "Smash Bros",
      players: [
        { id: "p1", name: "Aarav Mehta" },
        { id: "p2", name: "Rohan Das" },
        { id: "p3", name: "Kunal Shah" },
        { id: "p4", name: "Rishi Menon" },
        { id: "p5", name: "Sahil Verma" },
      ],
    },
    {
      id: "t2",
      name: "Net Ninjas",
      players: [
        { id: "p6", name: "Vikram Rao" },
        { id: "p7", name: "Kabir Sen" },
        { id: "p8", name: "Aditya Nair" },
        { id: "p9", name: "Nikhil Joshi" },
        { id: "p10", name: "Pranav Kulkarni" },
      ],
    },
    {
      id: "t3",
      name: "Drop Shot Duo",
      players: [
        { id: "p11", name: "Maya Nair" },
        { id: "p12", name: "Diya Kapoor" },
        { id: "p13", name: "Ananya Roy" },
        { id: "p14", name: "Rhea Sharma" },
        { id: "p15", name: "Kavya Iyer" },
      ],
    },
    {
      id: "t4",
      name: "Court Kings",
      players: [
        { id: "p16", name: "Arjun Verma" },
        { id: "p17", name: "Siddharth Roy" },
        { id: "p18", name: "Karan Gill" },
        { id: "p19", name: "Dev Malhotra" },
        { id: "p20", name: "Varun Bhatia" },
      ],
    },
  ];
}

function createEmptyMatch(id, stage, label, teamAId, teamBId, status = "pending") {
  const setCount = stage === "final" ? 5 : 3;
  return {
    id,
    stage,
    label,
    teamAId,
    teamBId,
    sets: Array.from({ length: setCount }, () => ({ a: 0, b: 0 })),
    activeSet: 0,
    server: "A",
    status,
    winnerId: null,
  };
}

function generateRoundRobinMatches(teams) {
  const ids = teams.map((t) => t.id);
  const n = ids.length;
  const list = [...ids];
  if (n % 2 !== 0) list.push(null);

  const rounds = list.length - 1;
  const half = list.length / 2;
  const matches = [];
  let matchNum = 1;

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const a = list[i];
      const b = list[list.length - 1 - i];
      if (a && b) {
        matches.push(
          createEmptyMatch(
            `g${matchNum}`,
            "group",
            `Group Match ${matchNum}`,
            a,
            b,
            matchNum === 1 ? "live" : "pending"
          )
        );
        matchNum += 1;
      }
    }
    const last = list.pop();
    list.splice(1, 0, last);
  }
  return matches;
}

function createInitialTournamentState() {
  const teams = createDefaultTeams();
  const groupMatches = generateRoundRobinMatches(teams);
  const knockouts = [
    createEmptyMatch("sf1", "semifinal", "Semi-Final 1 (#1 vs #4)", null, null, "pending"),
    createEmptyMatch("sf2", "semifinal", "Semi-Final 2 (#2 vs #3)", null, null, "pending"),
    createEmptyMatch("final", "final", "Championship Final", null, null, "pending"),
  ];

  return {
    title: "Badminton Doubles Open",
    scorerPin: APP_CONFIG.defaultScorerPin || "1234",
    adminPin: APP_CONFIG.defaultAdminPin || "9999",
    teams,
    matches: [...groupMatches, ...knockouts],
    activeMatchId: groupMatches[0]?.id || "sf1",
    updatedAt: Date.now(),
  };
}

function createInitialPollsState() {
  return {
    potm: {},
    pott: {},
    updatedAt: Date.now(),
  };
}

// ============================================================================
// Badminton Scoring & Standings Rules
// ============================================================================
function getSetWinner(a, b) {
  const max = Math.max(a, b);
  const diff = Math.abs(a - b);
  if (max >= 30) return a > b ? "A" : "B";
  if (max >= 21 && diff >= 2) return a > b ? "A" : "B";
  return null;
}

function getMatchSetWins(sets) {
  let aWins = 0;
  let bWins = 0;
  for (const s of sets) {
    const w = getSetWinner(s.a, s.b);
    if (w === "A") aWins += 1;
    if (w === "B") bWins += 1;
  }
  return { aWins, bWins };
}

function computeStandings(teams, matches) {
  const map = new Map();
  for (const team of teams) {
    map.set(team.id, {
      team,
      played: 0,
      won: 0,
      lost: 0,
      pf: 0,
      pa: 0,
      pd: 0,
      pts: 0,
      remaining: 0,
      status: "",
    });
  }

  const groupMatches = matches.filter((m) => m.stage === "group");
  let completedCount = 0;

  for (const m of groupMatches) {
    const rowA = map.get(m.teamAId);
    const rowB = map.get(m.teamBId);
    if (!rowA || !rowB) continue;

    if (m.status === "completed" && m.winnerId) {
      completedCount += 1;
      rowA.played += 1;
      rowB.played += 1;

      if (m.winnerId === m.teamAId) {
        rowA.won += 1;
        rowA.pts += 2;
        rowB.lost += 1;
      } else {
        rowB.won += 1;
        rowB.pts += 2;
        rowA.lost += 1;
      }

      for (const s of m.sets) {
        if (s.a > 0 || s.b > 0) {
          rowA.pf += s.a;
          rowA.pa += s.b;
          rowB.pf += s.b;
          rowB.pa += s.a;
        }
      }
    } else {
      rowA.remaining += 1;
      rowB.remaining += 1;
    }
  }

  const rows = Array.from(map.values()).map((r) => ({
    ...r,
    pd: r.pf - r.pa,
  }));

  rows.sort((x, y) => {
    if (y.pts !== x.pts) return y.pts - x.pts;
    if (y.pd !== x.pd) return y.pd - x.pd;
    if (y.pf !== x.pf) return y.pf - x.pf;
    return x.team.name.localeCompare(y.team.name);
  });

  const qualifySlots = Math.min(4, rows.length);
  const totalRemaining = groupMatches.length - completedCount;

  if (totalRemaining === 0 && groupMatches.length > 0) {
    rows.forEach((row, idx) => {
      row.status = idx < qualifySlots ? "Q" : "E";
    });
  } else {
    rows.forEach((row) => {
      const minPts = row.pts;
      const maxPts = row.pts + row.remaining * 2;
      const strictlyAhead = rows.filter(
        (other) => other.team.id !== row.team.id && other.pts > maxPts
      ).length;
      const canCatchOrBeat = rows.filter(
        (other) =>
          other.team.id !== row.team.id && other.pts + other.remaining * 2 >= minPts
      ).length;

      if (strictlyAhead >= qualifySlots) {
        row.status = "E";
      } else if (canCatchOrBeat < qualifySlots) {
        row.status = "Q";
      } else {
        row.status = "";
      }
    });
  }

  return {
    rows,
    completedCount,
    totalGroupMatches: groupMatches.length,
  };
}

// ============================================================================
// Persistence & Real-Time Sync Layer (Firestore v10+ or Local Demo Fallback)
// ============================================================================
const appState = {
  tournament: createInitialTournamentState(),
  polls: createInitialPollsState(),
  isScorer: sessionStorage.getItem(STORAGE_SCORER_SESSION_KEY) === "1",
  isAdmin: sessionStorage.getItem(STORAGE_ADMIN_SESSION_KEY) === "1",
  teamNamesLocked: localStorage.getItem(STORAGE_TEAM_NAMES_LOCKED_KEY) === "1",
  adminDraftTeams: null,
  adminHasUnsaved: false,
  poolInitialized: false,
  useCloud: false,
  db: null,
  fixtureFilter: "all",
  activeTab: "live",
};

const LOCAL_TOURNAMENT_KEY = `badminton_live_tournament_${TOURNAMENT_ID}`;
const LOCAL_POLLS_KEY = `badminton_live_polls_${TOURNAMENT_ID}`;
const broadcast =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel(`badminton-live-${TOURNAMENT_ID}`)
    : null;

function setSyncBadge(mode, label) {
  const badge = document.getElementById("sync-badge");
  const text = document.getElementById("sync-label");
  badge.classList.remove("sync-live", "sync-demo", "sync-error");
  badge.classList.add(mode);
  text.textContent = label;
}

function getLocalVotesMap(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}

function saveLocalVotesMap(key, map) {
  localStorage.setItem(key, JSON.stringify(map));
}

async function persistTournament(nextTournament) {
  nextTournament.scorerPin =
    nextTournament.scorerPin || APP_CONFIG.defaultScorerPin || "1234";
  nextTournament.adminPin =
    nextTournament.adminPin || APP_CONFIG.defaultAdminPin || "9999";
  nextTournament.updatedAt = Date.now();
  appState.tournament = nextTournament;
  renderAll();

  if (appState.useCloud && appState.db) {
    try {
      const ref = doc(appState.db, "tournaments", TOURNAMENT_ID);
      await setDoc(ref, nextTournament);
    } catch (err) {
      console.error("Firestore write error:", err);
      showToast("Sync error: check Firestore rules or connection.");
    }
  } else {
    localStorage.setItem(LOCAL_TOURNAMENT_KEY, JSON.stringify(nextTournament));
    broadcast?.postMessage({ type: "tournament", payload: nextTournament });
  }
}

async function castVote({ pollType, matchId, playerId }) {
  const localKey =
    pollType === "potm" ? STORAGE_VOTED_POTM_KEY : STORAGE_VOTED_POTT_KEY;
  const localMap = getLocalVotesMap(localKey);
  const localSlot = pollType === "potm" ? matchId : "global";

  if (localMap[localSlot]) {
    showToast("You have already voted on this device.");
    return;
  }

  if (appState.useCloud && appState.db) {
    const voteDocId =
      pollType === "potm"
        ? `potm_${matchId}_${DEVICE_ID}`
        : `pott_${DEVICE_ID}`;
    const voteRef = doc(appState.db, "tournaments", TOURNAMENT_ID, "votes", voteDocId);
    const pollsRef = doc(appState.db, "tournaments", TOURNAMENT_ID, "meta", "polls");

    try {
      await runTransaction(appState.db, async (tx) => {
        const existingVote = await tx.get(voteRef);
        if (existingVote.exists()) {
          throw new Error("ALREADY_VOTED");
        }
        const pollsSnap = await tx.get(pollsRef);
        const data = pollsSnap.exists()
          ? pollsSnap.data()
          : createInitialPollsState();

        if (pollType === "potm") {
          data.potm = data.potm || {};
          data.potm[matchId] = data.potm[matchId] || {};
          data.potm[matchId][playerId] = (data.potm[matchId][playerId] || 0) + 1;
        } else {
          data.pott = data.pott || {};
          data.pott[playerId] = (data.pott[playerId] || 0) + 1;
        }
        data.updatedAt = Date.now();

        tx.set(voteRef, {
          pollType,
          matchId: matchId || null,
          playerId,
          deviceId: DEVICE_ID,
          createdAt: Date.now(),
        });
        tx.set(pollsRef, data);
      });

      localMap[localSlot] = playerId;
      saveLocalVotesMap(localKey, localMap);
      showToast("Vote recorded!");
      renderPolls();
    } catch (err) {
      if (err?.message === "ALREADY_VOTED") {
        localMap[localSlot] = true;
        saveLocalVotesMap(localKey, localMap);
        showToast("This device has already voted.");
        renderPolls();
      } else {
        console.error("Vote error:", err);
        showToast("Could not record vote. Check Firestore rules.");
      }
    }
    return;
  }

  // Local Demo Mode
  const nextPolls = deepClone(appState.polls);
  if (pollType === "potm") {
    nextPolls.potm[matchId] = nextPolls.potm[matchId] || {};
    nextPolls.potm[matchId][playerId] = (nextPolls.potm[matchId][playerId] || 0) + 1;
  } else {
    nextPolls.pott[playerId] = (nextPolls.pott[playerId] || 0) + 1;
  }
  nextPolls.updatedAt = Date.now();
  appState.polls = nextPolls;
  localStorage.setItem(LOCAL_POLLS_KEY, JSON.stringify(nextPolls));
  broadcast?.postMessage({ type: "polls", payload: nextPolls });

  localMap[localSlot] = playerId;
  saveLocalVotesMap(localKey, localMap);
  showToast("Vote recorded!");
  renderPolls();
}

async function initSync() {
  if (isFirebaseConfigured()) {
    try {
      const app = initializeApp(firebaseConfig);
      const db = getFirestore(app);
      appState.db = db;
      appState.useCloud = true;
      setSyncBadge("sync-live", "Firestore Connecting...");

      const tRef = doc(db, "tournaments", TOURNAMENT_ID);
      const pRef = doc(db, "tournaments", TOURNAMENT_ID, "meta", "polls");

      const tSnap = await getDoc(tRef);
      if (!tSnap.exists()) {
        await setDoc(tRef, createInitialTournamentState());
      }
      const pSnap = await getDoc(pRef);
      if (!pSnap.exists()) {
        await setDoc(pRef, createInitialPollsState());
      }

      onSnapshot(
        tRef,
        (snap) => {
          if (snap.exists()) {
            appState.tournament = snap.data();
            setSyncBadge("sync-live", "Live Cloud Sync");
            renderAll();
          }
        },
        (err) => {
          console.error("Tournament snapshot error:", err);
          setSyncBadge("sync-error", "Sync Error");
        }
      );

      onSnapshot(
        pRef,
        (snap) => {
          if (snap.exists()) {
            appState.polls = snap.data();
            renderPolls();
          }
        },
        (err) => console.error("Polls snapshot error:", err)
      );
      return;
    } catch (err) {
      console.error("Firebase init failed, falling back to local mode:", err);
      setSyncBadge("sync-error", "Firebase Error (Local Mode)");
    }
  }

  // Local Demo Mode
  appState.useCloud = false;
  setSyncBadge("sync-demo", "Local Demo Mode");

  try {
    const savedT = localStorage.getItem(LOCAL_TOURNAMENT_KEY);
    if (savedT) {
      appState.tournament = JSON.parse(savedT);
    } else {
      localStorage.setItem(LOCAL_TOURNAMENT_KEY, JSON.stringify(appState.tournament));
    }
    const savedP = localStorage.getItem(LOCAL_POLLS_KEY);
    if (savedP) {
      appState.polls = JSON.parse(savedP);
    } else {
      localStorage.setItem(LOCAL_POLLS_KEY, JSON.stringify(appState.polls));
    }
  } catch {
    // Keep defaults if localStorage fails
  }

  if (broadcast) {
    broadcast.onmessage = (event) => {
      if (event.data?.type === "tournament") {
        appState.tournament = event.data.payload;
        renderAll();
      } else if (event.data?.type === "polls") {
        appState.polls = event.data.payload;
        renderPolls();
      }
    };
  }

  window.addEventListener("storage", (e) => {
    if (e.key === LOCAL_TOURNAMENT_KEY && e.newValue) {
      appState.tournament = JSON.parse(e.newValue);
      renderAll();
    }
    if (e.key === LOCAL_POLLS_KEY && e.newValue) {
      appState.polls = JSON.parse(e.newValue);
      renderPolls();
    }
  });

  renderAll();
}

// ============================================================================
// Helpers for Looking Up Teams & Active Match
// ============================================================================
function getTeamMap() {
  const m = new Map();
  for (const t of appState.tournament.teams) {
    m.set(t.id, t);
  }
  return m;
}

function getActiveMatch() {
  const { matches, activeMatchId } = appState.tournament;
  return matches.find((m) => m.id === activeMatchId) || matches[0];
}

function formatTeamPlayers(team) {
  if (!team) return "TBD";
  return team.players.map((p) => p.name).join(" & ");
}

function formatStageLabel(stage) {
  if (stage === "semifinal") return "Semi-Final";
  if (stage === "final") return "Championship Final";
  return "Round-Robin Group";
}

// ============================================================================
// Rendering
// ============================================================================
function renderBannerAndMode() {
  const banner = document.getElementById("mode-banner");
  const modeBtn = document.getElementById("mode-toggle-btn");
  const modeIcon = document.getElementById("mode-icon");
  const modeLabel = document.getElementById("mode-label");
  const adminBtn = document.getElementById("admin-toggle-btn");
  const adminIcon = document.getElementById("admin-icon");
  const adminLabel = document.getElementById("admin-label");

  document.getElementById("tournament-title").textContent =
    appState.tournament.title || "Badminton Doubles Open";

  document.querySelectorAll(".scorer-only").forEach((el) => {
    el.classList.toggle("hidden", !appState.isScorer);
  });

  document.querySelectorAll(".admin-only").forEach((el) => {
    el.classList.toggle("hidden", !appState.isAdmin);
  });

  modeBtn.classList.toggle("active-scorer", appState.isScorer);
  modeIcon.textContent = appState.isScorer ? "🔓" : "🔒";
  modeLabel.textContent = appState.isScorer ? "Exit Scorer" : "Scorer";

  adminBtn.classList.toggle("active-admin", appState.isAdmin);
  adminIcon.textContent = appState.isAdmin ? "🔓" : "🛡️";
  adminLabel.textContent = appState.isAdmin ? "Exit Admin" : "Admin";

  if (appState.isAdmin && appState.isScorer) {
    banner.className = "banner banner-admin";
    banner.textContent =
      "Admin & Scorer Modes Active — Full team management, randomiser, and live scoring enabled.";
    banner.classList.remove("hidden");
  } else if (appState.isAdmin) {
    banner.className = "banner banner-admin";
    banner.textContent =
      "Admin Mode Active — Edit team names, players, randomise names, or manage PINs and resets.";
    banner.classList.remove("hidden");
  } else if (appState.isScorer) {
    banner.className = "banner banner-scorer";
    banner.textContent =
      "Scorer Mode Active — Score changes, server toggles, and seeding sync live to all viewers.";
    banner.classList.remove("hidden");
  } else if (!appState.useCloud) {
    banner.className = "banner";
    banner.textContent =
      "Demo Mode (Local Sync): Paste your Firebase keys in firebase-config.js to enable live cloud sync across devices.";
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

function getSetLineupIds(setObj, team, side) {
  if (!team) return [];
  const key = side === "A" ? "lineupA" : "lineupB";
  const validIds = new Set(team.players.map((p) => p.id));
  if (Array.isArray(setObj?.[key])) {
    return setObj[key].filter((id) => validIds.has(id)).slice(0, 2);
  }
  return [];
}

function formatSetLineupNames(setObj, team, side) {
  if (!team) return "TBD";
  const ids = new Set(getSetLineupIds(setObj, team, side));
  const playing = team.players.filter((p) => ids.has(p.id));
  return playing.length ? playing.map((p) => p.name).join(" & ") : formatTeamPlayers(team);
}

function countPlayerSetsInMatch(match, team, side, playerId) {
  let count = 0;
  for (let i = 0; i < match.sets.length; i++) {
    if (getSetLineupIds(match.sets[i], team, side).includes(playerId)) {
      count += 1;
    }
  }
  return count;
}

function countPlayerGroupSets(matches, team) {
  const counts = new Map(team.players.map((p) => [p.id, 0]));
  for (const m of matches) {
    if (m.stage !== "group") continue;
    const isA = m.teamAId === team.id;
    const isB = m.teamBId === team.id;
    if (!isA && !isB) continue;
    if (m.status !== "completed" && m.status !== "live") continue;
    const side = isA ? "A" : "B";
    for (const s of m.sets) {
      if (s.a === 0 && s.b === 0 && m.status !== "completed") continue;
      for (const pid of getSetLineupIds(s, team, side)) {
        if (counts.has(pid)) counts.set(pid, counts.get(pid) + 1);
      }
    }
  }
  return counts;
}

function renderTeamLineupPicker(containerId, team, setObj, side, setIndex) {
  const container = document.getElementById(containerId);
  if (!container) return;
  if (!team || setObj?.locked) {
    container.innerHTML = "";
    container.classList.add("hidden");
    return;
  }
  container.classList.toggle("hidden", !appState.isScorer);

  const match = getActiveMatch();
  const selectedIds = getSetLineupIds(setObj, team, side);
  const isExactTwo = selectedIds.length === 2;
  const rrCounts = countPlayerGroupSets(appState.tournament.matches, team);

  container.innerHTML = `
    <div class="lineup-head">
      <span>Set ${setIndex + 1} Playing (2)</span>
      <span class="lineup-count ${isExactTwo ? "" : "incomplete"}">${selectedIds.length}/2</span>
    </div>
    <div class="lineup-list">
      ${team.players
        .map((p) => {
          const checked = selectedIds.includes(p.id) ? "checked" : "";
          const matchSets = match
            ? countPlayerSetsInMatch(match, team, side, p.id)
            : 0;
          const rrSets = rrCounts.get(p.id) || 0;
          const hint =
            matchSets >= 2
              ? " (max 2/2)"
              : rrSets === 0
              ? " (0 RR)"
              : "";
          return `
            <label class="lineup-item">
              <span>${escapeHtml(p.name)}${escapeHtml(hint)}</span>
              <input type="checkbox" data-lineup-side="${side}" data-player-id="${escapeHtml(
            p.id
          )}" ${checked} />
            </label>
          `;
        })
        .join("")}
    </div>
  `;

  container.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener("change", () => {
      toggleSetLineupPlayer(side, cb.dataset.playerId, cb.checked, cb);
    });
  });
}

async function toggleSetLineupPlayer(side, playerId, isChecked, checkboxEl) {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match) return;
  const team = next.teams.find(
    (t) => t.id === (side === "A" ? match.teamAId : match.teamBId)
  );
  if (!team) return;

  const setObj = match.sets[match.activeSet];
  const key = side === "A" ? "lineupA" : "lineupB";
  let current = getSetLineupIds(setObj, team, side);

  if (isChecked) {
    if (current.length >= 2) {
      if (checkboxEl) checkboxEl.checked = false;
      showToast("Exactly 2 players can play a set. Uncheck one player first.");
      return;
    }
    const setsPlayedInMatch = countPlayerSetsInMatch(match, team, side, playerId);
    if (setsPlayedInMatch >= 2) {
      if (checkboxEl) checkboxEl.checked = false;
      const pName = team.players.find((p) => p.id === playerId)?.name || "Player";
      showToast(`${pName} can play at most 2 sets in a match.`);
      return;
    }
    if (!current.includes(playerId)) current.push(playerId);
  } else {
    current = current.filter((id) => id !== playerId);
    if (current.length < 2) {
      showToast("Select 2 players for this set.");
    }
  }

  setObj[key] = current;
  await persistTournament(next);
}

function renderScoreboard() {
  const match = getActiveMatch();
  if (!match) {
    document.getElementById("match-stage-pill").textContent = "No Match";
    document.getElementById("match-status-pill").textContent = "SETUP";
    document.getElementById("set-pills-row").innerHTML = "";
    document.getElementById("team-a-name").textContent = "—";
    document.getElementById("team-a-players").textContent = "Add teams in Admin Mode";
    document.getElementById("team-a-sets").textContent = "Sets Won: 0";
    document.getElementById("team-a-score").textContent = "0";
    document.getElementById("team-b-name").textContent = "—";
    document.getElementById("team-b-players").textContent = "Add teams in Admin Mode";
    document.getElementById("team-b-sets").textContent = "Sets Won: 0";
    document.getElementById("team-b-score").textContent = "0";
    document.getElementById("match-selector").innerHTML = "";
    renderTeamLineupPicker("team-a-lineup", null, null, "A", 0);
    renderTeamLineupPicker("team-b-lineup", null, null, "B", 0);
    document.getElementById("set-win-banner").classList.add("hidden");
    document.getElementById("server-a-badge").classList.add("hidden");
    document.getElementById("server-b-badge").classList.add("hidden");
    document.getElementById("complete-match-btn").classList.add("hidden");
    document.getElementById("reopen-match-btn").classList.add("hidden");
    document.getElementById("lock-lineup-btn").classList.add("hidden");
    document.querySelectorAll(".btn-score").forEach((btn) => {
      btn.disabled = true;
    });
    return;
  }
  if (match.stage === "final") {
    while (match.sets.length < 5) match.sets.push({ a: 0, b: 0 });
  }
  const teamMap = getTeamMap();
  const teamA = teamMap.get(match.teamAId);
  const teamB = teamMap.get(match.teamBId);

  document.getElementById("match-stage-pill").textContent =
    match.label || formatStageLabel(match.stage);

  const statusPill = document.getElementById("match-status-pill");
  statusPill.className = "status-pill";
  if (match.status === "completed") {
    statusPill.classList.add("status-completed");
    statusPill.textContent = "FINAL";
  } else if (match.status === "live") {
    statusPill.classList.add("status-live");
    statusPill.textContent = "LIVE";
  } else {
    statusPill.classList.add("status-pending");
    statusPill.textContent = "UPCOMING";
  }

  // Set pills strip
  const setPillsRow = document.getElementById("set-pills-row");
  setPillsRow.innerHTML = match.sets
    .map((s, idx) => {
      const winner = getSetWinner(s.a, s.b);
      const cls = [
        "set-chip",
        idx === match.activeSet ? "active" : "",
        winner ? "won" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<span class="${cls}">S${idx + 1}: ${s.a}–${s.b}${
        winner ? ` (${winner})` : ""
      }</span>`;
    })
    .join("");

  const { aWins, bWins } = getMatchSetWins(match.sets);
  const currentSet = match.sets[match.activeSet] || { a: 0, b: 0 };

  document.getElementById("team-a-name").textContent = teamA ? teamA.name : "TBD";
  document.getElementById("team-a-players").textContent = formatSetLineupNames(
    currentSet,
    teamA,
    "A"
  );
  document.getElementById("team-a-sets").textContent = `Sets Won: ${aWins}`;
  document.getElementById("team-a-score").textContent = currentSet.a;

  document.getElementById("team-b-name").textContent = teamB ? teamB.name : "TBD";
  document.getElementById("team-b-players").textContent = formatSetLineupNames(
    currentSet,
    teamB,
    "B"
  );
  document.getElementById("team-b-sets").textContent = `Sets Won: ${bWins}`;
  document.getElementById("team-b-score").textContent = currentSet.b;

  renderTeamLineupPicker("team-a-lineup", teamA, currentSet, "A", match.activeSet);
  renderTeamLineupPicker("team-b-lineup", teamB, currentSet, "B", match.activeSet);

  document.getElementById("active-set-label").textContent = `Set ${match.activeSet + 1}`;

  const isTeamAServing = match.server !== "B";
  document.getElementById("team-a-box").classList.toggle("serving", isTeamAServing && match.status !== "completed");
  document.getElementById("team-b-box").classList.toggle("serving", !isTeamAServing && match.status !== "completed");
  document.getElementById("server-a-badge").classList.toggle("hidden", !isTeamAServing || match.status === "completed");
  document.getElementById("server-b-badge").classList.toggle("hidden", isTeamAServing || match.status === "completed");

  // Auto set-win & match-win banner
  const setWinner = getSetWinner(currentSet.a, currentSet.b);
  const banner = document.getElementById("set-win-banner");
  const canScore = Boolean(teamA && teamB);

  document.querySelectorAll(".btn-score").forEach((btn) => {
    btn.disabled = !canScore;
  });

  if (match.status === "completed" && match.winnerId) {
    const winTeam = teamMap.get(match.winnerId);
    banner.textContent = `🏆 Match Complete! ${winTeam ? winTeam.name : "Winner"} wins ${aWins}–${bWins} in sets.`;
    banner.classList.remove("hidden");
  } else if (setWinner) {
    const setTeam = setWinner === "A" ? teamA : teamB;
    banner.textContent = `✓ Set ${match.activeSet + 1} won by ${
      setTeam ? setTeam.name : `Team ${setWinner}`
    } (${currentSet.a}–${currentSet.b}). Switch to Set ${Math.min(3, match.activeSet + 2)} to continue.`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }

  // Scorer toolbar state (dynamic 3 sets or 5 sets for Final)
  const setSwitcher = document.getElementById("set-switcher");
  setSwitcher.innerHTML = match.sets
    .map(
      (_, idx) =>
        `<button type="button" class="seg-btn ${
          idx === match.activeSet ? "active" : ""
        }" data-set="${idx}">Set ${idx + 1}</button>`
    )
    .join("");
  setSwitcher.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchSet(Number(btn.dataset.set)));
  });

  document
    .getElementById("complete-match-btn")
    .classList.toggle("hidden", match.status === "completed" || !canScore);
  document
    .getElementById("reopen-match-btn")
    .classList.toggle("hidden", match.status !== "completed");

  const lockBtn = document.getElementById("lock-lineup-btn");
  lockBtn.classList.toggle("hidden", !canScore);
  lockBtn.textContent = currentSet.locked ? "🔓 Unlock Players" : "🔒 Lock Players";

  // Match selector dropdown
  const selector = document.getElementById("match-selector");
  selector.innerHTML = appState.tournament.matches
    .map((m) => {
      const a = teamMap.get(m.teamAId)?.name || "TBD";
      const b = teamMap.get(m.teamBId)?.name || "TBD";
      const tag = m.status === "completed" ? "✓" : m.status === "live" ? "●" : "○";
      return `<option value="${escapeHtml(m.id)}" ${
        m.id === match.id ? "selected" : ""
      }>${tag} ${escapeHtml(m.label)}: ${escapeHtml(a)} vs ${escapeHtml(b)}</option>`;
    })
    .join("");
}

function renderStandings() {
  const { rows, completedCount, totalGroupMatches } = computeStandings(
    appState.tournament.teams,
    appState.tournament.matches
  );

  document.getElementById(
    "group-progress-badge"
  ).textContent = `${completedCount} / ${totalGroupMatches} Played`;

  const tbody = document.getElementById("standings-body");
  tbody.innerHTML = rows
    .map((row, idx) => {
      const pdText = row.pd > 0 ? `+${row.pd}` : `${row.pd}`;
      let markHtml = `<span class="status-mark mark-pending">—</span>`;
      let rowCls = "";
      if (row.status === "Q") {
        markHtml = `<span class="status-mark mark-q" title="Qualified for Semi-Finals">Q</span>`;
        rowCls = "row-qualified";
      } else if (row.status === "E") {
        markHtml = `<span class="status-mark mark-e" title="Eliminated">E</span>`;
        rowCls = "row-eliminated";
      }

      return `
        <tr class="${rowCls}">
          <td>${idx + 1}</td>
          <td class="col-team">
            <span class="standings-team-name">${escapeHtml(row.team.name)}</span>
            <span class="standings-team-players">${escapeHtml(
              formatTeamPlayers(row.team)
            )}</span>
          </td>
          <td>${row.played}</td>
          <td>${row.won}</td>
          <td>${row.lost}</td>
          <td>${pdText}</td>
          <td><strong>${row.pts}</strong></td>
          <td>${markHtml}</td>
        </tr>
      `;
    })
    .join("");
}

function renderMatchCard(match, teamMap, activeMatchId) {
  const teamA = teamMap.get(match.teamAId);
  const teamB = teamMap.get(match.teamBId);
  const aName = teamA ? teamA.name : "TBD";
  const bName = teamB ? teamB.name : "TBD";

  const playedSets = match.sets.filter((s, idx) => idx === 0 || s.a > 0 || s.b > 0);
  const aScores = playedSets.map((s) => s.a).join("  ");
  const bScores = playedSets.map((s) => s.b).join("  ");

  const statusClass =
    match.status === "completed"
      ? "status-completed"
      : match.status === "live"
      ? "status-live"
      : "status-pending";
  const statusLabel =
    match.status === "completed"
      ? "FINAL"
      : match.status === "live"
      ? "LIVE"
      : "UPCOMING";

  const timeHtml = match.timeSlot
    ? `<span class="match-time-badge">🕒 ${escapeHtml(match.timeSlot)}</span>`
    : "";

  let adminEditorHtml = "";
  if (appState.isAdmin && match.stage === "group") {
    const teamOpts = (selectedId) =>
      appState.tournament.teams
        .map(
          (t) =>
            `<option value="${escapeHtml(t.id)}" ${
              t.id === selectedId ? "selected" : ""
            }>${escapeHtml(t.name)}</option>`
        )
        .join("");

    const timeMatch = String(match.timeSlot || "").match(/^(\d{1,2}):(\d{2})/);
    const hhVal = timeMatch ? timeMatch[1].padStart(2, "0") : "";
    const mmVal = timeMatch ? timeMatch[2].padStart(2, "0") : "";

    adminEditorHtml = `
      <div class="match-admin-editor" data-edit-match-id="${escapeHtml(match.id)}">
        <select class="input edit-match-a" aria-label="Team A">${teamOpts(match.teamAId)}</select>
        <select class="input edit-match-b" aria-label="Team B">${teamOpts(match.teamBId)}</select>
        <div class="match-admin-time-row">
          <input type="text" inputmode="numeric" class="input edit-match-hh" placeholder="HH" value="${escapeHtml(
            hhVal
          )}" maxlength="2" aria-label="Hours" />
          <span class="time-colon">:</span>
          <input type="text" inputmode="numeric" class="input edit-match-mm" placeholder="MM" value="${escapeHtml(
            mmVal
          )}" maxlength="2" aria-label="Minutes" />
          <span class="time-pm">PM</span>
          <button type="button" class="btn btn-primary btn-sm save-match-meta-btn">Save</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="match-card ${match.id === activeMatchId ? "is-featured" : ""}" data-match-id="${escapeHtml(
    match.id
  )}">
      <div class="match-card-top">
        <span>${escapeHtml(match.label)} ${timeHtml}</span>
        <span class="status-pill ${statusClass}">${statusLabel}</span>
      </div>
      <div class="match-card-row ${match.winnerId && match.winnerId === match.teamAId ? "winner" : ""}">
        <span>${escapeHtml(aName)}</span>
        <span class="match-card-scores">${escapeHtml(aScores)}</span>
      </div>
      <div class="match-card-row ${match.winnerId && match.winnerId === match.teamBId ? "winner" : ""}">
        <span>${escapeHtml(bName)}</span>
        <span class="match-card-scores">${escapeHtml(bScores)}</span>
      </div>
      ${adminEditorHtml}
    </div>
  `;
}

function renderMatchesAndBracket() {
  const teamMap = getTeamMap();
  const { matches, activeMatchId } = appState.tournament;

  const knockouts = matches.filter((m) => m.stage !== "group");
  document.getElementById("knockout-container").innerHTML = knockouts
    .map((m) => renderMatchCard(m, teamMap, activeMatchId))
    .join("");

  let groupMatches = matches.filter((m) => m.stage === "group");
  if (appState.fixtureFilter === "live") {
    groupMatches = groupMatches.filter((m) => m.status !== "completed");
  } else if (appState.fixtureFilter === "completed") {
    groupMatches = groupMatches.filter((m) => m.status === "completed");
  }

  document.getElementById("group-matches-container").innerHTML =
    groupMatches.length > 0
      ? groupMatches.map((m) => renderMatchCard(m, teamMap, activeMatchId)).join("")
      : `<p class="helper-text">No fixtures match this filter.</p>`;

  document.querySelectorAll(".match-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".match-admin-editor")) return;
      selectActiveMatch(card.dataset.matchId);
    });
  });

  document.querySelectorAll(".match-admin-editor").forEach((editor) => {
    editor.addEventListener("click", (e) => e.stopPropagation());
    editor.querySelector(".save-match-meta-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      const matchId = editor.dataset.editMatchId;
      const teamAId = editor.querySelector(".edit-match-a").value;
      const teamBId = editor.querySelector(".edit-match-b").value;
      const hhRaw = editor.querySelector(".edit-match-hh").value.trim();
      const mmRaw = editor.querySelector(".edit-match-mm").value.trim();

      if (teamAId === teamBId) {
        showToast("Team A and Team B must be different teams.");
        return;
      }

      let timeSlot = "";
      if (hhRaw || mmRaw) {
        const hh = Number(hhRaw);
        const mm = Number(mmRaw);
        if (
          !/^\d{1,2}$/.test(hhRaw) ||
          !/^\d{1,2}$/.test(mmRaw) ||
          hh < 1 ||
          hh > 12 ||
          mm < 0 ||
          mm > 59
        ) {
          showToast("Enter valid HH (01–12) and MM (00–59) for PM.");
          return;
        }
        timeSlot = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} PM`;
      }

      const next = deepClone(appState.tournament);
      const target = next.matches.find((m) => m.id === matchId);
      if (!target) return;
      target.teamAId = teamAId;
      target.teamBId = teamBId;
      target.timeSlot = timeSlot;
      await persistTournament(next);
      showToast(`${target.label} updated!`);
    });
  });
}

function renderPollOptions(containerId, options, counts, votedPlayerId, onVote) {
  const container = document.getElementById(containerId);
  if (!options.length) {
    container.innerHTML = `<p class="helper-text">Teams must be assigned to this match before voting opens.</p>`;
    return;
  }

  const totalVotes = options.reduce((acc, opt) => acc + (counts[opt.id] || 0), 0);

  container.innerHTML = options
    .map((opt) => {
      const votes = counts[opt.id] || 0;
      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      const isChosen = votedPlayerId === opt.id;
      const hasVoted = Boolean(votedPlayerId);

      return `
        <div class="poll-option ${isChosen ? "voted" : ""}">
          <div class="poll-top">
            <div class="poll-player-info">
              <span class="poll-player-name">${escapeHtml(opt.name)}</span>
              <span class="poll-player-team">${escapeHtml(opt.teamName)}</span>
            </div>
            <div class="poll-right">
              <span class="poll-stats">${votes} (${pct}%)</span>
              <button type="button" class="btn btn-sm ${
                isChosen ? "btn-primary" : "btn-outline"
              }" data-vote-player="${escapeHtml(opt.id)}" ${hasVoted ? "disabled" : ""}>
                ${isChosen ? "✓ Voted" : hasVoted ? "Locked" : "Vote"}
              </button>
            </div>
          </div>
          <div class="poll-bar-bg">
            <div class="poll-bar-fill" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-vote-player]").forEach((btn) => {
    btn.addEventListener("click", () => {
      onVote(btn.dataset.votePlayer);
    });
  });
}

function renderPolls() {
  const match = getActiveMatch();
  const teamMap = getTeamMap();
  const teamA = match ? teamMap.get(match.teamAId) : null;
  const teamB = match ? teamMap.get(match.teamBId) : null;

  const potmLabel = match
    ? `${match.label}: ${teamA?.name || "TBD"} vs ${teamB?.name || "TBD"}`
    : "Current Match";
  document.getElementById("potm-match-label").textContent = potmLabel;
  document.getElementById("potm-tab-match-label").textContent = match?.label || "Live Match";

  const potmPlayers = [];
  if (teamA) {
    teamA.players.forEach((p) =>
      potmPlayers.push({ id: p.id, name: p.name, teamName: teamA.name })
    );
  }
  if (teamB) {
    teamB.players.forEach((p) =>
      potmPlayers.push({ id: p.id, name: p.name, teamName: teamB.name })
    );
  }

  const potmVotes = (match && appState.polls.potm?.[match.id]) || {};
  const potmVotedMap = getLocalVotesMap(STORAGE_VOTED_POTM_KEY);
  const votedPotmPlayer = match ? potmVotedMap[match.id] || null : null;

  const handlePotmVote = (playerId) =>
    castVote({ pollType: "potm", matchId: match.id, playerId });

  renderPollOptions(
    "potm-live-container",
    potmPlayers,
    potmVotes,
    votedPotmPlayer,
    handlePotmVote
  );
  renderPollOptions(
    "potm-tab-container",
    potmPlayers,
    potmVotes,
    votedPotmPlayer,
    handlePotmVote
  );

  // Player of the Tournament Leaderboard
  const pottCounts = appState.polls.pott || {};
  const allPlayers = [];
  for (const team of appState.tournament.teams) {
    for (const p of team.players) {
      allPlayers.push({ id: p.id, name: p.name, teamName: team.name });
    }
  }
  allPlayers.sort((a, b) => (pottCounts[b.id] || 0) - (pottCounts[a.id] || 0));

  const totalPott = allPlayers.reduce((sum, p) => sum + (pottCounts[p.id] || 0), 0);
  document.getElementById("pott-total-votes").textContent = `${totalPott} Vote${
    totalPott === 1 ? "" : "s"
  }`;

  const pottVotedMap = getLocalVotesMap(STORAGE_VOTED_POTT_KEY);
  const votedPottPlayer = pottVotedMap.global || null;

  renderPollOptions(
    "pott-container",
    allPlayers,
    pottCounts,
    votedPottPlayer,
    (playerId) => castVote({ pollType: "pott", matchId: null, playerId })
  );
}

function renderAll() {
  renderBannerAndMode();
  renderAdminConsole();
  renderScoreboard();
  renderStandings();
  renderMatchesAndBracket();
  renderPolls();
}

// ============================================================================
// Scorer & Navigation Actions
// ============================================================================
async function selectActiveMatch(matchId) {
  const next = deepClone(appState.tournament);
  const target = next.matches.find((m) => m.id === matchId);
  if (!target) return;

  if (appState.isScorer) {
    next.activeMatchId = matchId;
    if (target.status === "pending" && target.teamAId && target.teamBId) {
      target.status = "live";
    }
    await persistTournament(next);
  } else {
    // Audience can inspect any match locally without mutating cloud state
    appState.tournament.activeMatchId = matchId;
    renderAll();
  }
  switchTab("live");
}

function autoSeedFinalIfReady(tournament) {
  const sf1 = tournament.matches.find((m) => m.id === "sf1");
  const sf2 = tournament.matches.find((m) => m.id === "sf2");
  const fin = tournament.matches.find((m) => m.id === "final");
  if (!sf1 || !sf2 || !fin) return false;

  if (sf1.winnerId && sf2.winnerId) {
    const pristine =
      fin.status === "pending" &&
      fin.sets.every((s) => s.a === 0 && s.b === 0);
    if (pristine || (!fin.teamAId && !fin.teamBId)) {
      fin.teamAId = sf1.winnerId;
      fin.teamBId = sf2.winnerId;
      return true;
    }
  }
  return false;
}

async function adjustScore(teamSide, delta) {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match || !match.teamAId || !match.teamBId) return;

  const setObj = match.sets[match.activeSet];
  const key = teamSide === "A" ? "a" : "b";
  const updated = Math.max(0, Math.min(30, setObj[key] + delta));
  if (updated === setObj[key]) return;

  setObj[key] = updated;
  if (delta > 0) {
    match.server = teamSide;
  }

  const { aWins, bWins } = getMatchSetWins(match.sets);
  const matchDecided =
    match.stage === "group"
      ? aWins + bWins === 3
      : match.stage === "final"
      ? aWins >= 3 || bWins >= 3
      : aWins >= 2 || bWins >= 2;

  if (matchDecided) {
    match.status = "completed";
    match.winnerId = aWins > bWins ? match.teamAId : match.teamBId;
    autoSeedFinalIfReady(next);
    const teamMap = new Map(next.teams.map((t) => [t.id, t]));
    showToast(`Match complete! Winner: ${teamMap.get(match.winnerId)?.name || ""}`);
  } else {
    if (match.status === "completed") {
      match.status = "live";
      match.winnerId = null;
    } else if (match.status === "pending") {
      match.status = "live";
    }
  }

  await persistTournament(next);
}

async function toggleServer() {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match) return;
  match.server = match.server === "A" ? "B" : "A";
  await persistTournament(next);
}

async function switchSet(setIndex) {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match) return;
  match.activeSet = setIndex;
  await persistTournament(next);
}

async function toggleSetLineupLock() {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match) return;
  const teamA = next.teams.find((t) => t.id === match.teamAId);
  const teamB = next.teams.find((t) => t.id === match.teamBId);
  if (!teamA || !teamB) return;

  const setObj = match.sets[match.activeSet];
  if (!setObj.locked) {
    const aIds = getSetLineupIds(setObj, teamA, "A");
    const bIds = getSetLineupIds(setObj, teamB, "B");
    if (aIds.length !== 2 || bIds.length !== 2) {
      showToast("Select exactly 2 players for both teams before locking.");
      return;
    }
    setObj.lineupA = aIds;
    setObj.lineupB = bIds;
    setObj.locked = true;
    await persistTournament(next);
    showToast(`Set ${match.activeSet + 1} players locked!`);
  } else {
    setObj.locked = false;
    await persistTournament(next);
    showToast(`Set ${match.activeSet + 1} players unlocked.`);
  }
}

async function completeMatchManually() {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match || !match.teamAId || !match.teamBId) return;

  const { aWins, bWins } = getMatchSetWins(match.sets);
  if (aWins === bWins) {
    // Fallback to total points across sets if tie in sets
    const totalA = match.sets.reduce((acc, s) => acc + s.a, 0);
    const totalB = match.sets.reduce((acc, s) => acc + s.b, 0);
    if (totalA === totalB) {
      showToast("Scores are tied — score a decisive point before completing.");
      return;
    }
    match.winnerId = totalA > totalB ? match.teamAId : match.teamBId;
  } else {
    match.winnerId = aWins > bWins ? match.teamAId : match.teamBId;
  }

  // Round-robin validation: if this is a team's final group match, every player must have >= 1 set
  if (match.stage === "group") {
    match.status = "completed";
    for (const tid of [match.teamAId, match.teamBId]) {
      const remaining = next.matches.filter(
        (m) =>
          m.stage === "group" &&
          m.status !== "completed" &&
          (m.teamAId === tid || m.teamBId === tid)
      ).length;
      if (remaining === 0) {
        const team = next.teams.find((t) => t.id === tid);
        if (team) {
          const rrCounts = countPlayerGroupSets(next.matches, team);
          const unplayed = team.players.filter((p) => (rrCounts.get(p.id) || 0) === 0);
          if (unplayed.length > 0) {
            showToast(
              `Round-robin rule: ${unplayed
                .map((p) => p.name)
                .join(", ")} (${team.name}) must play at least 1 set.`
            );
            return;
          }
        }
      }
    }
  }

  match.status = "completed";
  autoSeedFinalIfReady(next);
  await persistTournament(next);
  showToast("Match completed and standings updated!");
}

async function reopenMatch() {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const match = next.matches.find((m) => m.id === next.activeMatchId);
  if (!match) return;
  match.status = "live";
  match.winnerId = null;
  await persistTournament(next);
  showToast("Match reopened.");
}

async function seedSemiFinals() {
  if (!appState.isAdmin) {
    showToast("Only Admin can seed Semi-Finals.");
    return;
  }
  const next = deepClone(appState.tournament);
  const groupMatches = next.matches.filter((m) => m.stage === "group");
  const remaining = groupMatches.filter((m) => m.status !== "completed").length;
  if (remaining > 0) {
    showToast(
      `Complete all group stage matches before seeding Semi-Finals (${remaining} remaining).`
    );
    return;
  }
  const { rows } = computeStandings(next.teams, next.matches);
  if (rows.length < 4) {
    showToast("At least 4 teams are required for Semi-Finals.");
    return;
  }

  const sf1 = next.matches.find((m) => m.id === "sf1");
  const sf2 = next.matches.find((m) => m.id === "sf2");
  if (!sf1 || !sf2) return;

  sf1.teamAId = rows[0].team.id;
  sf1.teamBId = rows[3].team.id;
  sf1.sets = [{ a: 0, b: 0 }, { a: 0, b: 0 }, { a: 0, b: 0 }];
  sf1.activeSet = 0;
  sf1.server = "A";
  sf1.status = "live";
  sf1.winnerId = null;

  sf2.teamAId = rows[1].team.id;
  sf2.teamBId = rows[2].team.id;
  sf2.sets = [{ a: 0, b: 0 }, { a: 0, b: 0 }, { a: 0, b: 0 }];
  sf2.activeSet = 0;
  sf2.server = "A";
  sf2.status = "pending";
  sf2.winnerId = null;

  next.activeMatchId = "sf1";
  await persistTournament(next);
  showToast(
    `Semi-Finals seeded: ${rows[0].team.name} vs ${rows[3].team.name} & ${rows[1].team.name} vs ${rows[2].team.name}`
  );
  switchTab("matches");
}

async function seedFinalFromSemis() {
  if (!appState.isScorer) return;
  const next = deepClone(appState.tournament);
  const sf1 = next.matches.find((m) => m.id === "sf1");
  const sf2 = next.matches.find((m) => m.id === "sf2");
  const fin = next.matches.find((m) => m.id === "final");

  if (!sf1?.winnerId || !sf2?.winnerId) {
    showToast("Complete both Semi-Final matches first to seed the Final.");
    return;
  }

  fin.teamAId = sf1.winnerId;
  fin.teamBId = sf2.winnerId;
  fin.sets = Array.from({ length: 5 }, () => ({ a: 0, b: 0 }));
  fin.activeSet = 0;
  fin.server = "A";
  fin.status = "live";
  fin.winnerId = null;
  next.activeMatchId = "final";

  await persistTournament(next);
  showToast("Championship Final seeded!");
  switchTab("live");
}

// ============================================================================
// Admin Mode & Team Name Randomiser
// ============================================================================
function parsePoolNames(rawText) {
  const seen = new Set();
  const result = [];
  for (const part of String(rawText || "").split(/[\n,]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean.slice(0, 32));
    }
  }
  return result;
}

function setAdminUnsaved(flag) {
  appState.adminHasUnsaved = flag;
  document
    .getElementById("admin-unsaved-badge")
    .classList.toggle("hidden", !flag);
}

function updateDrawLockUI() {
  const drawBtn = document.getElementById("perform-draw-btn");
  const lockBtn = document.getElementById("lock-team-names-btn");
  const hintEl = document.getElementById("draw-lock-hint");
  const namesInput = document.getElementById("admin-team-names-input");
  const teamsSection = document.getElementById("admin-teams-section");

  if (drawBtn) drawBtn.disabled = !appState.teamNamesLocked;
  if (namesInput) namesInput.disabled = appState.teamNamesLocked;
  if (teamsSection) teamsSection.classList.toggle("hidden", !appState.teamNamesLocked);

  if (lockBtn) {
    lockBtn.textContent = appState.teamNamesLocked
      ? "🔓 Unlock Teams"
      : "🔒 Lock Teams";
  }
  if (hintEl) {
    hintEl.textContent = appState.teamNamesLocked
      ? "Teams locked — add players below or run unbiased draw"
      : "Lock Teams to add players or run draw";
  }
}

function updateTeamNamesCountBadge() {
  const el = document.getElementById("admin-team-names-input");
  const names = parsePoolNames(el ? el.value : "");
  const badge = document.getElementById("team-names-count-badge");
  if (badge) {
    badge.textContent = `${names.length} team${names.length === 1 ? "" : "s"}`;
  }
  const countInput = document.getElementById("admin-team-count");
  if (countInput && names.length >= 2) {
    countInput.value = Math.min(11, names.length);
  }
  return names;
}

function toggleLockTeamNames() {
  if (!appState.isAdmin) return;
  if (!appState.teamNamesLocked) {
    const teamNames = updateTeamNamesCountBadge();
    if (teamNames.length < 2) {
      showToast("Enter at least 2 team names before locking.");
      return;
    }
    if (teamNames.length > 16) {
      showToast("Maximum of 16 teams supported.");
      return;
    }
    const perTeam = getPlayersPerTeam();
    const existing = appState.adminDraftTeams || appState.tournament.teams;
    const stamp = Date.now().toString(36).slice(-4);

    appState.adminDraftTeams = teamNames.map((name, idx) => {
      const prev = existing[idx];
      const players = Array.from({ length: perTeam }, (_, pIdx) => ({
        id: prev?.players?.[pIdx]?.id || `p_${stamp}_${idx + 1}_${pIdx + 1}`,
        name: prev?.players?.[pIdx]?.name || `Player ${pIdx + 1}`,
      }));
      return {
        id: prev?.id || `t_${stamp}_${idx + 1}`,
        name,
        players,
      };
    });

    appState.teamNamesLocked = true;
    localStorage.setItem(STORAGE_TEAM_NAMES_LOCKED_KEY, "1");
    setAdminUnsaved(true);
    showToast(`${teamNames.length} teams locked! Add players below or run the random draw.`);
  } else {
    appState.teamNamesLocked = false;
    localStorage.removeItem(STORAGE_TEAM_NAMES_LOCKED_KEY);
    showToast("Teams unlocked for editing.");
  }
  renderAdminConsole();
}

function cryptoShuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    let rand;
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      rand = buf[0] / (0xffffffff + 1);
    } else {
      rand = Math.random();
    }
    const j = Math.floor(rand * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function updatePlayerPoolBadge() {
  const teamCount = Math.max(
    2,
    Math.min(11, Number(document.getElementById("admin-team-count").value) || 4)
  );
  const perTeam = getPlayersPerTeam();
  const needed = teamCount * perTeam;
  const players = parsePoolNames(
    document.getElementById("admin-player-pool-input").value
  );
  document.getElementById(
    "player-pool-count-badge"
  ).textContent = `${players.length} / ${needed} players`;
  return { teamCount, perTeam, needed, players };
}

function performUnbiasedDraw() {
  if (!appState.teamNamesLocked) {
    showToast("Lock Team Names first before performing the random draw.");
    return;
  }
  const { teamCount, perTeam, needed, players } = updatePlayerPoolBadge();
  if (players.length < needed) {
    showToast(
      `Need ${needed} players for ${teamCount} teams × ${perTeam} players (currently ${players.length}).`
    );
    return;
  }

  const shuffledPlayers = cryptoShuffle(players.slice(0, needed));
  const existingTeams = appState.adminDraftTeams || appState.tournament.teams;
  const stamp = Date.now().toString(36).slice(-4);

  const drawnTeams = [];
  for (let t = 0; t < teamCount; t++) {
    const slice = shuffledPlayers.slice(t * perTeam, (t + 1) * perTeam);
    const lockedName =
      String(existingTeams[t]?.name || "").trim() || `Team ${t + 1}`;

    drawnTeams.push({
      id: existingTeams[t]?.id || `t_${stamp}_${t + 1}`,
      name: lockedName,
      players: slice.map((pName, pIdx) => ({
        id: `p_${stamp}_${t + 1}_${pIdx + 1}`,
        name: pName,
      })),
    });
  }

  appState.adminDraftTeams = drawnTeams;
  setAdminUnsaved(true);
  renderAdminConsole(drawnTeams.map((t) => t.id));
  showToast(
    `Unbiased draw complete (${teamCount} teams × ${perTeam} players)! Click Save & Publish.`
  );
}

function renderAdminConsole(flashTeamIds = []) {
  if (!appState.isAdmin) return;

  if (!appState.poolInitialized) {
    document.getElementById("admin-team-names-input").value =
      appState.tournament.teams.map((t) => t.name).join("\n");
    const savedPlayers = localStorage.getItem(STORAGE_PLAYER_POOL_KEY);
    if (savedPlayers !== null) {
      document.getElementById("admin-player-pool-input").value = savedPlayers;
    } else {
      document.getElementById("admin-player-pool-input").value =
        appState.tournament.teams
          .flatMap((t) => t.players.map((p) => p.name))
          .join("\n");
    }
    document.getElementById("admin-team-count").value =
      appState.tournament.teams.length || 4;
    document.getElementById("admin-players-per-team").value =
      appState.tournament.teams[0]?.players?.length || DEFAULT_PLAYERS_PER_TEAM;
    appState.poolInitialized = true;
  }
  updateTeamNamesCountBadge();
  updateDrawLockUI();
  updatePlayerPoolBadge();

  if (!appState.adminDraftTeams || !appState.adminHasUnsaved) {
    appState.adminDraftTeams = deepClone(appState.tournament.teams);
    document.getElementById("admin-tournament-title").value =
      appState.tournament.title || "Badminton Doubles Open";
    setAdminUnsaved(false);
  }

  const perTeam = getPlayersPerTeam();
  const listEl = document.getElementById("admin-teams-list");
  const canRemove = appState.adminDraftTeams.length > 2;

  listEl.innerHTML = appState.adminDraftTeams
    .map((team, idx) => {
      const playerInputs = Array.from({ length: perTeam }, (_, pIdx) => {
        const pName = team.players[pIdx]?.name || "";
        return `
          <div class="field-group">
            <label>Player ${pIdx + 1}</label>
            <input class="input admin-player-input" data-player-idx="${pIdx}" type="text" value="${escapeHtml(
          pName
        )}" maxlength="32" ${appState.teamNamesLocked ? "" : "disabled"} required />
          </div>
        `;
      }).join("");

      return `
      <div class="admin-team-card" data-admin-team-id="${escapeHtml(team.id)}">
        <div class="admin-team-card-head">
          <span>Team ${idx + 1} (${perTeam} Player${perTeam === 1 ? "" : "s"})</span>
          ${
            canRemove
              ? `<button type="button" class="btn btn-ghost btn-sm" data-remove-team="${escapeHtml(
                  team.id
                )}" title="Remove this team">✕ Remove</button>`
              : ""
          }
        </div>
        <div class="field-group">
          <label>Team Name ${appState.teamNamesLocked ? "🔒" : ""}</label>
          <input class="input admin-team-name-input ${
            flashTeamIds.includes(team.id) ? "input-flash" : ""
          }" type="text" value="${escapeHtml(team.name)}" maxlength="32" ${
        appState.teamNamesLocked ? "disabled" : ""
      } required />
        </div>
        <div class="admin-players-grid">
          ${playerInputs}
        </div>
      </div>
    `;
    })
    .join("");

  listEl.querySelectorAll(".admin-team-card").forEach((card) => {
    const teamId = card.dataset.adminTeamId;
    const team = appState.adminDraftTeams.find((t) => t.id === teamId);
    if (!team) return;

    card.querySelector(".admin-team-name-input").addEventListener("input", (e) => {
      team.name = e.target.value;
      setAdminUnsaved(true);
    });

    card.querySelectorAll(".admin-player-input").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const idx = Number(inp.dataset.playerIdx);
        if (!team.players[idx]) {
          team.players[idx] = { id: `${team.id}_p${idx + 1}`, name: "" };
        }
        team.players[idx].name = e.target.value;
        setAdminUnsaved(true);
      });
    });

    const rollBtn = card.querySelector("[data-roll-team]");
    rollBtn?.addEventListener("click", () => randomizeSingleTeamName(teamId));

    const removeBtn = card.querySelector("[data-remove-team]");
    removeBtn?.addEventListener("click", () => removeDraftTeam(teamId));
  });
}

function pickRandomNameForTeam(pool, excludeTeamId, currentName) {
  const usedByOthers = new Set(
    appState.adminDraftTeams
      .filter((t) => t.id !== excludeTeamId)
      .map((t) => t.name.trim().toLowerCase())
  );

  let candidates = pool.filter(
    (name) =>
      !usedByOthers.has(name.toLowerCase()) &&
      name.toLowerCase() !== String(currentName || "").trim().toLowerCase()
  );

  if (candidates.length === 0) {
    candidates = pool.filter((name) => !usedByOthers.has(name.toLowerCase()));
  }
  if (candidates.length === 0) {
    candidates = pool.filter(
      (name) => name.toLowerCase() !== String(currentName || "").trim().toLowerCase()
    );
  }
  if (candidates.length === 0) {
    candidates = pool;
  }

  return candidates[Math.floor(Math.random() * candidates.length)];
}

function randomizeSingleTeamName(teamId) {
  const pool = updatePoolCountBadge();
  if (pool.length === 0) {
    showToast("Add at least one name to the randomiser list first.");
    return;
  }
  const team = appState.adminDraftTeams?.find((t) => t.id === teamId);
  if (!team) return;

  const picked = pickRandomNameForTeam(pool, teamId, team.name);
  team.name = picked;
  setAdminUnsaved(true);
  renderAdminConsole([teamId]);
  showToast(`Assigned "${picked}" — click Save & Publish to apply.`);
}

function randomizeAllTeamNames() {
  const pool = updatePoolCountBadge();
  if (pool.length === 0) {
    showToast("Add at least one name to the randomiser list first.");
    return;
  }
  if (!appState.adminDraftTeams?.length) return;

  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const flashed = [];
  appState.adminDraftTeams.forEach((team, idx) => {
    team.name = shuffled[idx % shuffled.length];
    flashed.push(team.id);
  });

  setAdminUnsaved(true);
  renderAdminConsole(flashed);

  if (pool.length < appState.adminDraftTeams.length) {
    showToast(
      `Randomized all teams (some names repeated because list has ${pool.length} names).`
    );
  } else {
    showToast("Randomized unique team names! Click Save & Publish to apply.");
  }
}

function addDraftTeam() {
  if (appState.teamNamesLocked) {
    showToast("Unlock Team Names first to add a new team.");
    return;
  }
  if (!appState.adminDraftTeams) {
    appState.adminDraftTeams = deepClone(appState.tournament.teams);
  }
  if (appState.adminDraftTeams.length >= 16) {
    showToast("Maximum of 16 teams supported.");
    return;
  }

  const suffix = Date.now().toString(36).slice(-4);
  const teamId = `t_${suffix}`;
  const defaultName = `Team ${appState.adminDraftTeams.length + 1}`;

  appState.adminDraftTeams.push({
    id: teamId,
    name: defaultName,
    players: Array.from({ length: getPlayersPerTeam() }, (_, idx) => ({
      id: `p_${suffix}_${idx + 1}`,
      name: `Player ${idx + 1}`,
    })),
  });
  setAdminUnsaved(true);
  renderAdminConsole([teamId]);
}

function removeDraftTeam(teamId) {
  if (!appState.adminDraftTeams || appState.adminDraftTeams.length <= 2) {
    showToast("At least 2 teams are required.");
    return;
  }
  appState.adminDraftTeams = appState.adminDraftTeams.filter(
    (t) => t.id !== teamId
  );
  setAdminUnsaved(true);
  renderAdminConsole();
}

function validateAndCleanDraftTeams() {
  const perTeam = getPlayersPerTeam();
  const cleaned = [];
  for (let i = 0; i < appState.adminDraftTeams.length; i++) {
    const t = appState.adminDraftTeams[i];
    const teamName = String(t.name || "").trim();
    if (!teamName) {
      showToast(`Team ${i + 1} must have a team name.`);
      return null;
    }
    const cleanedPlayers = [];
    for (let pIdx = 0; pIdx < perTeam; pIdx++) {
      const pName = String(t.players?.[pIdx]?.name || "").trim();
      if (!pName) {
        showToast(`Team ${i + 1} must have all ${perTeam} player names.`);
        return null;
      }
      cleanedPlayers.push({
        id: t.players[pIdx]?.id || `${t.id}_p${pIdx + 1}`,
        name: pName.slice(0, 32),
      });
    }
    cleaned.push({
      id: t.id,
      name: teamName.slice(0, 32),
      players: cleanedPlayers,
    });
  }
  return cleaned;
}

async function saveAdminChanges(forceRebuildSchedule = false) {
  if (!appState.isAdmin) return;
  const cleanedTeams = validateAndCleanDraftTeams();
  if (!cleanedTeams) return;

  const next = deepClone(appState.tournament);
  next.title =
    document.getElementById("admin-tournament-title").value.trim() ||
    "Badminton Doubles Open";

  const oldIds = next.teams.map((t) => t.id).join(",");
  const newIds = cleanedTeams.map((t) => t.id).join(",");
  const rosterChanged = oldIds !== newIds;

  next.teams = cleanedTeams;

  if (forceRebuildSchedule || rosterChanged) {
    const groupMatches = generateRoundRobinMatches(next.teams);
    const knockouts = [
      createEmptyMatch("sf1", "semifinal", "Semi-Final 1 (#1 vs #4)", null, null, "pending"),
      createEmptyMatch("sf2", "semifinal", "Semi-Final 2 (#2 vs #3)", null, null, "pending"),
      createEmptyMatch("final", "final", "Championship Final", null, null, "pending"),
    ];
    next.matches = [...groupMatches, ...knockouts];
    next.activeMatchId = groupMatches[0]?.id || "sf1";
  }

  setAdminUnsaved(false);
  await persistTournament(next);
  showToast(
    forceRebuildSchedule || rosterChanged
      ? "Teams saved & round-robin schedule rebuilt!"
      : "Team names & players published live!"
  );
}

async function resetTournament() {
  if (!appState.isAdmin) return;
  const fresh = {
    title: appState.tournament.title || "Badminton Doubles Open",
    scorerPin: appState.tournament.scorerPin || APP_CONFIG.defaultScorerPin || "1234",
    adminPin: appState.tournament.adminPin || APP_CONFIG.defaultAdminPin || "9999",
    teams: [],
    matches: [],
    activeMatchId: "none",
    updatedAt: Date.now(),
  };

  const freshPolls = createInitialPollsState();
  appState.polls = freshPolls;

  if (appState.useCloud && appState.db) {
    const pRef = doc(appState.db, "tournaments", TOURNAMENT_ID, "meta", "polls");
    await setDoc(pRef, freshPolls);
  } else {
    localStorage.setItem(LOCAL_POLLS_KEY, JSON.stringify(freshPolls));
    broadcast?.postMessage({ type: "polls", payload: freshPolls });
  }

  localStorage.removeItem(STORAGE_VOTED_POTM_KEY);
  localStorage.removeItem(STORAGE_VOTED_POTT_KEY);
  localStorage.removeItem(STORAGE_PLAYER_POOL_KEY);
  localStorage.removeItem(STORAGE_TEAM_NAMES_LOCKED_KEY);

  appState.teamNamesLocked = false;
  appState.adminDraftTeams = [];
  appState.poolInitialized = false;
  setAdminUnsaved(false);

  const teamNamesInput = document.getElementById("admin-team-names-input");
  const playerPoolInput = document.getElementById("admin-player-pool-input");
  if (teamNamesInput) teamNamesInput.value = "";
  if (playerPoolInput) playerPoolInput.value = "";

  await persistTournament(fresh);
  showToast("All tournament data, teams, players, scores & polls wiped.");
}

// ============================================================================
// UI Event Wiring
// ============================================================================
function switchTab(tabName) {
  appState.activeTab = tabName;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

function wireEvents() {
  // Navigation tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Fixture filters
  document.querySelectorAll("#fixture-filter .filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.fixtureFilter = btn.dataset.filter;
      document.querySelectorAll("#fixture-filter .filter-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderMatchesAndBracket();
    });
  });

  // Share button
  document.getElementById("share-btn").addEventListener("click", async () => {
    const shareUrl = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: appState.tournament.title || "Badminton Doubles Live",
          text: "Follow live scores, standings, and fan polls!",
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Live link copied to clipboard!");
    } catch {
      showToast("Copy link from your browser address bar.");
    }
  });

  // Mode toggle (Audience <-> Scorer)
  document.getElementById("mode-toggle-btn").addEventListener("click", () => {
    if (appState.isScorer) {
      appState.isScorer = false;
      sessionStorage.removeItem(STORAGE_SCORER_SESSION_KEY);
      renderAll();
      showToast("Switched to Audience Mode (Read-Only).");
    } else {
      document.getElementById("pin-input").value = "";
      document.getElementById("pin-error").classList.add("hidden");
      document.getElementById("pin-modal").classList.remove("hidden");
      setTimeout(() => document.getElementById("pin-input").focus(), 40);
    }
  });

  // PIN form
  document.getElementById("pin-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = document.getElementById("pin-input").value.trim();
    const expected = String(
      appState.tournament.scorerPin || APP_CONFIG.defaultScorerPin || "1234"
    );
    if (entered === expected) {
      appState.isScorer = true;
      sessionStorage.setItem(STORAGE_SCORER_SESSION_KEY, "1");
      document.getElementById("pin-modal").classList.add("hidden");
      renderAll();
      showToast("Scorer Mode unlocked!");
    } else {
      document.getElementById("pin-error").classList.remove("hidden");
    }
  });

  // Score buttons
  document.querySelectorAll(".btn-score").forEach((btn) => {
    btn.addEventListener("click", () => {
      adjustScore(btn.dataset.team, Number(btn.dataset.delta));
    });
  });

  // Set switcher
  document.querySelectorAll("#set-switcher .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchSet(Number(btn.dataset.set)));
  });

  // Server toggle & match completion
  document.getElementById("toggle-server-btn").addEventListener("click", toggleServer);
  document
    .getElementById("lock-lineup-btn")
    .addEventListener("click", toggleSetLineupLock);
  document
    .getElementById("complete-match-btn")
    .addEventListener("click", completeMatchManually);
  document.getElementById("reopen-match-btn").addEventListener("click", reopenMatch);

  // Match selector
  document.getElementById("match-selector").addEventListener("change", (e) => {
    selectActiveMatch(e.target.value);
  });

  // Seeding
  document.getElementById("seed-sf-btn").addEventListener("click", seedSemiFinals);
  document
    .getElementById("bracket-seed-sf-btn")
    .addEventListener("click", seedSemiFinals);
  document
    .getElementById("seed-final-btn")
    .addEventListener("click", seedFinalFromSemis);

  // Admin mode toggle (header + mobile footer button)
  const handleAdminToggle = () => {
    if (appState.isAdmin) {
      appState.isAdmin = false;
      setAdminUnsaved(false);
      sessionStorage.removeItem(STORAGE_ADMIN_SESSION_KEY);
      renderAll();
      showToast("Exited Admin Mode.");
    } else {
      document.getElementById("admin-pin-input").value = "";
      document.getElementById("admin-pin-error").classList.add("hidden");
      document.getElementById("admin-pin-modal").classList.remove("hidden");
      setTimeout(() => document.getElementById("admin-pin-input").focus(), 40);
    }
  };
  document.getElementById("admin-toggle-btn").addEventListener("click", handleAdminToggle);
  document.getElementById("footer-admin-btn")?.addEventListener("click", handleAdminToggle);

  // Admin PIN form
  document.getElementById("admin-pin-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = document.getElementById("admin-pin-input").value.trim();
    const expected = String(
      appState.tournament.adminPin || APP_CONFIG.defaultAdminPin || "9999"
    );
    if (entered === expected) {
      appState.isAdmin = true;
      sessionStorage.setItem(STORAGE_ADMIN_SESSION_KEY, "1");
      document.getElementById("admin-pin-modal").classList.add("hidden");
      renderAll();
      showToast("Admin Mode unlocked!");
    } else {
      document.getElementById("admin-pin-error").classList.remove("hidden");
    }
  });

  // Admin Console events
  document
    .getElementById("admin-tournament-title")
    .addEventListener("input", () => setAdminUnsaved(true));

  document
    .getElementById("admin-team-count")
    .addEventListener("input", updatePlayerPoolBadge);

  document
    .getElementById("admin-players-per-team")
    .addEventListener("input", () => {
      updatePlayerPoolBadge();
      renderAdminConsole();
    });

  document
    .getElementById("admin-player-pool-input")
    .addEventListener("input", (e) => {
      localStorage.setItem(STORAGE_PLAYER_POOL_KEY, e.target.value);
      updatePlayerPoolBadge();
    });

  document
    .getElementById("admin-team-names-input")
    .addEventListener("input", () => {
      updateTeamNamesCountBadge();
      updatePlayerPoolBadge();
    });

  document
    .getElementById("perform-draw-btn")
    .addEventListener("click", performUnbiasedDraw);

  document
    .getElementById("lock-team-names-btn")
    .addEventListener("click", toggleLockTeamNames);

  document
    .getElementById("save-admin-teams-btn")
    .addEventListener("click", () => saveAdminChanges(false));
  document
    .getElementById("rebuild-schedule-btn")
    .addEventListener("click", () => saveAdminChanges(true));

  document
    .getElementById("admin-scorer-pin-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const newPin = document
        .getElementById("admin-scorer-pin-input")
        .value.trim();
      if (newPin.length < 4) {
        showToast("Scorer PIN must be at least 4 characters.");
        return;
      }
      const next = deepClone(appState.tournament);
      next.scorerPin = newPin;
      await persistTournament(next);
      document.getElementById("admin-scorer-pin-input").value = "";
      showToast("Scorer PIN updated!");
    });

  document
    .getElementById("admin-pin-change-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const newPin = document.getElementById("admin-new-pin-input").value.trim();
      if (newPin.length < 4) {
        showToast("Admin PIN must be at least 4 characters.");
        return;
      }
      const next = deepClone(appState.tournament);
      next.adminPin = newPin;
      await persistTournament(next);
      document.getElementById("admin-new-pin-input").value = "";
      showToast("Admin PIN updated!");
    });

  document
    .getElementById("admin-reset-tournament-btn")
    .addEventListener("click", resetTournament);

  // Close modal buttons & backdrop click
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.closeModal).classList.add("hidden");
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.add("hidden");
    });
  });
}

// ============================================================================
// Bootstrap
// ============================================================================
wireEvents();
renderAll();
initSync();
