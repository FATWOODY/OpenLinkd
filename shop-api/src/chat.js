// OPENLINKD chat (OPE-14): homepage shoutbox, per-lobby shoutbox and in-game
// chat, stored here. Rooms: "home", "lobby:<gameID>", "game:<gameID>".
// Everyone can read; only signed-in, verified accounts can post. One message
// per 5 s per account, 200 characters, links and profanity filtered. The text
// is stored as plain text and rendered escaped by the client (Lit). The
// "admin" account (or role admin) can delete messages. Lobby and game rooms
// are purged after 6 hours.
export const CHAT = Object.freeze({ maxLen: 200, keep: 50, cooldownMs: 5000, roomTtlMs: 6 * 3600_000 });
const ROOM_RE = /^(home|(lobby|game):[A-Za-z0-9]{4,20})$/;

// Common profanity and slurs (lower case). Matched on whole words after
// folding look-alike characters, so "classic" or "assess" are not hit.
const BAD = [
  "fuck", "fucker", "fucking", "fucked", "fuk", "fck", "motherfucker", "shit", "shitty", "bullshit", "bitch", "bitches",
  "cunt", "dick", "dickhead", "cock", "pussy", "asshole", "ass", "bastard", "slut", "whore", "wanker", "twat", "prick",
  "nigger", "nigga", "niggas", "faggot", "fag", "fags", "retard", "retarded", "spic", "chink", "kike", "tranny", "dyke",
  "coon", "gook", "wetback", "rape", "rapist", "porn", "cum", "jizz", "kys",
];
const BAD_SET = new Set(BAD);
const FOLD = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };
const fold = (w) => w.toLowerCase().replace(/[013457@$!]/g, (c) => FOLD[c]).replace(/(.)\1{2,}/g, "$1$1");

const LINK_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|co|xyz|ru|me|tv|app|dev|info|biz|link|site|online|ly|to|us|uk|de|fr|cn|tk|ml|ga|cf|gq|top|club|shop|store|live|fun)\b(?:\/\S*)?/gi;
const INVITE_RE = /\b(?:discord(?:app)?\s*\.\s*(?:gg|com)|t\s*\.\s*me)\s*\/\s*\S+/gi;

/** Cleans one message. Returns null when nothing is left to post. */
export function cleanMessage(raw) {
  let s = String(raw ?? "").normalize("NFKC");
  // Control, zero-width and bidi characters out; whitespace collapsed.
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (s.length > CHAT.maxLen) s = s.slice(0, CHAT.maxLen);
  s = s.replace(INVITE_RE, "[link removed]").replace(LINK_RE, "[link removed]");
  s = s.replace(/[\p{L}\p{N}@$!]+/gu, (w) => {
    const f = fold(w);
    if (BAD_SET.has(f) || BAD_SET.has(f.replace(/s$/, "")) || /^(fu+c?k|sh[i1]t|n[i1]gg)/.test(f)) return "*".repeat(Math.min(w.length, 8));
    return w;
  });
  s = s.trim();
  return s || null;
}

export function validRoom(room) { return typeof room === "string" && ROOM_RE.test(room); }

export function createChat(db, { now = () => Date.now() } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, user_id TEXT NOT NULL, username TEXT NOT NULL,
    public_id TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL, deleted_at INTEGER, deleted_by TEXT)`);
  db.exec("CREATE INDEX IF NOT EXISTS chat_room ON chat_messages(room, id)");
  const isAdmin = (u) => Boolean(u) && (u.username_lc === "admin" || u.role === "admin");
  const row = (r) => ({ id: r.id, user: r.username, publicId: r.public_id, text: r.body, at: r.created_at });
  let lastPurge = 0;
  function purge() {
    const t = now();
    if (t - lastPurge < 600_000) return;
    lastPurge = t;
    db.prepare("DELETE FROM chat_messages WHERE room <> 'home' AND created_at < ?").run(t - CHAT.roomTtlMs);
    // Home keeps the newest 500 rows (only the last 50 are ever shown).
    db.prepare("DELETE FROM chat_messages WHERE room='home' AND id <= (SELECT id FROM chat_messages WHERE room='home' ORDER BY id DESC LIMIT 1 OFFSET 500)").run();
  }
  /** The last 50 (or those after `after`), plus ids deleted in the last 15 minutes. */
  function list(room, after = 0, viewer = null) {
    purge();
    const a = Number.isInteger(after) && after > 0 ? after : 0;
    const rows = a
      ? db.prepare("SELECT * FROM chat_messages WHERE room=? AND id>? AND deleted_at IS NULL ORDER BY id ASC LIMIT ?").all(room, a, CHAT.keep)
      : db.prepare("SELECT * FROM (SELECT * FROM chat_messages WHERE room=? AND deleted_at IS NULL ORDER BY id DESC LIMIT ?) ORDER BY id ASC").all(room, CHAT.keep);
    const del = db.prepare("SELECT id FROM chat_messages WHERE room=? AND deleted_at > ?").all(room, now() - 900_000).map((r) => r.id);
    return {
      room, messages: rows.map(row), deleted: del,
      me: { signedIn: Boolean(viewer), canPost: Boolean(viewer?.email_verified_at), isAdmin: isAdmin(viewer) },
      rules: { maxLen: CHAT.maxLen, cooldownSec: CHAT.cooldownMs / 1000 },
    };
  }
  function post(room, user, text) {
    const body = cleanMessage(text);
    if (!body) return { status: 400, body: { error: "empty" } };
    const r = db.prepare("INSERT INTO chat_messages(room,user_id,username,public_id,body,created_at) VALUES (?,?,?,?,?,?)")
      .run(room, user.id, user.username, user.public_id, body, now());
    return { status: 201, body: { message: row(db.prepare("SELECT * FROM chat_messages WHERE id=?").get(Number(r.lastInsertRowid))) } };
  }
  function remove(id, user) {
    if (!isAdmin(user)) return { status: 403, body: { error: "forbidden" } };
    const n = db.prepare("UPDATE chat_messages SET deleted_at=?, deleted_by=? WHERE id=? AND deleted_at IS NULL").run(now(), user.id, Number(id)).changes;
    return n ? { status: 200, body: { ok: true } } : { status: 404, body: { error: "not_found" } };
  }
  return { list, post, remove, isAdmin };
}
