// OPENLINKD class mastery (revision 1) and name cosmetics. Mastery XP for a
// class is the XP earned in server-verified games (public and private;
// single-player uploads come from the browser and do not count) played as
// that class. Levels unlock cosmetic titles and name borders for that class.
// No gameplay power. Season top-10 cosmetics (seasons.js) are stored as
// unlocks in identity_unlocks. A player shows at most one title and one
// border (user_identity), validated against what they have unlocked.
import { achievementInfo } from "./achievements.js";

export const MASTERY_RULES = Object.freeze({
  revision: 1,
  gameTypes: ["Public", "Private"],
  thresholds: [500, 1500, 3500, 7000, 12000], // XP for levels 1..5
});
export const CLASS_IDS = ["commander", "tycoon", "warlord", "admiral", "aviator"];
const CLASS = {
  commander: { name: "Commander", color: "#2dd4bf", titles: ["Captain", "General", "Grand Marshal"] },
  tycoon: { name: "Tycoon", color: "#f5b82e", titles: ["Trader", "Magnate", "Mogul"] },
  warlord: { name: "Warlord", color: "#ef4444", titles: ["Raider", "Conqueror", "Warmonger"] },
  admiral: { name: "Admiral", color: "#3b82f6", titles: ["Navigator", "Commodore", "Fleet Admiral"] },
  aviator: { name: "Aviator", color: "#a78bfa", titles: ["Pilot", "Ace", "Sky Marshal"] },
};
const GOLD = "#fbbf24";
const SEASON_COLOR = "#e879f9";
// Level -> reward: 1 title, 2 class-colour border, 3 title, 4 gold border, 5 title.
const LEVEL_REWARDS = { 1: ["title", 0], 2: ["border", "class"], 3: ["title", 1], 4: ["border", "gold"], 5: ["title", 2] };

/** Catalog entry for an item id, or null. */
export function itemInfo(id) {
  // Achievement titles (achievements.js): title:ach:<achievement id>.
  const am = /^title:ach:([a-z0-9_]{2,32})$/.exec(String(id ?? ""));
  if (am) {
    const a = achievementInfo(am[1]);
    return a ? { id, kind: "title", source: a.event ? "event" : "achievement", achievement: a.id, label: a.name, color: a.color } : null;
  }
  // The weekly tournament winner's title (tournaments.js), held for a week.
  const cm = /^title:champion:(\d{8})$/.exec(String(id ?? ""));
  if (cm) return { id, kind: "title", source: "tournament", tournament: cm[1], label: "Reigning Champion", color: "#f59e0b" };
  const m = /^(title|border):([a-z]+):(\d+)$/.exec(String(id ?? ""));
  if (!m) return null;
  const [, kind, group, nStr] = m; const n = Number(nStr);
  if (group === "season") {
    if (n < 1 || n > 999) return null;
    return { id, kind, source: "season", season: n, label: kind === "title" ? `S${n} Top 10` : `Season ${n} Top 10 border`, color: SEASON_COLOR };
  }
  const c = CLASS[group]; const r = LEVEL_REWARDS[n];
  if (!c || !r || r[0] !== kind) return null;
  if (kind === "title") return { id, kind, source: "mastery", playerClass: group, level: n, label: c.titles[r[1]], color: c.color };
  const color = r[1] === "gold" ? GOLD : c.color;
  return { id, kind, source: "mastery", playerClass: group, level: n, label: `${c.name} ${r[1] === "gold" ? "gold" : ""} border`.replace("  ", " "), color };
}
export function masteryLevel(xp) {
  let level = 0;
  for (const t of MASTERY_RULES.thresholds) if (xp >= t) level++;
  const next = MASTERY_RULES.thresholds[level] ?? null;
  return { level, xp, next, prev: level ? MASTERY_RULES.thresholds[level - 1] : 0 };
}

export const MASTERY_SCHEMA = `
CREATE TABLE IF NOT EXISTS identity_unlocks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL,
  source TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, item)
);
CREATE TABLE IF NOT EXISTS user_identity (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  title TEXT, border TEXT, updated_at INTEGER NOT NULL
);
`;

export function createMastery(db, { now = () => Date.now() } = {}) {
  db.exec(MASTERY_SCHEMA);
  const types = MASTERY_RULES.gameTypes.map((t) => `'${t}'`).join(",");
  function byClass(userId) {
    const rows = db.prepare(`SELECT COALESCE(player_class,'commander') AS c, COUNT(*) AS games, COALESCE(SUM(result='victory'),0) AS wins, COALESCE(SUM(xp),0) AS xp
      FROM game_players WHERE user_id=? AND game_type IN (${types}) GROUP BY c`).all(userId);
    const m = new Map(rows.map((r) => [r.c, r]));
    return CLASS_IDS.map((c) => {
      const r = m.get(c) ?? { games: 0, wins: 0, xp: 0 };
      return { playerClass: c, name: CLASS[c].name, color: CLASS[c].color, games: Number(r.games), wins: Number(r.wins), xp: Number(r.xp), mastery: masteryLevel(Number(r.xp)) };
    });
  }
  // Extra unlock sources added later (e.g. the reigning tournament champion).
  const sources = [];
  const unlockedSet = (userId, classes = byClass(userId)) => {
    const ids = [];
    for (const f of sources) ids.push(...f(userId));
    for (const c of classes) for (let l = 1; l <= c.mastery.level; l++) ids.push(`${LEVEL_REWARDS[l][0]}:${c.playerClass}:${l}`);
    for (const r of db.prepare("SELECT item FROM identity_unlocks WHERE user_id=? ORDER BY created_at").all(userId)) ids.push(r.item);
    return [...new Set(ids)].filter((id) => itemInfo(id));
  };
  function unlock(userId, item, source) {
    db.prepare("INSERT OR IGNORE INTO identity_unlocks(user_id,item,source,created_at) VALUES (?,?,?,?)").run(userId, item, source, now());
  }
  /** What the player shows next to their name ({title,border} labels/colours) or null. */
  function shown(userId) {
    const row = db.prepare("SELECT title, border FROM user_identity WHERE user_id=?").get(userId);
    if (!row || (!row.title && !row.border)) return null;
    const have = new Set(unlockedSet(userId));
    const t = row.title && have.has(row.title) ? itemInfo(row.title) : null;
    const b = row.border && have.has(row.border) ? itemInfo(row.border) : null;
    if (!t && !b) return null;
    return { title: t ? t.label : null, titleColor: t ? t.color : null, border: b ? b.color : null };
  }
  function identity(userId) {
    const classes = byClass(userId);
    const have = unlockedSet(userId, classes);
    const row = db.prepare("SELECT title, border FROM user_identity WHERE user_id=?").get(userId);
    const all = [];
    for (const c of CLASS_IDS) for (const [l, [kind]] of Object.entries(LEVEL_REWARDS)) all.push(itemInfo(`${kind}:${c}:${l}`));
    for (const id of have) if (!all.some((a) => a.id === id)) all.push(itemInfo(id));
    return {
      revision: MASTERY_RULES.revision, thresholds: MASTERY_RULES.thresholds, gameTypes: MASTERY_RULES.gameTypes, classes,
      items: all.map((i) => ({ ...i, unlocked: have.includes(i.id) })),
      selected: { title: row?.title && have.includes(row.title) ? row.title : null, border: row?.border && have.includes(row.border) ? row.border : null },
      shown: shown(userId),
    };
  }
  /** Pick a title and/or border (null clears). Returns {error} on a locked or unknown item. */
  function select(userId, { title, border }) {
    const have = new Set(unlockedSet(userId));
    for (const [k, v] of [["title", title], ["border", border]]) {
      if (v === undefined || v === null) continue;
      const info = itemInfo(v);
      if (!info || info.kind !== k) return { error: `unknown ${k}` };
      if (!have.has(v)) return { error: `${k} is locked` };
    }
    const cur = db.prepare("SELECT title, border FROM user_identity WHERE user_id=?").get(userId) ?? { title: null, border: null };
    const next = { title: title === undefined ? cur.title : title, border: border === undefined ? cur.border : border };
    db.prepare(`INSERT INTO user_identity(user_id,title,border,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET title=excluded.title, border=excluded.border, updated_at=excluded.updated_at`).run(userId, next.title, next.border, now());
    return identity(userId);
  }
  /** Personal stats summary from verified games only (public and private). */
  function summary(userId) {
    const classes = byClass(userId);
    const games = classes.reduce((a, c) => a + c.games, 0);
    const wins = classes.reduce((a, c) => a + c.wins, 0);
    const pub = db.prepare(`SELECT COUNT(*) AS g, COALESCE(SUM(result='victory'),0) AS w, COALESCE(SUM(xp),0) AS xp, COALESCE(SUM(caps_total),0) AS caps,
      AVG(placement) AS avgPlace FROM game_players WHERE user_id=? AND game_type='Public'`).get(userId);
    const fav = [...classes].filter((c) => c.games > 0).sort((a, b) => b.games - a.games || b.xp - a.xp)[0] ?? null;
    return {
      gameTypes: MASTERY_RULES.gameTypes, games, wins, winRate: games ? wins / games : null,
      public: { games: Number(pub.g), wins: Number(pub.w), winRate: pub.g ? Number(pub.w) / Number(pub.g) : null, xp: Number(pub.xp), caps: Number(pub.caps),
        avgPlacement: pub.avgPlace === null ? null : Math.round(pub.avgPlace * 10) / 10 },
      favoriteClass: fav ? fav.playerClass : null,
      classes: classes.map((c) => ({ ...c, winRate: c.games ? c.wins / c.games : null })),
    };
  }
  return { byClass, identity, select, shown, unlock, summary, itemInfo, addUnlockSource: (f) => sources.push(f) };
}
