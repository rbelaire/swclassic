// The public pages share one last-known snapshot. Pending edits stay in admin.
const LEADERBOARD_CACHE_KEY = "classicLeaderboardData_v4";

function formatTournamentDate(iso, weekday) {
  if (!iso) return "";
  const date = new Date(iso + "T00:00:00Z");
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-US", {
    weekday, month: "long", day: "numeric", year: "numeric", timeZone: "UTC"
  });
}

function isNewerData(next, current) {
  return !current?.meta?.lastUpdated ||
    Date.parse(next.meta?.lastUpdated) >= Date.parse(current.meta.lastUpdated);
}

function saveLeaderboardCache(data) {
  try { localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(data)); }
  catch (error) { console.warn("Unable to cache tournament", error); }
}

async function fetchLiveData() {
  async function read(path) {
    const response = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
  try { return await read("/api/data"); }
  catch { return read("./data.json"); }
}

function watchTournament(render, interval = 15000) {
  let current, busy = false, paused = false;
  const indicator = document.getElementById("refresh-indicator");
  const toggle = document.getElementById("toggle-refresh-btn");
  const manual = document.getElementById("manual-refresh-btn");

  function display(data) {
    if (!data || !isNewerData(data, current)) return;
    if (current && JSON.stringify(data) === JSON.stringify(current)) return;
    render(data);
    current = data;
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    if (manual) manual.disabled = true;
    try {
      const data = await fetchLiveData();
      if (isNewerData(data, current)) {
        display(data);
        saveLeaderboardCache(data);
      }
      indicator.textContent = paused ? "Updates paused" : "";
    } catch (error) {
      console.warn("Unable to refresh", error);
      indicator.textContent = current ? "Showing saved data · reconnecting…" : "Unable to load · retrying…";
    } finally {
      busy = false;
      if (manual) manual.disabled = false;
    }
  }

  function restore(value) {
    try { display(JSON.parse(value)); }
    catch (error) { console.warn("Unable to restore tournament", error); }
  }
  try { restore(localStorage.getItem(LEADERBOARD_CACHE_KEY)); } catch {}
  window.addEventListener("storage", event => {
    if (!paused && event.key === LEADERBOARD_CACHE_KEY) restore(event.newValue);
  });
  if (manual) manual.onclick = refresh;
  if (toggle) toggle.onclick = () => {
    paused = !paused;
    toggle.textContent = paused ? "Resume Updates" : "Pause Updates";
    if (paused) indicator.textContent = "Updates paused";
    else refresh();
  };
  refresh();
  setInterval(() => { if (!paused) refresh(); }, interval);
}
