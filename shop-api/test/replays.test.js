// OPENLINKD phase 4: the public recent replays list (replays.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { openDb } from "../src/db.js";
import { createReplays, replayRow } from "../src/replays.js";

const rec = (id, over = {}, cfg = {}) => ({
  gitCommit: "a".repeat(40),
  info: {
    gameID: id,
    start: 1_700_000_000_000,
    duration: 600,
    winner: ["player", "c1"],
    config: { gameType: "Public", gameMode: "Free For All", gameMap: "Europe", ...cfg },
    players: [
      { clientID: "c1", username: "Alpha" },
      { clientID: "c2", username: "Bravo" },
    ],
    ...over,
  },
});
const store = (db, r, t = 1) =>
  db.prepare("INSERT INTO game_records(id,kind,user_id,size,data,created_at) VALUES (?,?,?,?,?,?)")
    .run(r.info.gameID, "multiplayer", null, 1, zlib.gzipSync(JSON.stringify(r)), t);

test("a plain public game is listed with its winner", () => {
  const row = replayRow(rec("AAAAAAAA"));
  assert.equal(row.winner, "Alpha");
  assert.equal(row.players, 2);
  assert.equal(row.map, "Europe");
  assert.equal(row.git_commit, "a".repeat(40));
  assert.equal(replayRow({ ...rec("AAAAAAAD"), gitCommit: "DEV<x>" }).git_commit, null);
  assert.equal(replayRow(rec("AAAAAAAB", { winner: ["team", "Red", "c1"] })).winner, "Team Red");
  assert.equal(replayRow(rec("AAAAAAAC", { winner: undefined })).winner, null);
});

test("private, hidden-name, restricted and short games are not listed", () => {
  assert.equal(replayRow(rec("BBBBBBBB", {}, { gameType: "Private" })), null);
  assert.equal(replayRow(rec("BBBBBBBC", {}, { anonymizeNames: true })), null);
  assert.equal(replayRow(rec("BBBBBBBD", {}, { trusted: true })), null);
  assert.equal(replayRow(rec("BBBBBBBE", {}, { clanOnly: true })), null);
  assert.equal(replayRow(rec("BBBBBBBF", {}, { allowedPublicIds: ["x"] })), null);
  assert.equal(replayRow(rec("BBBBBBBG", { duration: 30 })), null);
  assert.equal(replayRow(rec("bad id")), null);
});

test("index, list newest first, prune with records, backfill once", () => {
  const db = openDb(":memory:");
  const r = createReplays(db, { now: () => 5 });
  const a = rec("CCCCCCCA", { start: 1000 });
  const b = rec("CCCCCCCB", { start: 2000 });
  store(db, a); store(db, b);
  assert.equal(r.index(a), true);
  assert.equal(r.index(a), false);
  assert.equal(r.index(b), true);
  assert.deepEqual(r.list().replays.map((x) => x.gameID), ["CCCCCCCB", "CCCCCCCA"]);
  db.prepare("DELETE FROM game_records WHERE id=?").run("CCCCCCCA");
  assert.deepEqual(r.list().replays.map((x) => x.gameID), ["CCCCCCCB"]);
  assert.equal(r.prune(), 1);
  assert.equal(r.backfill(), 0); // already has rows

  const db2 = openDb(":memory:");
  store(db2, rec("DDDDDDDA")); store(db2, rec("DDDDDDDB", {}, { gameType: "Private" }));
  const r2 = createReplays(db2);
  assert.equal(r2.backfill(), 1);
  assert.equal(r2.list().replays[0].gameID, "DDDDDDDA");
  assert.equal(r2.list().replays[0].gitCommit, "a".repeat(40));
  // Rows indexed before the build was kept get it from their record.
  db2.prepare("UPDATE replay_index SET git_commit=NULL").run();
  createReplays(db2).backfill();
  assert.equal(r2.list().replays[0].gitCommit, "a".repeat(40));
});

test("team war scenario games are not listed (no snapshot to replay)", () => {
  assert.equal(replayRow(rec("AAAAAAAB", {}, { olScenario: { id: "olteam1914" } })), null);
});
