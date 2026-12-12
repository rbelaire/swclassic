function render(data) {
  const sub = document.getElementById("event-subtitle");
  if (sub && data.meta && data.meta.eventName) sub.textContent = data.meta.eventName;
  const phase = ClassicTeams.phase(data);
  document.getElementById("score-phase").textContent = phase === "Draft" ? "Waiting for pairings" : phase;
  renderTotals(data);
  renderTimeline(data);
  renderMatches(data, phase);
  renderLastUpdated(data);
}

/* ======================
   TOTALS
   ====================== */

function renderTotals(data) {
  const totals = ClassicTeams.totals(data);
  const T = ClassicTeams(data);

  const gName = document.getElementById("team-green-name");
  const rName = document.getElementById("team-red-name");
  if (gName) gName.textContent = T.green.short;            // RED
  if (rName) rName.textContent = T.red.short;              // BLUE
  const gCapt = document.getElementById("team-green-capt");
  const rCapt = document.getElementById("team-red-capt");
  if (gCapt) gCapt.textContent = T.green.captain || "";    // Gavin
  if (rCapt) rCapt.textContent = T.red.captain || "";      // Bel

  document.getElementById("team-green-score").textContent =
    (totals.green || 0).toFixed(1);
  document.getElementById("team-red-score").textContent =
    (totals.red || 0).toFixed(1);

  const greenEl = document.getElementById("team-green");
  const redEl = document.getElementById("team-red");

  greenEl.classList.remove("winning");
  redEl.classList.remove("winning");

  if (totals.green > totals.red) greenEl.classList.add("winning");
  if (totals.red > totals.green) redEl.classList.add("winning");
}

function renderMatches(data, phase) {
  const grid = document.getElementById("matches-grid");
  grid.innerHTML = "";

  if (phase === "Draft") {
    grid.innerHTML = '<a class="nav-link" href="draft.html">View draft board →</a>';
    return;
  }
  data.matches.forEach((match, index) => {
    const wrapper = document.createElement("section");
    wrapper.className = "foursome";
    wrapper.setAttribute("aria-label", `Foursome ${index + 1}`);

    const header = document.createElement("header");
    header.className = "foursome-header";
    const title = document.createElement("h3");
    title.className = "foursome-title";
    const NUMS = ["One", "Two", "Three", "Four", "Five", "Six"];
    title.textContent = `Foursome ${NUMS[index] || (index + 1)}`;

    header.append(title);

    wrapper.appendChild(header);

    wrapper.appendChild(buildMatch(match, data));
    grid.appendChild(wrapper);
  });
}

// One nine as a compact chevron line for the live board, with a black F9/B9 tab
// on the left. While the nine is in progress it shows the live margin and a
// "Thru n" count; once decided it shows the closeout ("4&3") or "N UP"; an even
// nine reads "AS", and an untouched nine "–".
function nineLine(label, holesObj, start, end, p1name, p2name) {
  const st = ClassicTeams.standing(holesObj, start, end);
  let state = "pending", centerHTML = `<div class="np-word">–</div>`;
  if (st.played > 0) {
    const clinchedEarly = st.clinched && st.remaining > 0;
    if (st.decided && st.lead === 0) {
      state = "tied"; centerHTML = `<div class="np-word">AS</div>`;
    } else if (st.lead === 0) {
      state = "pending";
      centerHTML = `<div class="np-result"><span class="np-word">AS</span></div><div class="np-thru">Thru ${st.played}</div>`;
    } else {
      state = st.lead > 0 ? "win-left" : "win-right";
      const big = Math.abs(st.lead);
      const suffix = (st.decided && clinchedEarly) ? "&" + st.remaining : "UP";
      const thru = st.decided ? "" : `<div class="np-thru">Thru ${st.played}</div>`;
      centerHTML = `<div class="np-result"><span class="np-num">${big}</span><span class="np-suffix">${suffix}</span></div>${thru}`;
    }
  }
  return `
    <div class="np-line ${state}">
      <div class="np-tab">${label}</div>
      <div class="np-row">
        <div class="np-bg np-bg--left"></div>
        <div class="np-bg np-bg--right"></div>
        <div class="np-side np-side--left"><span class="np-name">${escapeHTML(p1name)}</span></div>
        <div class="np-center">${centerHTML}</div>
        <div class="np-side np-side--right"><span class="np-name">${escapeHTML(p2name)}</span></div>
      </div>
    </div>`;
}

// A match is two stacked nine-lines (front, then back). The back nine stays
// hidden until the front nine is complete; both lines are kept together under
// their foursome.
function buildMatch(match, data) {
  const T = ClassicTeams(data);
  const [p1, p2] = match.playerIds;
  const p1team = p1 ? T.sideOf(data.players[p1]) : null;
  const p2team = p2 ? T.sideOf(data.players[p2]) : null;
  const p1name = ClassicTeams.pairName(match, 0, data.players, " / ") || "TBD";
  const p2name = ClassicTeams.pairName(match, 1, data.players, " / ") || "TBD";
  const cL = T.color(p1team || "green");   // left = Team Red
  const cR = T.color(p2team || "red");     // right = Team Blue
  const holesObj = (match.points && match.points.holes) || {};
  const front = ClassicTeams.standing(holesObj, 1, 9);
  const back = ClassicTeams.standing(holesObj, 10, 18);

  const pair = document.createElement("article");
  pair.className = "match-pair";
  pair.style.setProperty("--cL", cL);
  pair.style.setProperty("--cR", cR);
  if (p1 && p2) {
    pair.onclick = () => showMatchupModal(match, data);
    pair.tabIndex = 0;
    pair.setAttribute("role", "button");
    pair.setAttribute("aria-label", `Scorecard for ${p1name} vs ${p2name}`);
    pair.onkeydown = event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pair.click();
      }
    };
  }

  let html = nineLine('F9<span class="np-fmt">SCR</span>', holesObj, 1, 9, p1name, p2name);
  if (front.decided || back.played > 0) {
    html += nineLine('B9<span class="np-fmt">ALT</span>', holesObj, 10, 18, p1name, p2name);
    html += nineLine('TOT<span class="np-fmt">18</span>', holesObj, 1, 18, p1name, p2name);
  }
  pair.innerHTML = html;
  return pair;
}

/* ======================
   SCORE TIMELINE
   - Live snapshot line: team totals over the day (from meta.scoreLog)
   - Hole-by-hole momentum: cumulative holes-won differential 1..18
   ====================== */
function renderTimeline(data) {
  const wrap = document.getElementById("score-timeline");
  if (!wrap) return;
  const T = ClassicTeams(data);
  const log = (data.meta && Array.isArray(data.meta.scoreLog)) ? data.meta.scoreLog : [];
  const momentum = computeMomentum(data);
  const anyHoles = momentum.some(m => m.played);

  if (!anyHoles) { wrap.style.display = "none"; wrap.innerHTML = ""; return; }
  wrap.style.display = "";

  let html = `<div class="section-header"><h2>How It's Unfolding</h2></div>`;
  html += `<div class="timeline-grid">`;
  html += `<div class="tl-card">
      <div class="tl-title">Team Score Over Time</div>
      <div class="tl-sub"><b class="g">${escapeHTML(T.green.name)}</b> vs <b class="r">${escapeHTML(T.red.name)}</b> &middot; running points</div>
      ${log.length ? snapshotChartSVG(log, T) : '<div class="tl-empty">No saved scores yet.</div>'}
    </div>`;
  html += `<div class="tl-card">
      <div class="tl-title">Hole-by-Hole Momentum</div>
      <div class="tl-sub"><b class="g">${escapeHTML(T.green.name)}</b> up top, <b class="r">${escapeHTML(T.red.name)}</b> below &middot; holes won</div>
      ${anyHoles ? momentumChartSVG(momentum, T) : '<div class="tl-empty">No holes scored yet.</div>'}
    </div>`;
  html += `</div>`;
  wrap.innerHTML = html;
}

function computeMomentum(data) {
  const out = [];
  let cum = 0;
  for (let h = 1; h <= 18; h++) {
    let played = false;
    data.matches.forEach(match => {
      const [p1, p2] = match.playerIds;
      if (!p1 || !p2) return;
      const holes = (match.points && match.points.holes) || {};
      const v = holes[h];
      if (v === 1 || v === 0 || v === 0.5) played = true;
      const t1 = data.players[p1] ? data.players[p1].team : null;
      if (t1 !== 'green' && t1 !== 'red') return;
      const greenIsP1 = t1 === 'green';
      if (v === 1) cum += greenIsP1 ? 1 : -1;
      else if (v === 0) cum += greenIsP1 ? -1 : 1;
    });
    out.push({ hole: h, diff: cum, played });
  }
  return out;
}

function snapshotChartSVG(log, T) {
  const W = 320, H = 150, L = 22, Tp = 12, R = 10, B = 22;
  const iw = W - L - R, ih = H - Tp - B;
  const pts = [{ g: 0, r: 0, t: null }].concat(log.map(e => ({ g: +e.g || 0, r: +e.r || 0, t: e.t })));
  const n = pts.length;
  const maxY = Math.max(1, ...pts.map(p => Math.max(p.g, p.r)));
  const x = i => L + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = v => Tp + ih - (v / maxY) * ih;
  const line = key => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const step = Math.ceil(maxY / 4) || 1;
  let grid = '';
  for (let v = 0; v <= maxY; v += step) {
    grid += `<line class="tl-grid-line" x1="${L}" y1="${y(v).toFixed(1)}" x2="${W - R}" y2="${y(v).toFixed(1)}"/>`
      + `<text class="tl-axis" x="${L - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v}</text>`;
  }
  const fmtT = iso => { if (!iso) return 'Start'; const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const gc = T.green.color, rc = T.red.color;
  const dot = (i, key, c) => `<circle cx="${x(i).toFixed(1)}" cy="${y(pts[i][key]).toFixed(1)}" r="3.2" fill="${c}"/>`;
  return `<svg class="tl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Team score over time">
    ${grid}
    <path d="${line('g')}" fill="none" stroke="${gc}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="${line('r')}" fill="none" stroke="${rc}" stroke-width="2.5" stroke-linejoin="round"/>
    ${dot(n - 1, 'g', gc)}${dot(n - 1, 'r', rc)}
    <text class="tl-axis" x="${L}" y="${H - 6}" text-anchor="start">${escapeHTML(fmtT(pts[1] && pts[1].t))}</text>
    <text class="tl-axis" x="${W - R}" y="${H - 6}" text-anchor="end">${escapeHTML(fmtT(pts[n - 1] && pts[n - 1].t))}</text>
  </svg>`;
}

function momentumChartSVG(momentum, T) {
  const W = 320, H = 150, L = 20, Tp = 14, R = 10, B = 20;
  const iw = W - L - R, ih = H - Tp - B;
  let last = -1; momentum.forEach((m, i) => { if (m.played) last = i; });
  const series = [{ x: 0, v: 0 }];
  for (let i = 0; i <= last; i++) series.push({ x: i + 1, v: momentum[i].diff });
  const maxAbs = Math.max(1, ...series.map(s => Math.abs(s.v)));
  const x = h => L + (h / 18) * iw;
  const zeroY = Tp + ih / 2;
  const y = v => zeroY - (v / maxAbs) * (ih / 2);
  const gc = T.green.color, rc = T.red.color;
  const areaPath = sign => {
    let d = `M${x(series[0].x).toFixed(1)},${zeroY.toFixed(1)}`;
    series.forEach(s => {
      const vv = sign > 0 ? Math.max(s.v, 0) : Math.min(s.v, 0);
      d += ` L${x(s.x).toFixed(1)},${y(vv).toFixed(1)}`;
    });
    d += ` L${x(series[series.length - 1].x).toFixed(1)},${zeroY.toFixed(1)} Z`;
    return d;
  };
  const linePath = series.map((s, i) => `${i === 0 ? 'M' : 'L'}${x(s.x).toFixed(1)},${y(s.v).toFixed(1)}`).join(' ');
  let xl = '';
  [1, 9, 18].forEach(h => { xl += `<text class="tl-axis" x="${x(h).toFixed(1)}" y="${H - 5}" text-anchor="middle">${h}</text>`; });
  const finalDiff = series[series.length - 1].v;
  const leadName = finalDiff > 0 ? T.green.name : finalDiff < 0 ? T.red.name : '';
  const leadTxt = finalDiff === 0 ? 'All square' : `${Math.abs(finalDiff)} up &middot; ${escapeHTML(leadName)}`;
  const endC = finalDiff >= 0 ? gc : rc;
  return `<svg class="tl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Hole-by-hole momentum">
    <path d="${areaPath(1)}" fill="${gc}" fill-opacity="0.15"/>
    <path d="${areaPath(-1)}" fill="${rc}" fill-opacity="0.15"/>
    <line class="tl-grid-line" x1="${L}" y1="${zeroY.toFixed(1)}" x2="${W - R}" y2="${zeroY.toFixed(1)}"/>
    <path d="${linePath}" fill="none" stroke="${endC}" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="${x(series[series.length - 1].x).toFixed(1)}" cy="${y(finalDiff).toFixed(1)}" r="3.4" fill="${endC}"/>
    ${xl}
    <text class="tl-axis" x="${W - R}" y="${Tp - 2}" text-anchor="end" style="font-weight:800; fill:${endC};">${leadTxt}</text>
  </svg>`;
}


/* ======================
   META
   ====================== */

function renderLastUpdated(data) {
  const d = new Date(data.meta.lastUpdated);
  document.getElementById("last-updated").textContent =
    `Last updated: ${d.toLocaleString()}`;
}

watchTournament(render);
