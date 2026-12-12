// Snake-style ownership of the draft picks (green = team one, red = team two).
// The number of picks follows the field size: 2 * (players per team - 1).
function buildPickSlots(picks) {
  const order = [];
  for (let i = 0; i < picks; i++) {
    order.push(i === 0 ? "green" : (((i - 1) >> 1) % 2 === 0 ? "red" : "green"));
  }
  const slots = { green: [], red: [] };
  order.forEach((team, index) => slots[team].push({ pick: index + 1, team }));
  return slots;
}

function render(data) {
  document.title = (data.meta?.eventName || "The Classic") + " - Draft Board";
  const meta = data.meta || {};
  const sub = document.getElementById("event-subtitle");
  if (sub && meta.eventName) sub.textContent = meta.eventName;
  const dv = document.getElementById("event-datevenue");
  if (dv) {
    const datePart = meta.tournamentDate ? formatTournamentDate(meta.tournamentDate) : "";
    const venuePart = meta.venue || "Course Pending";
    dv.textContent = datePart ? `${datePart} | ${venuePart}` : venuePart;
  }

  const T = ClassicTeams(data);
  const gh = document.getElementById("team-green-header");
  const rh = document.getElementById("team-red-header");
  if (gh) gh.textContent = T.green.label;
  if (rh) rh.textContent = T.red.label;

  const players = Object.values(data.players);

  const teamGreen = players.filter(p => p.team === "green" && !p.captain).sort((a, b) => a.rank - b.rank);
  const teamRed = players.filter(p => p.team === "red" && !p.captain).sort((a, b) => a.rank - b.rank);
  const undrafted = players.filter(p => (!p.team || p.team === null) && !p.captain).sort((a, b) => a.rank - b.rank);

  const slots = buildPickSlots(ClassicTeams.pickCount(data));
  const { state, text } = ClassicTeams.draftStatus(data);
  const status = document.getElementById("draft-status");
  status.className = `draft-status draft-status--${state}`;
  status.textContent = state === "complete" && ClassicTeams.phase(data) !== "Draft"
    ? "Draft complete" : text;
  document.querySelector("#pool-section h2").textContent = state === "complete" ? "Alternates" : "Available Players";
  renderTeam(T, "green", teamGreen, slots.green);
  renderTeam(T, "red", teamRed, slots.red);
  renderPool(undrafted);
}

function renderTeam(T, team, players, slots) {
  const el = document.getElementById(`team-${team}-slots`);
  if (!el) return;

  const ownerName = team === "red" ? T.red.short : T.green.short;

  let html = `<div class="draft-slot draft-slot--filled"><div class="draft-slot__placeholder">Captain</div><div class="draft-slot__name">${escapeHTML(T[team].captain)}</div></div>`;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const p = players[i];
    const owner = ownerName;
    if (p) {
      html += `
        <div class="draft-slot draft-slot--filled" style="animation-delay: ${i * 0.08}s">
          <div class="draft-slot__placeholder">Pick ${slot.pick} — ${owner}</div>
          <div class="draft-slot__rank">#${p.rank}</div>
          <div class="draft-slot__name">${escapeHTML(p.name)}</div>
          <div class="draft-slot__pops">${p.pops} pops</div>
        </div>`;
    } else {
      html += `
        <div class="draft-slot draft-slot--empty">
          <div class="draft-slot__placeholder">Pick ${slot.pick} — ${owner}</div>
        </div>`;
    }
  }
  el.innerHTML = html;
}

function renderPool(undrafted) {
  const section = document.getElementById("pool-section");
  const grid = document.getElementById("pool-grid");
  if (!section || !grid) return;

  if (undrafted.length === 0) {
    section.style.display = "none";
    return;
  }
  section.style.display = "";

  grid.innerHTML = undrafted.map(p => `
    <div class="player-card" style="animation-delay: ${undrafted.indexOf(p) * 0.05}s">
      <div class="rank-badge">${p.rank}</div>
      <div class="player-name">${escapeHTML(p.name)}</div>
      <div class="player-stats">
        <div class="stat">
          <div class="stat-label">Pops</div>
          <div class="stat-value">${p.pops}</div>
        </div>
      </div>
    </div>
  `).join("");
}

function escapeHTML(text) {
  const span = document.createElement("span");
  span.textContent = text;
  return span.innerHTML;
}

watchTournament(render, 10000);
