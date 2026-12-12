const pastClassics = [
  { year: 2026, venue: "Farm D'Allie Golf Club", team: "Brock", defeated: "Jared", score: "9–3", winners: ["Gavin","Bel","Lane","Alex","Jordan","Brock"] },
  { year: 2025, venue: "The Wetlands Golf Club", winners: ["Gavin","Brock","Jared","Dexter","Lane","Austin","Slowby","Jordan"] },
  { year: 2024, venue: "Farm D'Allie Golf Club", rainedOut: true, winners: [] },
  { year: 2023, venue: "The Wetlands Golf Club", winners: ["Hunter","Brock","Dexter","Jordan","Austin","Colby","Gavin"] },
  { year: 2022, venue: "Farm D'Allie Golf Club", winners: ["Bel","Hunter","Austin","Colby","Alex","Bruce","Nick"] },
  { year: 2021, venue: "Bayou Bend Country Club", winners: ["Jordan","Steve","Alex","Jared","Austin","Colby","Gavin"] },
  { year: 2020, venue: "Muni of Lafayette", winners: ["Gavin","Colby","Dexter","Brock","Bruce","Jared","Hunter"] },
  { year: 2019, venue: "Muni of Lafayette", winners: ["Gavin","Brock","Alex","Steve","Slowby"] }
];

// The original seasons predate automated archives. New seasons come from Event Setup.
async function classicHistory() {
  let tournaments;
  try {
    const response = await fetch("./history-data.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Archive unavailable");
    ({ tournaments } = await response.json());
    try { localStorage.setItem("classicHistory", JSON.stringify(tournaments)); } catch {}
  } catch {
    try { tournaments = JSON.parse(localStorage.getItem("classicHistory")); } catch {}
  }
  const recent = (tournaments || []).filter(t => t.year > 2026 && t.status === "complete" && t.teams)
    .map(t => {
      const { green, red } = t.teams;
      const [first, second] = green.score >= red.score ? [green, red] : [red, green];
      const tied = first.score === second.score;
      return { ...t, tied, team: first.name, defeated: second.name,
        score: `${first.score}–${second.score}`, winners: tied ? [] : t.winners || [] };
    });
  return [...recent, ...pastClassics].sort((a, b) => b.year - a.year);
}

function recordCard(record) {
  const recap = record.year === 2026;
  const card = document.createElement(recap ? "a" : "div");
  card.className = "record-card";
  function add(parent, name, text) {
    const el = document.createElement("div");
    el.className = "record-" + name;
    el.textContent = text || "";
    parent.append(el);
    return el;
  }
  const bar = add(card, "year-bar");
  add(bar, "year", record.year);
  add(bar, "venue", record.venue);
  if (record.rainedOut) {
    card.classList.add("record-card--rained");
    const rain = add(card, "rained");
    add(rain, "rained-text", "Rained Out");
    add(rain, "rained-sub", "No contest held");
    return card;
  }
  const body = add(card, "body");
  const label = record.tied ? `Tie — ${record.score}`
    : record.team ? `Winners — Team ${record.team} ${record.score}` : "Winners";
  add(body, "winners-label", label);
  add(body, "winners", record.winners.join(" · "));
  if (recap) {
    card.href = "classic-2026.html";
    card.classList.add("record-card--link");
    add(body, "cta", "View recap & hole-by-hole matches →");
  } else if (record.matches?.length) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "View match results";
    details.append(summary);
    for (const m of record.matches) {
      add(details, "result", `${m.player1}  ${m.result.p1}–${m.result.p2}  ${m.player2}`);
    }
    body.append(details);
  }
  return card;
}

const records = document.getElementById("history-container");
if (records) classicHistory().then(rows => records.replaceChildren(...rows.map(recordCard)));
