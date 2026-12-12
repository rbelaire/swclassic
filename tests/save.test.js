const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/save.js");
const { createHash } = require("node:crypto");
const { recordHole } = require("../teams.js");

test("racing groups retry on a moved SHA and a stale admin cannot overwrite them", async t => {
  process.env.GITHUB_TOKEN = "fixture";
  process.env.ADMIN_PASSWORD_HASH = createHash("sha256").update("fixture").digest("hex");
  let doc = {
    meta: { lastUpdated: "2026-01-01T00:00:00Z", foursomeTokens: { first: 1, second: 2 } },
    players: { a: { team: "green" }, b: { team: "red" } },
    matches: [1, 2].map(id => ({ id, playerIds: ["a", "b"], points: {} }))
  };
  let sha = 1;
  const trace = [];
  t.mock.method(global, "fetch", async (_, options) => {
    if (options.method !== "PUT") {
      trace.push("read " + sha);
      return Response.json({ sha, content: Buffer.from(JSON.stringify(doc)).toString("base64") });
    }
    const body = JSON.parse(options.body);
    if (body.sha !== sha) {
      trace.push("retry " + body.sha);
      return new Response("", { status: 409 });
    }
    trace.push("commit " + ++sha);
    doc = JSON.parse(Buffer.from(body.content, "base64"));
    return Response.json({});
  });
  async function save(body) {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
    await handler({ method: "POST", body }, res);
    return res.code;
  }
  const stale = structuredClone(doc);
  const statuses = await Promise.all(["first", "second"].map((foursomeToken, foursome) => {
    const data = structuredClone(doc);
    recordHole(data.matches[foursome], 1, foursome);
    return save({ data, foursomeToken, foursome });
  }));
  assert.deepEqual(statuses, [200, 200]);
  assert.deepEqual(doc.matches.map(m => m.points.holes[1]), [0, 1]);
  assert.deepEqual(doc.meta.scoreLog.map(s => [s.g, s.r]), [[0, 2], [2, 2]]);
  assert.equal(await save({ data: stale, adminPassword: "fixture", expectedLastUpdated: stale.meta.lastUpdated }), 409);
  assert.deepEqual(trace, ["read 1", "read 1", "commit 2", "retry 1", "read 2", "commit 3", "read 3"]);
  t.diagnostic(trace.join(" → ") + " → admin conflict");
});
