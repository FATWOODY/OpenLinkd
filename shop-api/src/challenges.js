// OPENLINKD daily and weekly challenges (revision 1). Progress comes only from
// game records the game servers post with the API key (processRecord, the same
// path that pays XP and Caps), and only from Public games (ranked included).
// Single-player uploads come from the browser and private lobbies can be set
// up to farm, so neither counts. Each period offers 3 challenges picked
// deterministically from a pool; days and weeks (Monday 00:00) roll over in
// America/Chicago. A finished challenge pays its Caps at once (ledger ref
// chal:<period>:<id>:<user>, so it can never pay twice), and the client shows
// a toast the next time it reads the list.

export const CHALLENGE_RULES = Object.freeze({
  revision: 1,
  timeZone: "America/Chicago",
  perPeriod: 3,
  minGameSeconds: 60,
  gameTypes: ["Public"],
});

const CLASSES = ["tycoon", "warlord", "admiral", "aviator"];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// metric: played | wins | minutes | eliminations (humans + nations) | tribes
// (bots) | cities | warships | played_class | wins_class
export const DAILY_POOL = Object.freeze([
  { id: "d_play3", title: "Play 3 public games", metric: "played", target: 3, reward: 300 },
  { id: "d_minutes30", title: "Play 30 minutes of public games", metric: "minutes", target: 30, reward: 300 },
  { id: "d_tribes15", title: "Wipe out 15 tribes", metric: "tribes", target: 15, reward: 300 },
  { id: "d_cities4", title: "Build 4 Cities", metric: "cities", target: 4, reward: 250 },
  { id: "d_warships3", title: "Build 3 Warships", metric: "warships", target: 3, reward: 250 },
  { id: "d_eliminate1", title: "Eliminate a player or nation", metric: "eliminations", target: 1, reward: 400 },
  ...CLASSES.map((c) => ({ id: `d_play_${c}`, title: `Play a public game as ${cap(c)}`, metric: "played_class", cls: c, target: 1, reward: 250 })),
]);
export const WEEKLY_POOL = Object.freeze([
  { id: "w_win1", title: "Win a public game", metric: "wins", target: 1, reward: 1500 },
  { id: "w_play15", title: "Play 15 public games", metric: "played", target: 15, reward: 1200 },
  { id: "w_minutes180", title: "Play 180 minutes of public games", metric: "minutes", target: 180, reward: 1200 },
  { id: "w_eliminate5", title: "Eliminate 5 players or nations", metric: "eliminations", target: 5, reward: 1200 },
  { id: "w_tribes100", title: "Wipe out 100 tribes", metric: "tribes", target: 100, reward: 1000 },
  ...CLASSES.map((c) => ({ id: `w_win_${c}`, title: `Win a public game as ${cap(c)}`, metric: "wins_class", cls: c, target: 1, reward: 2000 })),
]);

export const CHALLENGES_SCHEMA = `
CREATE TABLE IF NOT EXISTS challenge_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL,              -- d:YYYY-MM-DD or w:YYYY-MM-DD (the Monday)
  challenge_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  target INTEGER NOT NULL,
  reward INTEGER NOT NULL,
  completed_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, period, challenge_id)
);
`;

// ---- Chicago calendar
const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: CHALLENGE_RULES.timeZone, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function parts(ms) {
  const o = {};
  for (const p of partsFmt.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, hh: o.hour % 24, mm: o.minute, ss: o.second };
}
const offsetAt = (ms) => { const p = parts(ms); return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000; };
/** UTC ms of Chicago midnight at the calendar date of the UTC-midnight `dayUtc`. */
export function midnightUtc(dayUtc) { let u = dayUtc - offsetAt(dayUtc); u = dayUtc - offsetAt(u); return u; }
const iso = (dayUtc) => new Date(dayUtc).toISOString().slice(0, 10);
const DAY = 86_400_000;

/** The daily and weekly windows containing `ms`. */
export function periodsAt(ms) {
  const p = parts(ms);
  const today = Date.UTC(p.y, p.m - 1, p.d);
  const dow = (new Date(today).getUTCDay() + 6) % 7; // Monday 0
  const monday = today - dow * DAY;
  return {
    daily: { key: `d:${iso(today)}`, startsAt: midnightUtc(today), endsAt: midnightUtc(today + DAY) },
    weekly: { key: `w:${iso(monday)}`, startsAt: midnightUtc(monday), endsAt: midnightUtc(monday + 7 * DAY) },
  };
}

// ---- selection (deterministic per period)
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** 3 challenges for a period: at most one class-specific, and no two with the same metric. */
export function pickChallenges(periodKey) {
  const pool = periodKey.startsWith("w:") ? WEEKLY_POOL : DAILY_POOL;
  const order = [...pool].sort((a, b) => hash(`${periodKey}|${a.id}`) - hash(`${periodKey}|${b.id}`) || (a.id < b.id ? -1 : 1));
  const out = []; let classOnes = 0; const metrics = new Set();
  for (const c of order) {
    if (out.length >= CHALLENGE_RULES.perPeriod) break;
    const isClass = Boolean(c.cls);
    const m = c.metric.replace("_class", "");
    if (isClass && classOnes >= 1) continue;
    if (metrics.has(m)) continue;
    out.push(c); metrics.add(m); if (isClass) classOnes++;
  }
  return out;
}

// ---- game facts
const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
/** What one record player did, for challenge metrics. */
export function gameFacts(p, result, durationSec) {
  const st = p?.stats ?? {};
  const conq = Array.isArray(st.conquests) ? st.conquests : [];
  return {
    cls: typeof p?.playerClass === "string" ? p.playerClass : "commander",
    won: result === "victory",
    minutes: Math.floor(durationSec / 60),
    eliminations: n(conq[0]) + n(conq[1]),
    tribes: n(conq[2]),
    cities: n(st.units?.city?.[0]),
    warships: n(st.units?.wshp?.[0]),
  };
}
export function metricGain(ch, f) {
  switch (ch.metric) {
    case "played": return 1;
    case "wins": return f.won ? 1 : 0;
    case "minutes": return f.minutes;
    case "eliminations": return f.eliminations;
    case "tribes": return f.tribes;
    case "cities": return f.cities;
    case "warships": return f.warships;
    case "played_class": return f.cls === ch.cls ? 1 : 0;
    case "wins_class": return f.cls === ch.cls && f.won ? 1 : 0;
    default: return 0;
  }
}

export function createChallenges(db, { now = () => Date.now(), applyLedger }) {
  db.exec(CHALLENGES_SCHEMA);
  const row = (userId, period, id) => db.prepare("SELECT * FROM challenge_progress WHERE user_id=? AND period=? AND challenge_id=?").get(userId, period, id);

  /** Count one processed game. Call inside the processRecord transaction. Returns challenges finished by it. */
  function recordGame({ gameId, userId, gameType, durationSec, result, player }) {
    if (!CHALLENGE_RULES.gameTypes.includes(gameType)) return [];
    if (!(durationSec >= CHALLENGE_RULES.minGameSeconds)) return [];
    const f = gameFacts(player, result, durationSec);
    const t = now();
    const done = [];
    const per = periodsAt(t);
    for (const period of [per.daily.key, per.weekly.key]) {
      for (const ch of pickChallenges(period)) {
        const gain = metricGain(ch, f);
        const cur = row(userId, period, ch.id);
        if (cur?.completed_at) continue;
        if (gain <= 0) continue;
        const progress = Math.min(ch.target, (cur?.progress ?? 0) + gain);
        const completed = progress >= ch.target;
        db.prepare(`INSERT INTO challenge_progress(user_id,period,challenge_id,progress,target,reward,completed_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,period,challenge_id) DO UPDATE SET progress=excluded.progress,
          completed_at=excluded.completed_at, updated_at=excluded.updated_at`)
          .run(userId, period, ch.id, progress, ch.target, ch.reward, completed ? t : null, t);
        if (completed && applyLedger(db, userId, "soft", ch.reward, `challenge ${ch.id}`, `chal:${period}:${ch.id}:${userId}`)) {
          done.push({ period, id: ch.id, title: ch.title, reward: ch.reward, gameId });
        }
      }
    }
    return done;
  }

  function listFor(userId, period) {
    return pickChallenges(period.key).map((ch) => {
      const r = userId ? row(userId, period.key, ch.id) : null;
      return { id: ch.id, title: ch.title, metric: ch.metric, ...(ch.cls ? { playerClass: ch.cls } : {}), target: ch.target,
        reward: ch.reward, progress: r?.progress ?? 0, completed: Boolean(r?.completed_at), completedAt: r?.completed_at ?? null };
    });
  }
  /** The current daily and weekly challenges, with the user's progress when signed in. */
  function current(userId = null) {
    const per = periodsAt(now());
    return {
      revision: CHALLENGE_RULES.revision, timeZone: CHALLENGE_RULES.timeZone, gameTypes: CHALLENGE_RULES.gameTypes,
      daily: { period: per.daily.key, startsAt: per.daily.startsAt, endsAt: per.daily.endsAt, challenges: listFor(userId, per.daily) },
      weekly: { period: per.weekly.key, startsAt: per.weekly.startsAt, endsAt: per.weekly.endsAt, challenges: listFor(userId, per.weekly) },
    };
  }
  return { recordGame, current };
}
