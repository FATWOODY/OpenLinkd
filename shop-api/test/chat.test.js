import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { cleanMessage, createChat, validRoom } from "../src/chat.js";

test("chat: cleaning, links and profanity", () => {
  assert.equal(cleanMessage("  hello   world "), "hello world");
  assert.equal(cleanMessage(""), null);
  assert.equal(cleanMessage("   "), null);
  assert.equal(cleanMessage("x".repeat(300)).length, 200);
  assert.equal(cleanMessage("join https://evil.example/x now"), "join [link removed] now");
  assert.equal(cleanMessage("see www.bad.site"), "see [link removed]");
  assert.equal(cleanMessage("go to freegold.com"), "go to [link removed]");
  assert.equal(cleanMessage("discord.gg/abc"), "[link removed]");
  assert.equal(cleanMessage("you are a b1tch"), "you are a *****");
  assert.equal(cleanMessage("FUCKKKK this"), "******* this");
  assert.equal(cleanMessage("classic assessment of Scunthorpe"), "classic assessment of Scunthorpe");
  assert.equal(cleanMessage("<script>alert(1)</script>"), "<script>alert(1)</script>"); // stored as text, rendered escaped
  assert.equal(cleanMessage("a\u202eb\u200bc"), "a b c");
});

test("chat: rooms, last 50, delete by admin only", () => {
  const db = openDb(":memory:");
  let t = 1_000_000;
  const chat = createChat(db, { now: () => t });
  assert.ok(validRoom("home")); assert.ok(validRoom("lobby:aYLFNPgiXJ")); assert.ok(validRoom("game:abc123"));
  assert.ok(!validRoom("lobby:")); assert.ok(!validRoom("other")); assert.ok(!validRoom("game:../x"));
  const u = { id: "u1", username: "Alpha", username_lc: "alpha", public_id: "p1", email_verified_at: 1 };
  const admin = { id: "a1", username: "admin", username_lc: "admin", public_id: "pa", email_verified_at: 1 };
  for (let i = 0; i < 60; i++) { t += 10; chat.post("home", u, `m${i}`); }
  chat.post("lobby:abcd1234", u, "lobby only");
  const l = chat.list("home", 0, null);
  assert.equal(l.messages.length, 50);
  assert.equal(l.messages[49].text, "m59");
  assert.deepEqual(l.me, { signedIn: false, canPost: false, isAdmin: false });
  assert.equal(chat.list("lobby:abcd1234").messages.length, 1);
  const after = chat.list("home", l.messages[48].id).messages;
  assert.deepEqual(after.map((m) => m.text), ["m59"]);
  const id = l.messages[49].id;
  assert.equal(chat.remove(id, u).status, 403);
  assert.equal(chat.remove(id, admin).status, 200);
  const l2 = chat.list("home", 0, admin);
  assert.ok(l2.deleted.includes(id));
  assert.ok(!l2.messages.some((m) => m.id === id));
  assert.equal(l2.me.isAdmin, true);
  // Lobby rooms are purged after 6 hours.
  t += 7 * 3600_000;
  assert.equal(chat.list("lobby:abcd1234").messages.length, 0);
});
