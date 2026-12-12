/*************************
 * ADMIN CONSOLE
 * The Classic
 * Tabs: Setup | Draft | Pairs | Scores
 *************************/

const ADMIN_PASSWORD_HASH = "2d9a49b4c204c1cc6171bc0c0475dd15199036e1dc179884a301744a2672954d";
const VALID_USERS = ["admin", "foursome1", "foursome2", "foursome3", "foursome4"];
// Scan-to-score tokens now live in data.json (meta.foursomeTokens) so they can
// be rotated each season from the admin console without a code change.
let hasUnsavedChanges = false;
// Drafted players per team (the captain makes one more). Follows the Event Setup
// "players per team" setting: 6v6 = 5 picks and 3 pairs, 8v8 = 7 picks and 4 pairs.
function teamPickLimit() { return ClassicTeams.pickLimit(data); }

async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

let expandedMatches = new Set();
let grossMatches = new Set(); // matches showing optional gross-score inputs
let loadedLastUpdated = null;
let activeTab = "draft";
let adminUser = "";
let userRole = "admin"; // "admin" or "foursome"
let userFoursome = null; // 0, 1, 2 (index)

// Login handling
async function handleLogin(e) {
  e.preventDefault();
  const user = document.getElementById("login-user").value.trim();
  const pass = document.getElementById("login-pass").value;
  const errorEl = document.getElementById("login-error");

  const userLower = user.toLowerCase();
  if (!VALID_USERS.includes(userLower)) {
    errorEl.textContent = "Invalid username";
    document.getElementById("login-pass").value = "";
    document.getElementById("login-pass").focus();
    return;
  }

  const passHash = await hashPassword(pass);
  if (passHash !== ADMIN_PASSWORD_HASH) {
    errorEl.textContent = "Invalid password";
    document.getElementById("login-pass").value = "";
    document.getElementById("login-pass").focus();
    return;
  }

  adminUser = userLower;
  localStorage.setItem("adminAuth", "true");
  localStorage.setItem("adminUser", userLower);
  localStorage.setItem("adminLoginTime", Date.now().toString());
  // Keep the plaintext on this device to authenticate saves server-side.
  try { localStorage.setItem("adminPass", pass); } catch (e) {}
  applyRole();
  showAdmin();
}

function applyRole() {
  const match = adminUser.match(/^foursome(\d)$/);
  if (match) {
    userRole = "foursome";
    userFoursome = parseInt(match[1]) - 1; // 0-indexed
  } else {
    userRole = "admin";
    userFoursome = null;
  }
}

function isFoursomeUser() {
  return userRole === "foursome";
}

function showAdmin(initialData) {
  document.getElementById("login-overlay").classList.add("hidden");
  document.getElementById("admin-app").style.display = "";

  // Hide tabs + admin-only buttons for foursome users
  const tabBar = document.querySelector(".admin-tabs");
  const clearBtn = document.querySelector(".btn-danger");
  const archiveBtn = document.getElementById("archive-btn");
  const eyebrow = document.getElementById("admin-eyebrow");
  const title = document.getElementById("admin-title");
  const subtitle = document.getElementById("admin-subtitle");

  if (isFoursomeUser()) {
    if (tabBar) tabBar.style.display = "none";
    if (clearBtn) clearBtn.style.display = "none";
    if (archiveBtn) archiveBtn.style.display = "none";
    if (eyebrow) eyebrow.textContent = `Foursome ${userFoursome + 1} Scorer`;
    if (title) title.textContent = `Foursome ${userFoursome + 1}`;
    if (subtitle) subtitle.textContent = "Enter hole-by-hole scores for your matches.";
    // Next Hole saves from the one-hole stepper.
    document.body.classList.add("foursome-mode");
  } else {
    document.body.classList.remove("foursome-mode");
    if (tabBar) tabBar.style.display = "";
    if (clearBtn) clearBtn.style.display = "";
    if (archiveBtn) archiveBtn.style.display = "";
    if (eyebrow) eyebrow.textContent = "Admin Console";
    if (title) title.textContent = "Admin Console";
    if (subtitle) subtitle.textContent = "Draft players, build matchups, and enter scores.";
  }

  loadData(initialData);
}

function logout() {
  if (pendingSave) return showToast("Wait for the save to finish.", "error");
  if (hasUnsavedChanges && !confirm("You have unsaved changes. Log out anyway?")) return;
  localStorage.removeItem("adminAuth");
  localStorage.removeItem("adminUser");
  localStorage.removeItem("adminLoginTime");
  adminUser = "";
  data = null;
  foursomeHole = null;
  render._initialized = false;
  renderEventSetup._done = false;
  document.getElementById("save-reminder").style.display = "none";
  hasUnsavedChanges = false;
  document.getElementById("admin-app").style.display = "none";
  document.getElementById("login-overlay").classList.remove("hidden");
  document.getElementById("login-form").reset();
  document.getElementById("login-error").textContent = "";
}

function isSessionExpired() {
  const loginTime = localStorage.getItem("adminLoginTime");
  if (!loginTime) return true;
  const elapsed = Date.now() - parseInt(loginTime, 10);
  const EIGHT_HOURS = 8 * 60 * 60 * 1000;
  return elapsed > EIGHT_HOURS;
}

// Scan-to-score: log a foursome in directly from its QR token (no password).
// Tokens are read from the live data (meta.foursomeTokens) so they rotate each
// season. Async because it needs the current data to validate the token.
async function tryTokenLogin() {
  const token = new URLSearchParams(window.location.search).get("s");
  if (!token) return false;
  let json;
  try { json = await fetchLiveData(); } catch (e) { return false; }
  const num = json && json.meta && json.meta.foursomeTokens
    ? json.meta.foursomeTokens[token] : null;
  if (!num) return false;
  adminUser = "foursome" + num;
  localStorage.setItem("adminAuth", "true");
  localStorage.setItem("adminUser", adminUser);
  localStorage.setItem("adminLoginTime", Date.now().toString());
  try { localStorage.setItem("foursomeToken", token); } catch (e) {}
  applyRole();
  showAdmin(json);
  // Strip the token from the URL so it isn't bookmarked or shared onward
  try {
    window.history.replaceState({}, document.title, window.location.pathname);
  } catch (e) {}
  return true;
}

// On load: QR token first, otherwise restore an existing session
(async () => {
  if (await tryTokenLogin()) return;
  if (localStorage.getItem("adminAuth") === "true") {
    if (isSessionExpired()) {
      localStorage.removeItem("adminAuth");
      localStorage.removeItem("adminUser");
      localStorage.removeItem("adminLoginTime");
    } else {
      adminUser = localStorage.getItem("adminUser") || "";
      applyRole();
      showAdmin();
    }
  }
})();

/*************************
 * LOAD DATA
 *************************/
let data;
const dataKey = () => isFoursomeUser() ? `classicGroupData:${userFoursome}` : "classicAdminData_v4";
const unsavedKey = () => isFoursomeUser() ? `classicGroupUnsaved:${userFoursome}` : "classicUnsaved";


function getCachedData() {
  try {
    const cached = localStorage.getItem(dataKey());
    return cached ? JSON.parse(cached) : null;
  } catch (error) {
    console.warn("Unable to read cached data.", error);
    return null;
  }
}

function saveCachedData(updatedData) {
  try {
    localStorage.setItem(dataKey(), JSON.stringify(updatedData));
  } catch (error) {
    console.warn("Unable to cache data.", error);
  }
}

function validateData(d) {
  const errors = [];
  if (!d || typeof d !== "object") {
    errors.push("Data is missing or not an object.");
    return errors;
  }
  if (!d.players || typeof d.players !== "object" || Object.keys(d.players).length === 0) {
    errors.push("Players object is missing or empty.");
  }
  if (!Array.isArray(d.matches)) {
    errors.push("Matches array is missing.");
  } else {
    const expectedMatches = ClassicTeams.teamSize(d) / 2;
    if (d.matches.length !== expectedMatches) {
      errors.push(`Expected ${expectedMatches} matches, found ${d.matches.length}.`);
    }
    d.matches.forEach((m, i) => {
      if (!Array.isArray(m.playerIds)) {
        errors.push(`Match ${i + 1} is missing playerIds array.`);
      }
      if (!Array.isArray(m.partnerIds)) {
        errors.push(`Match ${i + 1} is missing partnerIds array.`);
      }
      if (!m.points || typeof m.points !== "object") {
        errors.push(`Match ${i + 1} is missing points object.`);
      }
    });
  }
  return errors;
}

function loadData(initialData) {
  const cached = getCachedData();
  hasUnsavedChanges = false;
  if (cached) {
    try { hasUnsavedChanges = localStorage.getItem(unsavedKey()) === "1"; } catch {}
    if (hasUnsavedChanges) {
      document.getElementById("save-reminder").style.display = "block";
      showToast("Unsaved edits restored. Save to upload.", "error");
    }
    data = cached;
    loadedLastUpdated = cached.meta?.lastUpdated || null;
    render();
  }

  (initialData ? Promise.resolve(initialData) : fetchLiveData())
    .then(json => {
      const errors = validateData(json);
      if (errors.length > 0) {
        alert("Tournament data is invalid:\n\n" + errors.join("\n") + "\n\nPlease contact admin.");
        console.error("Data validation errors:", errors);
        return;
      }
      // Don't clobber in-progress edits that haven't been saved yet.
      if (hasUnsavedChanges) return;
      if (!data || isNewerData(json, data)) {
        data = json;
        loadedLastUpdated = json.meta?.lastUpdated || null;
        render();
        saveCachedData(json);
        saveLeaderboardCache(json);
      }
    })
    .catch(err => {
      if (cached) showToast("Offline — using the last data on this device.", "error");
      else alert("Error loading tournament data. Please refresh.");
      console.error(err);
    });
}

/*************************
 * TAB SWITCHING
 *************************/
function switchTab(tab) {
  activeTab = tab;

  // Update tab buttons
  document.querySelectorAll(".admin-tab").forEach(btn => btn.classList.remove("active"));
  const activeBtn = document.getElementById(`tab-btn-${tab}`);
  if (activeBtn) activeBtn.classList.add("active");

  // Update tab content
  document.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
  const activeContent = document.getElementById(`tab-${tab}`);
  if (activeContent) activeContent.classList.add("active");

  // Re-render the active tab
  if (data) render();
}

function detectDefaultTab() {
  if (!data) return "draft";

  if (ClassicTeams.draftStatus(data).state !== "complete") return "draft";

  // All drafted but no matchups set -> Matchups tab
  const hasMatchups = data.matches.every(isValidMatchup);
  if (!hasMatchups) return "matchups";

  // Matchups set -> Score Entry tab
  return "scores";
}

/*************************
 * RENDER DISPATCH
 *************************/
function render() {
  try {
    if (isFoursomeUser()) {
      // Foursome users: always scores tab, only their foursome
      activeTab = "scores";
      document.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
      const scoresTab = document.getElementById("tab-scores");
      if (scoresTab) scoresTab.classList.add("active");

      renderFoursomeStepper();
      return;
    }

    // Auto-detect tab on first load
    if (!render._initialized) {
      render._initialized = true;
      const defaultTab = detectDefaultTab();
      if (defaultTab !== activeTab) {
        switchTab(defaultTab);
        return; // switchTab calls render
      }
    }

    if (activeTab === "setup") {
      renderEventSetup();
    } else if (activeTab === "draft") {
      renderDraft();
    } else if (activeTab === "matchups") {
      renderMatchupBuilder();
    } else if (activeTab === "scores") {
      renderStats();
      renderTotals();
      renderFoursomes();
    }
  } catch (err) {
    console.error("Render error:", err);
    alert("Error rendering page: " + err.message + "\n\nTry refreshing the page.");
  }
}

/*************************
 * DRAFT TAB
 *************************/
function renderDraft() {
  const T = ClassicTeams(data);
  const gh = document.getElementById("admin-team-green-header");
  const rh = document.getElementById("admin-team-red-header");
  if (gh) gh.textContent = T.green.label;
  if (rh) rh.textContent = T.red.label;

  const players = Object.entries(data.players);
  const teamGreen = players.filter(([, p]) => p.team === "green" && !p.captain).sort((a, b) => a[1].rank - b[1].rank);
  const teamRed = players.filter(([, p]) => p.team === "red" && !p.captain).sort((a, b) => a[1].rank - b[1].rank);
  const pool = players.filter(([, p]) => p.team === null && !p.captain).sort((a, b) => a[1].rank - b[1].rank);
  const { state, text } = ClassicTeams.draftStatus(data);
  const status = document.getElementById("admin-draft-status");
  status.className = `draft-status draft-status--${state}`;
  status.textContent = state === "complete" ? "Draft complete — open Pairs" : text;

  // Team columns
  renderAdminTeamColumn("admin-team-green-slots", teamGreen, teamPickLimit());
  renderAdminTeamColumn("admin-team-red-slots", teamRed, teamPickLimit());

  // Player pool
  renderDraftPool(pool);
}

function renderAdminTeamColumn(elId, players, slots) {
  const el = document.getElementById(elId);
  if (!el) return;

  let html = "";
  for (let i = 0; i < slots; i++) {
    const entry = players[i];
    if (entry) {
      const [id, p] = entry;
      html += `
        <div class="draft-slot draft-slot--filled" style="animation-delay: ${i * 0.08}s">
          <div class="draft-slot__rank">#${p.rank}</div>
          <div class="draft-slot__name">${escapeHTML(p.name)}</div>
          <div class="draft-slot__pops">${p.pops} pops</div>
          <button class="draft-slot__undraft" onclick="undraftPlayer('${id}')">Remove</button>
        </div>`;
    } else {
      html += `
        <div class="draft-slot draft-slot--empty">
          <div class="draft-slot__placeholder">Pick ${i + 1}</div>
        </div>`;
    }
  }
  el.innerHTML = html;
}

function renderDraftPool(pool) {
  const header = document.getElementById("admin-pool-header");
  const grid = document.getElementById("admin-pool-grid");
  if (!header || !grid) return;

  if (pool.length === 0) {
    header.style.display = "none";
    grid.innerHTML = "";
    return;
  }
  header.style.display = "";

  const T = ClassicTeams(data);
  grid.innerHTML = pool.map(([id, p]) => {
    const greenBtn = `<button class="btn-green" onclick="draftPlayer('${id}', 'green')">${escapeHTML(T.green.label)}</button>`;
    const redBtn = `<button class="btn-red" onclick="draftPlayer('${id}', 'red')">${escapeHTML(T.red.label)}</button>`;

    return `
      <div class="draft-pool-card player-card">
        <div class="rank-badge">${p.rank}</div>
        <div class="pool-player-name">${escapeHTML(p.name)}</div>
        <div class="pool-player-info">${p.pops} pops</div>
        <div class="pool-actions">
          ${greenBtn}
          ${redBtn}
        </div>
      </div>
    `;
  }).join("");
}

function draftPlayer(id, team) {
  if (!data.players[id]) return;

  // Count drafted players on the team (captains don't count toward the 5 picks).
  const teamCount = Object.values(data.players).filter(p => p.team === team && !p.captain).length;
  if (teamCount >= teamPickLimit()) {
    const T = ClassicTeams(data);
    alert(`${T.label(team)} is full (${teamPickLimit()} picks plus the captain).`);
    return;
  }

  data.players[id].team = team;
  markUnsaved();
  render();
}

function undraftPlayer(id) {
  if (!confirm(`Remove ${data.players[id].name} from their team?`)) return;

  data.players[id].team = null;

  // Clear player from any match slots
  data.matches.forEach(match => {
    [0, 1].forEach(side => {
      if (match.playerIds[side] === id) match.playerIds[side] = null;
      if (match.partnerIds && match.partnerIds[side] === id) match.partnerIds[side] = null;
    });
  });

  markUnsaved();
  render();
}

/*************************
 * MATCHUP BUILDER TAB
 *************************/
function renderMatchupBuilder() {
  const container = document.getElementById("matchup-builder-container");
  const statusEl = document.getElementById("matchup-status");
  if (!container) return;

  const T = ClassicTeams(data);
  const greenPlayers = Object.entries(data.players)
    .filter(([id, p]) => p.team === "green")
    .sort((a, b) => a[1].rank - b[1].rank);
  const redPlayers = Object.entries(data.players)
    .filter(([id, p]) => p.team === "red")
    .sort((a, b) => a[1].rank - b[1].rank);

  const draft = ClassicTeams.draftStatus(data);
  if (draft.state !== "complete") {
    if (statusEl) {
      statusEl.className = "draft-status draft-status--waiting";
      statusEl.textContent = draft.text;
    }
    container.innerHTML = "";
    return;
  }

  // Find which players are already assigned to matches
  const assignedGreen = new Set();
  const assignedRed = new Set();
  data.matches.forEach(match => {
    [0, 1].forEach(side => {
      ClassicTeams.pairIds(match, side).forEach(id => {
        const p = data.players[id];
        if (!p) return;
        if (p.team === "green") assignedGreen.add(id);
        if (p.team === "red") assignedRed.add(id);
      });
    });
  });

  const matchSlots = ClassicTeams.teamSize(data);
  const allAssigned = assignedGreen.size === matchSlots && assignedRed.size === matchSlots;
  if (statusEl) {
    if (allAssigned) {
      statusEl.className = "draft-status draft-status--complete";
      statusEl.textContent = "Pairs ready — open Scores to enter results.";
    } else {
      statusEl.className = "draft-status draft-status--live";
      statusEl.textContent = `Assign pairs to each match (${assignedGreen.size + assignedRed.size}/${matchSlots * 2} players assigned)`;
    }
  }

  // One 2v2 match per foursome: two dropdowns per side (lead + partner).
  let html = "";
  data.matches.forEach((match, matchIndex) => {
    html += `<div class="matchup-builder-foursome"><h3>Foursome ${matchIndex + 1}</h3>`;
    html += `<div class="matchup-builder-match">`;

    html += `<div>
      <label>${escapeHTML(T.green.label)}</label>
      ${buildMatchupSelect(match, 0, 0, matchIndex, greenPlayers, assignedGreen)}
      ${buildMatchupSelect(match, 0, 1, matchIndex, greenPlayers, assignedGreen)}
    </div>`;

    html += `<div class="matchup-builder-vs">VS</div>`;

    html += `<div>
      <label>${escapeHTML(T.red.label)}</label>
      ${buildMatchupSelect(match, 1, 0, matchIndex, redPlayers, assignedRed)}
      ${buildMatchupSelect(match, 1, 1, matchIndex, redPlayers, assignedRed)}
    </div>`;

    html += `</div></div>`; // end match, end foursome
  });

  container.innerHTML = html;
}

// Read/write one slot of a match. Slot 0 is the side's lead (playerIds), slot 1
// its partner (partnerIds).
function getMatchSlot(match, side, slot) {
  const arr = slot === 0 ? match.playerIds : match.partnerIds;
  return (arr && arr[side]) || null;
}

function setMatchSlot(match, side, slot, id) {
  if (slot === 0) {
    match.playerIds[side] = id || null;
  } else {
    if (!Array.isArray(match.partnerIds)) match.partnerIds = [null, null];
    match.partnerIds[side] = id || null;
  }
}

function buildMatchupSelect(match, side, slot, matchIndex, teamPlayers, assignedSet) {
  const currentId = getMatchSlot(match, side, slot);
  let html = `<select onchange="updateMatchupPlayer(${matchIndex}, ${side}, ${slot}, this.value)">`;
  html += `<option value="">-- ${slot === 0 ? "Player 1" : "Player 2"} --</option>`;

  teamPlayers.forEach(([id, p]) => {
    // Show if: currently selected for this slot, or not assigned elsewhere
    const isSelected = currentId === id;
    const isAvailable = !assignedSet.has(id) || isSelected;
    if (!isAvailable) return;

    html += `<option value="${id}" ${isSelected ? "selected" : ""}>${escapeHTML(p.name)}${p.captain ? " (Capt)" : ""}</option>`;
  });

  html += `</select>`;
  return html;
}

function updateMatchupPlayer(matchIndex, side, slot, playerId) {
  setMatchSlot(data.matches[matchIndex], side, slot, playerId);
  markUnsaved();
  render();
}

/*************************
 * SCORE ENTRY TAB
 *************************/
function renderStats() {
  const statuses = data.matches.map(match => ClassicTeams.score(match).status);
  const complete = statuses.filter(s => s === "complete").length;
  const inProgress = statuses.filter(s => s === "in_progress").length;
  const notStarted = statuses.length - complete - inProgress;
  const progress = Math.round(complete / statuses.length * 100);
  document.getElementById("stat-complete").textContent = complete;
  document.getElementById("stat-in-progress").textContent = inProgress;
  document.getElementById("stat-not-started").textContent = notStarted;
  document.getElementById("stat-progress").textContent = progress + "%";
}

function renderTotals() {
  const totals = ClassicTeams.totals(data);
  const T = ClassicTeams(data);

  const gName = document.getElementById("total-green-name");
  const rName = document.getElementById("total-red-name");
  if (gName) gName.textContent = T.green.label;
  if (rName) rName.textContent = T.red.label;

  document.getElementById("total-green").textContent = totals.green.toFixed(1);
  document.getElementById("total-red").textContent = totals.red.toFixed(1);

  const greenCard = document.querySelector(".total-card.green");
  const redCard = document.querySelector(".total-card.red");

  greenCard.classList.remove("winning");
  redCard.classList.remove("winning");

  if (totals.green > totals.red) {
    greenCard.classList.add("winning");
  } else if (totals.red > totals.green) {
    redCard.classList.add("winning");
  }
}

function renderFoursomes() {
  const container = document.getElementById("foursomes");
  container.innerHTML = "";

  data.matches.forEach((match, index) => {
    const group = document.createElement("div");
    group.className = "foursome-container";
    const title = document.createElement("div");
    title.className = "foursome-title";
    title.textContent = `Foursome ${index + 1}`;
    group.append(title, buildMatch(match, index));
    container.appendChild(group);
  });
}

let foursomeHole = null; // 1..18, the hole currently on screen

function fsMatchesForUser() {
  const out = [];
  [userFoursome].forEach(i => {
    if (data.matches[i]) out.push({ i, match: data.matches[i] });
  });
  return out;
}

function fsHoleValue(match, h) {
  const v = match.points.holes ? match.points.holes[h] : null;
  return (v === null || v === undefined) ? null : v;
}

// First hole the foursome hasn't fully entered yet, so the scorer opens where
// play actually is rather than back at hole 1.
function fsFirstOpenHole() {
  const ms = fsMatchesForUser();
  const live = ms.filter(({ match }) => isValidMatchup(match));
  if (!live.length) return 1;
  for (let h = 1; h <= 18; h++) {
    if (live.some(({ match }) => fsHoleValue(match, h) === null)) return h;
  }
  return 18;
}

function renderFoursomeStepper() {
  const container = document.getElementById("foursomes");
  if (!container) return;
  if (foursomeHole === null) foursomeHole = fsFirstOpenHole();
  const h = foursomeHole;
  const par = holePar(h);
  const nineName = h <= 9 ? "Front 9 \u00b7 Scramble" : "Back 9 \u00b7 Alternate Shot";
  const ms = fsMatchesForUser();

  // Jump strip: tap any hole to edit it. Colour marks how far along it is.
  let strip = '<div class="fs-strip" id="fs-strip">';
  for (let n = 1; n <= 18; n++) {
    const vals = ms.map(({ match }) => fsHoleValue(match, n));
    const done = vals.length && vals.every(v => v !== null);
    const some = vals.some(v => v !== null);
    const cls = "fs-pill"
      + (n === h ? " fs-pill--current" : "")
      + (done ? " fs-pill--done" : some ? " fs-pill--partial" : "");
    strip += `<button class="${cls}" onclick="fsGoHole(${n})">${n}</button>`;
  }
  strip += "</div>";

  const head = `<div class="fs-holehead">
      <div class="fs-holenum">HOLE ${h}</div>
      <div class="fs-holemeta">${nineName} &middot; Par ${par}</div>
    </div>`;

  let cards = "";
  ms.forEach(({ i, match }) => {
    if (!isValidMatchup(match)) {
      cards += `<div class="fs-card fs-card--invalid">Match ${match.id}: pairs not set — ask the admin.</div>`;
      return;
    }
    const T = ClassicTeams(data);
    const [p1, p2] = match.playerIds;
    const cL = T.color(T.sideOf(data.players[p1]) || "green");
    const cR = T.color(T.sideOf(data.players[p2]) || "red");
    const p1Name = escapeHTML(ClassicTeams.pairName(match, 0, data.players, " & "));
    const p2Name = escapeHTML(ClassicTeams.pairName(match, 1, data.players, " & "));
    const v = fsHoleValue(match, h);

    cards += `
      <div class="fs-card" style="--cL:${cL};--cR:${cR}">
        <div class="fs-cardtop"><span class="fs-mtitle">Match ${match.id}</span></div>
        <div class="fs-btns">
          <button class="fs-btn fs-btn--l ${v === 1 ? "active" : ""}" onclick="setHoleResult(${i}, ${h}, 1)">${p1Name}</button>
          <button class="fs-btn fs-btn--tie ${v === 0.5 ? "active" : ""}" onclick="setHoleResult(${i}, ${h}, 0.5)">Tie</button>
          <button class="fs-btn fs-btn--r ${v === 0 ? "active" : ""}" onclick="setHoleResult(${i}, ${h}, 0)">${p2Name}</button>
        </div>
      </div>`;
  });

  const nextLabel = h < 18 ? "Next Hole &rarr;" : "Finish &amp; Save &check;";
  const nav = `<div class="fs-nav">
      <button class="fs-navbtn fs-navbtn--prev" ${h <= 1 ? "disabled" : ""} onclick="fsPrev()">&larr; Prev</button>
      <div class="fs-navstatus" id="fs-savestatus">${hasUnsavedChanges ? "Unsaved" : "Saved &check;"}</div>
      <button class="fs-navbtn fs-navbtn--next" onclick="fsNext()">${nextLabel}</button>
    </div>`;

  const top = `<div class="fs-top">
      <span class="fs-title">Foursome ${userFoursome + 1}</span>
      <button class="fs-logout" onclick="logout()">Log out</button>
    </div>`;

  container.innerHTML = `<div class="fs-stepper">${top}${strip}${head}${cards}${nav}</div>`;

  const cur = container.querySelector(".fs-pill--current");
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ inline: "center", block: "nearest" });
}

// Set a hole result for one match and refresh the stepper in place.
// Navigation saves any pending changes on the way (Next Hole doubles as Save).
function fsGoHole(n) {
  if (hasUnsavedChanges) saveData();
  foursomeHole = Math.max(1, Math.min(18, n));
  renderFoursomeStepper();
}
function fsNext() { fsGoHole(foursomeHole + 1); }
function fsPrev() { fsGoHole(foursomeHole - 1); }

function buildMatch(match, matchIndex) {
  const div = document.createElement("div");
  div.className = "match";
  div.id = `match-${matchIndex}`;

  if (expandedMatches.has(matchIndex)) {
    div.classList.add("expanded");
  }

  const front = match.points.front9;
  const back = match.points.back9;
  const bothDecided = ClassicTeams.score(match).decided;
  const closed = !!match.closed;
  const anyPlayed = front !== null || back !== null;

  let status = "not-started";
  let statusText = "Not Started";
  if (closed || bothDecided) {
    status = "complete";
    statusText = "Final";
    div.classList.add("complete");
  } else if (anyPlayed) {
    status = "in-progress";
    statusText = "In Progress";
  }
  if (closed) div.classList.add("closed");

  const valid = isValidMatchup(match);
  const anySet = [0, 1].some(side => ClassicTeams.pairIds(match, side).length > 0);
  if (!valid && anySet) {
    div.classList.add("invalid");
  }

  const pairLabel = side => {
    const ids = ClassicTeams.pairIds(match, side);
    if (!ids.length) return "Not Selected";
    return ids.map(id => escapeHTML(data.players[id].name) + (data.players[id].captain ? ' (Capt)' : '')).join(" &amp; ");
  };
  const p1 = ClassicTeams.pairIds(match, 0).length > 0;
  const p2 = ClassicTeams.pairIds(match, 1).length > 0;
  const p1Name = pairLabel(0);
  const p2Name = pairLabel(1);

  const header = `
    <div class="match-header" onclick="toggleMatch(${matchIndex})">
      <div class="match-title">Match ${match.id}</div>
      <div class="match-status-badge ${status}">${statusText}</div>
    </div>
    <div class="match-preview" onclick="toggleMatch(${matchIndex})">
      <div><strong>${p1Name}</strong> vs <strong>${p2Name}</strong></div>
      <div>
        F9: ${front === null ? "-" : front} |
        B9: ${back === null ? "-" : back} |
        Tot: ${match.points.total == null ? "-" : match.points.total}
      </div>
    </div>
  `;

  const playerSelects = `
      <div class="teams-row">
        <div class="team-select-box team-green">
          <label>${escapeHTML(ClassicTeams(data).green.label)} Pair</label>
          ${buildTeamSelect(match, 0, 0, matchIndex, 'green')}
          ${buildTeamSelect(match, 0, 1, matchIndex, 'green')}
        </div>
        <div class="vs-text">VS</div>
        <div class="team-select-box team-red">
          <label>${escapeHTML(ClassicTeams(data).red.label)} Pair</label>
          ${buildTeamSelect(match, 1, 0, matchIndex, 'red')}
          ${buildTeamSelect(match, 1, 1, matchIndex, 'red')}
        </div>
      </div>`;

  const closeBtn = valid
    ? `<button class="match-btn ${closed ? 'match-btn--reopen' : 'match-btn--close'}" onclick="toggleCloseMatch(${matchIndex})">${closed ? 'Reopen Match' : 'Close Out — Final'}</button>`
    : '';
  const details = `
    <div class="match-details">
      ${!valid && (p1 || p2) ? '<div class="error-message">Invalid matchup: each side needs two different players from the same team, one pair per team.</div>' : ''}
      ${playerSelects}
      ${valid ? buildHoleByHoleGrid(match, matchIndex) : ''}
      <div class="match-actions">
        ${closeBtn}
        <button class="match-btn" onclick="clearMatch(${matchIndex})">
          Clear Scores
        </button>
      </div>
    </div>
  `;

  div.innerHTML = header + details;
  return div;
}

function buildTeamSelect(match, side, slot, matchIndex, team) {
  const selectId = `player-${matchIndex}-${side}-${slot}`;
  let html = `<select id="${selectId}" onchange="updatePlayer(${matchIndex}, ${side}, ${slot}, this.value)">`;
  html += `<option value="">-- Select Player ${slot + 1} --</option>`;

  const sortedPlayers = Object.entries(data.players)
    .filter(([id, p]) => p.team === team)
    .sort((a, b) => a[1].rank - b[1].rank);

  sortedPlayers.forEach(([id, p]) => {
    const selected = getMatchSlot(match, side, slot) === id ? 'selected' : '';
    const label = p.captain ? `${escapeHTML(p.name)} (Capt)` : escapeHTML(p.name);
    html += `<option value="${id}" ${selected}>${label}</option>`;
  });

  html += '</select>';
  return html;
}

/*************************
 * HOLE-BY-HOLE SCORING
 *************************/

function holePar(hole) {
  return data.course?.[hole <= 9 ? "front9" : "back9"]?.[hole]?.par ?? "—";
}

// Derive the hole winner from the two team scores: 1 = p1 (Team Red pair),
// 0 = p2 (Team Blue pair), 0.5 tie. No handicap strokes in the 2v2 format.
function winnerFromGross(match, holeNum, g1, g2) {
  if (g1 == null || g2 == null || g1 === "" || g2 === "") return null;
  const a = Number(g1), b = Number(g2);
  return a < b ? 1 : b < a ? 0 : 0.5;
}

function toggleGross(matchIndex) {
  if (grossMatches.has(matchIndex)) grossMatches.delete(matchIndex);
  else grossMatches.add(matchIndex);
  render();
}

function setHoleGross(matchIndex, holeNum, playerIndex, value) {
  const match = data.matches[matchIndex];
  if (!match.points.gross) match.points.gross = {};
  const pair = match.points.gross[holeNum] || [null, null];
  const v = value === "" ? null : Math.max(1, Math.min(20, parseInt(value, 10) || 0));
  pair[playerIndex] = v;
  match.points.gross[holeNum] = pair;

  if (pair.every(v => v !== null) || v === null) {
    ClassicTeams.recordHole(match, holeNum, winnerFromGross(match, holeNum, ...pair));
  }
  markUnsaved();
  updateMatchInPlace(matchIndex);
}

function nineSummaryText(st, p1Name, p2Name) {
  if (st.played === 0) return "Not started";
  const winner = st.leader === 1 ? p1Name : p2Name;
  if (st.clinched && st.remaining > 0) return `${winner} won ${Math.abs(st.lead)}&${st.remaining}`;
  if (st.remaining === 0) return st.lead === 0 ? "Halved" : `${winner} wins`;
  if (st.lead === 0) return `All square (thru ${st.played})`;
  return `${winner} ${Math.abs(st.lead)} up (thru ${st.played})`;
}

function buildHoleByHoleGrid(match, matchIndex) {
  const p1Name = escapeHTML(ClassicTeams.pairName(match, 0, data.players) || "Red");
  const p2Name = escapeHTML(ClassicTeams.pairName(match, 1, data.players) || "Blue");
  const holes = match.points.holes || {};

  const { front9: f9, back9: b9, total: t18 } = ClassicTeams.score(match);

  let html = `<div class="hole-scoring-section">`;

  // Nine result summary bar (clinch-aware)
  html += `<div class="nine-results-bar">
    <div class="nine-result-item">
      <span class="nine-result-label">Front 9 &middot; Scramble</span>
      <span class="nine-result-value ${f9.played === 0 ? 'pending' : ''} ${f9.clinched ? 'clinched' : ''}">${nineSummaryText(f9, p1Name, p2Name)}</span>
    </div>
    <div class="nine-result-item">
      <span class="nine-result-label">Back 9 &middot; Alt Shot</span>
      <span class="nine-result-value ${b9.played === 0 ? 'pending' : ''} ${b9.clinched ? 'clinched' : ''}">${nineSummaryText(b9, p1Name, p2Name)}</span>
    </div>
    <div class="nine-result-item">
      <span class="nine-result-label">Overall 18</span>
      <span class="nine-result-value ${t18.played === 0 ? 'pending' : ''} ${t18.clinched ? 'clinched' : ''}">${nineSummaryText(t18, p1Name, p2Name)}</span>
    </div>
  </div>`;

  // "Match decided" nudge toward Close Out.
  const bothDecided = f9.decided && b9.decided && t18.decided;
  html += `<div class="match-decided-note" id="decided-note-${matchIndex}" ${bothDecided && !match.closed ? '' : 'style="display:none;"'}>Match decided &mdash; tap <b>Close Out &mdash; Final</b> below to lock it. Remaining holes are optional.</div>`;

  // Optional gross-score mode (team score per hole; no handicap strokes)
  const grossMode = grossMatches.has(matchIndex);
  const popsNote = "No handicap strokes";
  html += `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin:8px 0; flex-wrap:wrap;">
    <label style="font-size:0.85em; color:#0d3d1f; font-weight:600; display:flex; align-items:center; gap:6px; cursor:pointer;">
      <input type="checkbox" onchange="toggleGross(${matchIndex})" ${grossMode ? "checked" : ""}> Gross scoring (auto-scores holes)
    </label>
    <span style="font-size:0.78em; color:#006747; font-weight:600;">${popsNote}</span>
  </div>`;
  const gross = match.points.gross || {};

  // Front 9 grid
  html += `<div class="hole-grid-section">
    <div class="hole-grid-label">Front 9 &middot; Scramble</div>
    <div class="hole-grid">`;
  for (let h = 1; h <= 9; h++) {
    const redundant = f9.clinched && t18.clinched && (holes[h] === null || holes[h] === undefined);
    html += buildHoleRow(h, holes[h], p1Name, p2Name, matchIndex, grossMode, gross, redundant);
  }
  html += `</div></div>`;

  // Back 9 grid
  html += `<div class="hole-grid-section">
    <div class="hole-grid-label">Back 9 &middot; Alternate Shot</div>
    <div class="hole-grid">`;
  for (let h = 10; h <= 18; h++) {
    const redundant = b9.clinched && t18.clinched && (holes[h] === null || holes[h] === undefined);
    html += buildHoleRow(h, holes[h], p1Name, p2Name, matchIndex, grossMode, gross, redundant);
  }
  html += `</div></div>`;

  html += `</div>`;
  return html;
}

function buildHoleRow(holeNum, value, p1Name, p2Name, matchIndex, grossMode, gross, redundant) {
  const par = holePar(holeNum);
  const isP1 = value === 1;
  const isHalved = value === 0.5;
  const isP2 = value === 0;

  let grossRow = "";
  if (grossMode) {
    const g = (gross && gross[holeNum]) || [null, null];
    const dot = `<span class="g-net"></span>`;
    grossRow = `
      <div class="hole-gross">
        <input type="number" inputmode="numeric" min="1" max="20" aria-label="${p1Name} score" placeholder="Red" value="${g[0] == null ? "" : g[0]}" onchange="setHoleGross(${matchIndex}, ${holeNum}, 0, this.value)">
        ${dot}
        <input type="number" inputmode="numeric" min="1" max="20" aria-label="${p2Name} score" placeholder="Blue" value="${g[1] == null ? "" : g[1]}" onchange="setHoleGross(${matchIndex}, ${holeNum}, 1, this.value)">
      </div>`;
  }

  return `
    <div class="hole-row${redundant ? ' hole-row--redundant' : ''}" data-hole="${holeNum}">
      <div class="hole-info">
        <span class="hole-num">${holeNum}</span>
        <span class="hole-par">Par ${par}</span>
      </div>
      <div class="hole-buttons">
        <button class="hole-btn hole-btn-p1 ${isP1 ? 'active' : ''}" data-hole="${holeNum}" data-res="1" onclick="setHoleResult(${matchIndex}, ${holeNum}, 1)">${p1Name}</button>
        <button class="hole-btn hole-btn-halved ${isHalved ? 'active' : ''}" data-hole="${holeNum}" data-res="0.5" onclick="setHoleResult(${matchIndex}, ${holeNum}, 0.5)">Tie</button>
        <button class="hole-btn hole-btn-p2 ${isP2 ? 'active' : ''}" data-hole="${holeNum}" data-res="0" onclick="setHoleResult(${matchIndex}, ${holeNum}, 0)">${p2Name}</button>
      </div>
      ${grossRow}
    </div>`;
}

function setHoleResult(matchIndex, holeNum, value) {
  const match = data.matches[matchIndex];
  const current = match.points.holes?.[holeNum];
  ClassicTeams.recordHole(match, holeNum, current === value ? null : value);
  markUnsaved();
  if (isFoursomeUser()) renderFoursomeStepper();
  else updateMatchInPlace(matchIndex);
}

// Update only the hole buttons and nine-result summary for a match
// without rebuilding the entire DOM (preserves expand state and scroll position)
function updateMatchInPlace(matchIndex) {
  const match = data.matches[matchIndex];
  const matchEl = document.getElementById(`match-${matchIndex}`);
  if (!matchEl) { render(); return; }

  const p1Name = escapeHTML(ClassicTeams.pairName(match, 0, data.players) || "Red");
  const p2Name = escapeHTML(ClassicTeams.pairName(match, 1, data.players) || "Blue");
  const holes = match.points.holes || {};

  // Update each hole's button highlight from the current value. Buttons are
  // selected by their stable data-hole/data-res attributes, and the active
  // class simply reflects whether that button's result matches the value.
  matchEl.querySelectorAll('.hole-btn[data-hole]').forEach(btn => {
    const h = Number(btn.getAttribute('data-hole'));
    const res = Number(btn.getAttribute('data-res')); // 1, 0.5, or 0
    const v = holes[h];
    btn.classList.toggle('active', v !== null && v !== undefined && v === res);
  });

  // Update the nine-result summary bar (clinch-aware) and dim dead holes.
  const { front9: f9, back9: b9, total: t18 } = ClassicTeams.score(match);

  const nineValues = matchEl.querySelectorAll('.nine-result-value');
  if (nineValues[0]) {
    nineValues[0].textContent = nineSummaryText(f9, p1Name, p2Name);
    nineValues[0].classList.toggle('pending', f9.played === 0);
    nineValues[0].classList.toggle('clinched', f9.clinched);
  }
  if (nineValues[1]) {
    nineValues[1].textContent = nineSummaryText(b9, p1Name, p2Name);
    nineValues[1].classList.toggle('pending', b9.played === 0);
    nineValues[1].classList.toggle('clinched', b9.clinched);
  }
  if (nineValues[2]) {
    nineValues[2].textContent = nineSummaryText(t18, p1Name, p2Name);
    nineValues[2].classList.toggle('pending', t18.played === 0);
    nineValues[2].classList.toggle('clinched', t18.clinched);
  }

  // Dim now-redundant (unplayed) holes in a clinched nine.
  matchEl.querySelectorAll('.hole-row[data-hole]').forEach(row => {
    const h = Number(row.getAttribute('data-hole'));
    const st = h <= 9 ? f9 : b9;
    const v = holes[h];
    row.classList.toggle('hole-row--redundant', st.clinched && t18.clinched && (v === null || v === undefined));
  });

  // Update match header status badge (Final once both nines are decided).
  const front = match.points.front9;
  const back = match.points.back9;
  const bothDecided = f9.decided && b9.decided && t18.decided;
  const closed = !!match.closed;
  let status = 'not-started';
  let statusText = 'Not Started';
  if (closed || bothDecided) { status = 'complete'; statusText = 'Final'; }
  else if (front !== null || back !== null) { status = 'in-progress'; statusText = 'In Progress'; }

  const badge = matchEl.querySelector('.match-status-badge');
  if (badge) {
    badge.className = `match-status-badge ${status}`;
    badge.textContent = statusText;
  }
  matchEl.classList.toggle('complete', closed || bothDecided);

  // Toggle the "match decided" nudge.
  const note = document.getElementById(`decided-note-${matchIndex}`);
  if (note) note.style.display = (bothDecided && !closed) ? '' : 'none';

  // Update match preview F9/B9 line
  const preview = matchEl.querySelector('.match-preview div:last-child');
  if (preview) {
    preview.textContent = `F9: ${front === null ? '-' : front} | B9: ${back === null ? '-' : back} | Tot: ${match.points.total == null ? '-' : match.points.total}`;
  }

  // Also update the totals panel (non-destructive)
  if (!isFoursomeUser()) { renderTotals(); renderStats(); }
}

function isValidMatchup(match) {
  const sideTeams = [0, 1].map(side => {
    const ids = ClassicTeams.pairIds(match, side);
    if (ids.length !== 2 || ids[0] === ids[1]) return null;
    const teams = ids.map(id => data.players[id] && data.players[id].team);
    return teams[0] && teams[0] === teams[1] ? teams[0] : null;
  });
  return !!sideTeams[0] && !!sideTeams[1] && sideTeams[0] !== sideTeams[1];
}

/*************************
 * UPDATE FUNCTIONS
 *************************/
function updatePlayer(matchIndex, side, slot, playerId) {
  setMatchSlot(data.matches[matchIndex], side, slot, playerId);
  markUnsaved();
  render();
}

function clearAll() {
  if (!confirm("Reset EVERYTHING? This will undo the draft, matchups, and all scores.")) return;
  if (!confirm("Are you sure? This cannot be undone without re-drafting.")) return;

  resetRound();

  markUnsaved();
  render._initialized = false;
  switchTab("draft");
  // Persist the reset immediately, forcing past the optimistic lock — Clear All
  // is meant to wipe whatever is on the server, so a conflict shouldn't block it.
  saveData(true);
}

// Throw away this device's unsaved edits and reload the latest from the server.
// Used to recover from a save conflict without leaving the admin stuck behind a
// stale cached copy (loadData skips the network while classicUnsaved is set).
function discardAndReload() {
  hasUnsavedChanges = false;
  try { localStorage.removeItem(unsavedKey()); } catch (e) {}
  try { localStorage.removeItem(dataKey()); } catch (e) {}
  loadedLastUpdated = null;
  data = null;
  render._initialized = false;
  renderEventSetup._done = false;
  showToast("Loading the latest…");
  loadData();
}

function resetScore(match) {
  match.points = { front9: null, back9: null, total: null, holes: {} };
  match.status = "not_started";
  match.closed = false;
}

function resetRound() {
  for (const player of Object.values(data.players)) {
    if (!player.captain) player.team = null;
  }
  for (const match of data.matches) {
    match.playerIds = [null, null];
    match.partnerIds = [null, null];
    resetScore(match);
  }
  data.meta.scoreLog = [];
}

function clearMatch(matchIndex) {
  if (!confirm("Clear all scores for this match?")) return;
  resetScore(data.matches[matchIndex]);
  markUnsaved();
  render();
}

function toggleMatch(index) {
  if (expandedMatches.has(index)) {
    expandedMatches.delete(index);
  } else {
    expandedMatches.add(index);
  }
  const match = document.getElementById(`match-${index}`);
  if (match) match.classList.toggle("expanded", expandedMatches.has(index));
}

// Close a match out (lock it Final) or reopen it for edits. The per-nine
// point results already stand from the holes entered, so closing simply
// stops further scoring of dead holes.
function toggleCloseMatch(matchIndex) {
  const match = data.matches[matchIndex];
  if (!match) return;
  match.closed = !match.closed;
  match.status = ClassicTeams.score(match).status;
  expandedMatches.add(matchIndex); // keep it open so the change is visible
  markUnsaved();
  render();
}

/*************************
 * UNSAVED CHANGES
 *************************/
let revision = 0;
function markUnsaved() {
  revision++;
  hasUnsavedChanges = true;
  // Persist in-progress edits to this device so a reload or dead-zone doesn't
  // lose them; the flag tells loadData not to overwrite them from the server.
  try { if (typeof data !== "undefined" && data) saveCachedData(data); } catch (e) {}
  try { localStorage.setItem(unsavedKey(), "1"); } catch (e) {}
  document.getElementById("save-reminder").style.display = "block";
  const btn = document.getElementById("save-btn");
  if (btn) {
    btn.classList.add("unsaved");
    btn.style.background = "#c22e2e";
    btn.style.color = "#fff";
  }
  const fss = document.getElementById("fs-savestatus");
  if (fss) fss.textContent = "Unsaved";
}

function markSaved() {
  hasUnsavedChanges = false;
  try { localStorage.removeItem(unsavedKey()); } catch (e) {}
  document.getElementById("save-reminder").style.display = "none";
  const btn = document.getElementById("save-btn");
  if (btn) {
    btn.classList.remove("unsaved");
    btn.style.background = "";
    btn.style.color = "";
  }
  const fss = document.getElementById("fs-savestatus");
  if (fss) fss.textContent = "Saved ✓";
}

function showToast(message, type = "success") {
  let toast = document.getElementById("admin-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "admin-toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.className = `admin-toast admin-toast--${type} admin-toast--visible`;
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.classList.remove("admin-toast--visible");
  }, 3000);
}

window.addEventListener('beforeunload', (e) => {
  if (hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// When the connection returns, push any scores entered while offline.
window.addEventListener('online', () => {
  if (hasUnsavedChanges) {
    showToast("Back online — uploading scores…");
    saveData();
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    if (hasUnsavedChanges) saveData();
  }
});

/*************************
 * SAVE DATA
 *************************/
// Serialize saves. A response only acknowledges the edits in its own snapshot.
let pendingSave;
async function upload(force = false) {
  if (pendingSave) {
    await pendingSave;
    if (!hasUnsavedChanges) return;
    return upload(force);
  }
  const version = revision;
  const group = isFoursomeUser() ? userFoursome : null;
  const snapshot = structuredClone(data);
  const button = document.getElementById("save-btn");
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Saving…";
  pendingSave = (async () => {
    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: ADMIN_PASSWORD_HASH,
        adminPassword: localStorage.getItem("adminPass") || "",
        foursomeToken: localStorage.getItem("foursomeToken") || "",
        expectedLastUpdated: force ? null : loadedLastUpdated,
        foursome: group,
        data: snapshot
      })
    });
    const result = await res.json();
    if (!res.ok || !result.success) throw new Error(result.error || `Save failed (HTTP ${res.status})`);
    loadedLastUpdated = result.lastUpdated;
    data.meta.lastUpdated = result.lastUpdated;
    data.meta.scoreLog = result.scoreLog || data.meta.scoreLog;
    snapshot.meta = { ...snapshot.meta, lastUpdated: result.lastUpdated, scoreLog: result.scoreLog };
    if (group === null) saveLeaderboardCache(snapshot);
    saveCachedData(data);
    if (revision === version) markSaved();
  })();
  try {
    await pendingSave;
  } finally {
    pendingSave = null;
    button.textContent = label;
    button.disabled = false;
  }
}

async function saveData(force = false) {
  try {
    await upload(force);
    if (!hasUnsavedChanges) showToast("Saved");
  } catch (error) {
    if (/conflict/i.test(error.message)) {
      if (confirm("The live data changed. Discard your edits and reload the latest scores?")) discardAndReload();
    } else {
      showToast(navigator.onLine ? error.message : "Offline — retrying when connected.", "error");
    }
  }
}

/*************************
 * ARCHIVE ROUND -> HISTORY
 * Snapshots the finished round (hole-by-hole) into history-data.json so the
 * History page keeps a permanent scorecard even after data.json is reused.
 *************************/
function buildHistoryMatches() {
  return data.matches.map(m => {
    const [p1, p2] = m.playerIds;
    const pl1 = p1 ? data.players[p1] : null;
    const pl2 = p2 ? data.players[p2] : null;
    const pair1 = ClassicTeams.pairName(m, 0, data.players);
    const pair2 = ClassicTeams.pairName(m, 1, data.players);
    // Team side each player counts for: "green" | "red".
    const side1 = pl1 ? pl1.team : null;
    const side2 = pl2 ? pl2.team : null;
    const f = m.points.front9;
    const b = m.points.back9;
    const t = m.points.total == null ? null : m.points.total;
    const p1pts = (f === null ? 0 : f) + (b === null ? 0 : b) + (t === null ? 0 : t);
    const p2pts = (f === null ? 0 : 1 - f) + (b === null ? 0 : 1 - b) + (t === null ? 0 : 1 - t);
    return {
      id: m.id,
      player1: pair1 || "TBD",
      player2: pair2 || "TBD",
      format: { front9: "scramble", back9: "altshot" },
      side1,
      side2,
      holes: Object.assign({}, m.points.holes),
      gross: m.points.gross ? Object.assign({}, m.points.gross) : undefined,
      front9: f,
      back9: b,
      total: t,
      result: { p1: p1pts, p2: p2pts }
    };
  });
}

function archiveToHistory() {
  if (data && ClassicTeams.phase(data) !== "Final") {
    showToast("Finish all matches before archiving.", "error");
    return;
  }
  if (!data) { showToast("No data loaded yet.", "error"); return; }

  const totals = ClassicTeams.totals(data);
  const T = ClassicTeams(data);
  const year = Number(data.meta?.tournamentDate?.slice(0, 4));
  if (!year) return showToast("Set the event date before archiving.", "error");
  const greenName = T.green.name;
  const redName = T.red.name;

  if (!confirm(
    `Archive the current round to History as ${year}?\n\n` +
    `Team ${greenName} ${totals.green} — Team ${redName} ${totals.red}\n\n` +
    `This saves a hole-by-hole record and marks the tournament complete. ` +
    `You can run it again to update the archive.`
  )) return;

  const mvpInput = (prompt("MVP for the history page? (optional — leave blank to skip)", "") || "").trim();

  const archiveBtn = document.getElementById("archive-btn");
  const orig = archiveBtn ? archiveBtn.textContent : "";
  if (archiveBtn) { archiveBtn.textContent = "Archiving..."; archiveBtn.disabled = true; }
  const restore = () => { if (archiveBtn) { archiveBtn.textContent = orig; archiveBtn.disabled = false; } };

  fetch(`./history-data.json?t=${Date.now()}`, { cache: "no-store" })
    .then(res => {
      if (!res.ok) throw new Error("Could not read the archive. Try again.");
      return res.json();
    })
    .then(hist => {
      if (!Array.isArray(hist?.tournaments)) throw new Error("Invalid archive. Nothing saved.");
      const existing = hist.tournaments.find(t => t.year === year);

      const record = {
        year,
        name: data.meta.eventName || `The Classic ${year}`,
        winners: Object.values(data.players)
          .filter(p => totals.green !== totals.red && p.team === (totals.green > totals.red ? "green" : "red"))
          .map(p => p.name),
        date: formatTournamentDate(data.meta?.tournamentDate),
        venue: data.meta?.venue || "",
        status: "complete",
        teams: {
          green: { name: greenName, score: totals.green },
          red: { name: redName, score: totals.red }
        },
        matches: buildHistoryMatches(),
        mvp: mvpInput || existing?.mvp || null,
        notes: existing?.notes || ""
      };

      if (existing) Object.assign(existing, record);
      else hist.tournaments.push(record);

      return fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: ADMIN_PASSWORD_HASH,
          adminPassword: localStorage.getItem("adminPass") || "",
          file: "history-data.json",
          data: hist
        })
      }).then(r => r.json());
    })
    .then(resp => {
      if (resp && resp.success) showToast("Round archived to History ✓");
      else throw new Error(resp && resp.error ? resp.error : "Archive failed");
      restore();
    })
    .catch(err => {
      console.error(err);
      showToast("Archive failed — " + (err.message || "try again."), "error");
      restore();
    });
}

/*************************
 * EVENT SETUP + NEW SEASON
 *************************/
function genToken() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode.apply(null, bytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Populate the Event Setup fields from the current meta (once, so it doesn't
// clobber the admin while they're typing).
function renderEventSetup() {
  if (renderEventSetup._done) return;
  const m = (data && data.meta) || {};
  const set = (id, v) => { document.getElementById(id).value = v; };
  set("es-name", m.eventName || "");
  set("es-date", m.tournamentDate || "");
  set("es-venue", m.venue && m.venue !== "Pending" ? m.venue : "");
  set("es-teetime", m.teeTime || "");
  set("es-tz", m.timezoneOffset || "-05:00");
  set("es-tees", Array.isArray(m.teeTimes) ? m.teeTimes.join(", ") : "");
  const sizeEl = document.getElementById("es-size");
  if (sizeEl) sizeEl.value = String(ClassicTeams.teamSize(data));
  renderEventSetup._done = true;
}

function readEventInputs() {
  const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ""; };
  const tees = val("es-tees").split(",").map(s => s.trim()).filter(Boolean);
  return {
    eventName: val("es-name") || "The Classic",
    tournamentDate: val("es-date") || null,
    venue: val("es-venue") || "Pending",
    teeTime: val("es-teetime") || "08:00",
    timezoneOffset: val("es-tz") || "-05:00",
    teeTimes: tees
  };
}

// Set the field size (players per team, captain included) and resize the match
// list to match: size / 2 pairs per team = size / 2 matches. Growing adds blank
// matches; shrinking only removes trailing matches that are still empty, and is
// refused if a team already has more drafted players than the new size allows.
// Returns an error string, or "" on success.
function applyTeamSize(size) {
  size = Number(size);
  if (!(size >= 4 && size % 2 === 0)) return "Players per team must be an even number.";
  const wantMatches = size / 2;
  const picks = size - 1;
  const over = ["green", "red"].filter(t =>
    Object.values(data.players).filter(p => p.team === t && !p.captain).length > picks);
  if (over.length) return `A team already has more than ${picks} drafted players. Undraft some before shrinking to ${size} per team.`;
  const isEmpty = m => !(m.playerIds && (m.playerIds[0] || m.playerIds[1]))
    && !(m.partnerIds && (m.partnerIds[0] || m.partnerIds[1]))
    && ClassicTeams.score(m).status === "not_started" && ClassicTeams.POINT_KEYS.every(key => m.points[key] == null);
  while (data.matches.length > wantMatches) {
    if (!isEmpty(data.matches[data.matches.length - 1])) return "The extra matches already have pairings or scores. Clear them first.";
    data.matches.pop();
  }
  while (data.matches.length < wantMatches) {
    const nextId = data.matches.reduce((mx, m) => Math.max(mx, Number(m.id) || 0), 0) + 1;
    const match = { id: nextId, playerIds: [null, null], partnerIds: [null, null] };
    resetScore(match);
    data.matches.push(match);
  }
  const fmt = Object.assign({}, data.meta && data.meta.format, { playersPerTeam: size });
  delete fmt.teamSize; // older key that meant pair size; unused
  data.meta = Object.assign({}, data.meta, { format: fmt });
  return "";
}

function saveEventInfo() {
  if (!data) return;
  const statusEl = document.getElementById("es-status");
  const info = readEventInputs();
  const sizeEl = document.getElementById("es-size");
  if (sizeEl && Number(sizeEl.value) !== ClassicTeams.teamSize(data)) {
    const err = applyTeamSize(sizeEl.value);
    if (err) { showToast(err, "error"); return; }
  }
  data.meta = Object.assign({}, data.meta, info);
  if (statusEl) statusEl.textContent = "Saving…";
  markUnsaved();
  upload()
    .then(() => { if (statusEl) statusEl.textContent = "Event info saved ✓"; showToast("Event info saved!"); })
    .catch(err => { if (statusEl) statusEl.textContent = ""; showToast("Save failed: " + err.message, "error"); });
}

function startNewSeason() {
  if (!data) return;
  const hasScores = data.matches.some(m => m.points && (m.points.front9 != null || m.points.back9 != null || m.points.total != null));
  const warn = "START A NEW SEASON?\n\n" +
    (hasScores ? "⚠ There are scores in the current event. Click \"Archive Round → History\" FIRST if you haven't.\n\n" : "") +
    "This will:\n" +
    "• Clear all teams, matchups, and scores\n" +
    "• Generate NEW scan-to-score tokens (old QR cards stop working)\n" +
    "• Keep the Event Setup info above\n\n" +
    "This cannot be undone. Continue?";
  if (!confirm(warn)) return;

  // Reset before resizing so a full field can start a smaller season.
  resetRound();
  const sizeEl = document.getElementById("es-size");
  if (sizeEl && Number(sizeEl.value) !== ClassicTeams.teamSize(data)) {
    const sizeErr = applyTeamSize(sizeEl.value);
    if (sizeErr) { showToast(sizeErr, "error"); return; }
  }
  data.meta = Object.assign({}, data.meta, readEventInputs());
  // Rotate scan-to-score tokens (one per playing group; one 2v2 match each).
  data.meta.foursomeTokens = {};
  data.matches.forEach((m, i) => { data.meta.foursomeTokens[genToken()] = i + 1; });
  const statusEl = document.getElementById("es-status");
  if (statusEl) statusEl.textContent = "Starting new season…";
  markUnsaved();
  upload()
    .then(() => {
      switchTab("draft");
      showToast("New season started ✓");
      const toks = Object.entries(data.meta.foursomeTokens)
        .sort((a, b) => a[1] - b[1])
        .map(([t, n]) => `Foursome ${n}:  ${location.origin}/admin.html?s=${t}`)
        .join("\n");
      if (statusEl) statusEl.textContent = "New season ready — new QR links generated.";
      alert("NEW scan-to-score links (regenerate the foursome cards with these):\n\n" + toks +
        "\n\nOld cards no longer work.");
    })
    .catch(err => { if (statusEl) statusEl.textContent = ""; showToast("Failed: " + err.message, "error"); });
}
