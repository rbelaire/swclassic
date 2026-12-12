const assert = require("node:assert/strict");
const test = require("node:test");
global.window = {};
require("../teams.js");
const { draftStatus } = window.ClassicTeams;

function field(size, green, red, pool = 0) {
  const team = (team, length) => Array.from({ length }, (_, i) => ({ team, captain: !!team && i === 0 }));
  return {
    meta: { format: { playersPerTeam: size } },
    players: [...team("green", green), ...team("red", red), ...team(null, pool)]
  };
}

test("only two full teams with captains complete the draft", () => {
  assert.equal(draftStatus(field(6, 6, 6, 1)).state, "complete");
  assert.equal(draftStatus(field(8, 8, 8)).state, "complete");
  assert.equal(draftStatus(field(6, 7, 5)).state, "waiting");
  const data = field(6, 6, 6);
  data.players[0].captain = false;
  assert.equal(draftStatus(data).state, "waiting");
});

test("distinguish missing signups from available picks", () => {
  assert.equal(draftStatus(field(8, 6, 6)).text, "Need 4 more players for 8v8");
  assert.equal(draftStatus(field(6, 5, 6, 2)).text, "Draft in progress — 9 of 10 picked");
  assert.equal(draftStatus(field(6, 1, 1, 10)).state, "waiting");
});
