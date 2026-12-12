const test = require("node:test");
const assert = require("node:assert/strict");
const { recordHole, score, totals, phase } = require("../teams.js");

function round(size) {
  const players = {};
  const matches = Array.from({ length: size / 2 }, (_, i) => {
    const playerIds = ["green", "red"].map(team => {
      players[team + i] = { team };
      return team + i;
    });
    return { playerIds, points: {} };
  });
  return { players, matches };
}

test("a hole on each nine is a projection, clearing both restores the start", () => {
  const data = round(6);
  const [m] = data.matches;
  recordHole(m, 1, 1);
  recordHole(m, 10, 0);
  assert.equal(m.status, "in_progress");
  assert.equal(phase(data), "Projected points");
  assert.deepEqual(totals(data), { green: 1.5, red: 1.5 });
  for (const n of [1, 10]) recordHole(m, n, null);
  assert.equal(m.status, "not_started");
  assert.deepEqual(totals(data), { green: 0, red: 0 });
});

test("opposite clinched nines still leave the overall point open", () => {
  const m = round(6).matches[0];
  for (let n = 1; n <= 5; n++) {
    recordHole(m, n, 1);
    recordHole(m, n + 9, 0);
  }
  assert.ok(score(m).front9.decided && score(m).back9.decided);
  assert.equal(score(m).decided, false);
  for (let n = 6; n <= 9; n++) {
    recordHole(m, n, 1);
    recordHole(m, n + 9, 0.5);
  }
  assert.equal(m.points.total, 1);
  assert.equal(m.status, "complete");
});

for (const size of [6, 8]) {
  test(`${size}v${size} — all 18 holes, all groups, red win, blue win and halves`, () => {
    const data = round(size);
    data.matches.forEach((m, i) => {
      for (let hole = 1; hole <= 18; hole++) recordHole(m, hole, [1, 0, 0.5, 0.5][i]);
    });
    assert.equal(phase(data), "Final");
    assert.deepEqual(totals(data), { green: size * 0.75, red: size * 0.75 });
  });
}

test("legacy two-point matches omit the overall point", () => {
  const data = round(6);
  data.matches[0].points = { front9: 1, back9: 0.5 };
  assert.deepEqual(totals(data), { green: 1.5, red: 0.5 });
});
