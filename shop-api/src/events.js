// OPENLINKD limited-time events (revision 1). Winter 2026 runs from
// 2026-12-01 00:00 to 2026-12-31 23:59:59 America/Chicago. Progress is read
// straight from verified game results (game_players): Public games of at
// least 60 s (Ranked included) that STARTED inside the window, so games from
// Dec 1 on count even though the event shipped later. A finished challenge
// pays its Caps once (ledger ref ev:<event>:<id>:<user>); finishing all of
// them grants the exclusive "Winter 2026" badge and title. Nothing is paid or
// granted after the window closes. Rewards are cosmetic or Caps only.
// The Snowfall map skin is free to claim for any signed-in account while the
// event runs; the Holly Burst nuke explosion is the reward for the play
// challenge. Neither is sold, so after December nobody new can get them.
import { midnightUtc } from "./challenges.js";

export const WINTER_2026 = Object.freeze({
  id: "winter2026",
  name: "Winter 2026",
  timeZone: "America/Chicago",
  startsAt: midnightUtc(Date.UTC(2026, 11, 1)),
  endsAt: midnightUtc(Date.UTC(2027, 0, 1)), // exclusive: Dec 31 11:59:59 PM CT is the last second
  gameTypes: ["Public"],
  minGameSeconds: 60,
  freeFlare: "effect:snowfall_map",
  achievement: "winter_2026",
  challenges: [
    { id: "ev_play10", title: "Play 10 public games", metric: "played", target: 10, reward: 500, flare: "effect:holly_burst", flareName: "Holly Burst nuke explosion" },
    { id: "ev_minutes120", title: "Play 120 minutes of public games", metric: "minutes", target: 120, reward: 500 },
    { id: "ev_elim15", title: "Eliminate 15 players or nations", metric: "eliminations", target: 15, reward: 750 },
    { id: "ev_win1", title: "Win a public game", metric: "wins", target: 1, reward: 1000 },
  ],
});

export function createEvents(db, { now = () => Date.now(), applyLedger, achievements, addEarned = () => {} }) {
  const ev = WINTER_2026;
  const types = ev.gameTypes.map((t) => `'${t}'`).join(",");
  const live = (t = now()) => t >= ev.startsAt && t < ev.endsAt;
  const hasFlare = (userId, flare) => Boolean(db.prepare("SELECT 1 FROM flares WHERE user_id=? AND (flare=? OR flare='effect:*')").get(userId, flare));
  const grantFlare = (userId, flare) =>
    db.prepare("INSERT OR IGNORE INTO flares(user_id,flare,source,created_at) VALUES (?,?,?,?)").run(userId, flare, `event:${ev.id}`, now()).changes > 0;

  function totals(userId) {
    const r = db.prepare(`SELECT COUNT(*) AS played, COALESCE(SUM(result='victory'),0) AS wins, COALESCE(SUM(duration/60),0) AS minutes,
      COALESCE(SUM(elims),0) AS eliminations FROM game_players WHERE user_id=? AND game_type IN (${types}) AND duration >= ? AND start >= ? AND start < ?`)
      .get(userId, ev.minGameSeconds, ev.startsAt, ev.endsAt);
    return { played: Number(r.played), wins: Number(r.wins), minutes: Number(r.minutes), eliminations: Number(r.eliminations) };
  }
  const paidRef = (id, userId) => `ev:${ev.id}:${id}:${userId}`;
  const paid = (id, userId) => Boolean(db.prepare("SELECT 1 FROM ledger WHERE ref=?").get(paidRef(id, userId)));

  /** Pay finished challenges and grant the badge (only while the event runs). Returns what was newly paid. */
  function settle(userId) {
    if (!live()) return [];
    const t = totals(userId);
    const done = [];
    for (const ch of ev.challenges) {
      if (t[ch.metric] < ch.target) continue;
      if (applyLedger(db, userId, "soft", ch.reward, `event ${ch.id}`, paidRef(ch.id, userId))) {
        addEarned(userId, ch.reward);
        done.push({ id: ch.id, title: ch.title, reward: ch.reward });
      }
      if (ch.flare) grantFlare(userId, ch.flare);
    }
    if (ev.challenges.every((ch) => t[ch.metric] >= ch.target)) achievements.award(userId, ev.achievement, null, now());
    return done;
  }
  /** Startup: settle every account with event games (idempotent). */
  function backfill() {
    if (!live()) return 0;
    let n = 0;
    for (const { user_id } of db.prepare(`SELECT DISTINCT user_id FROM game_players WHERE game_type IN (${types}) AND start >= ? AND start < ?`)
      .all(ev.startsAt, ev.endsAt)) n += settle(user_id).length;
    return n;
  }
  function claimFree(userId) {
    if (!live()) return { status: 409, body: { error: "event_over" } };
    if (hasFlare(userId, ev.freeFlare)) return { status: 409, body: { error: "already_owned" } };
    grantFlare(userId, ev.freeFlare);
    return { status: 200, body: { flare: ev.freeFlare } };
  }
  function current(userId = null) {
    const t = userId ? totals(userId) : null;
    return {
      id: ev.id, name: ev.name, timeZone: ev.timeZone, startsAt: ev.startsAt, endsAt: ev.endsAt, live: live(), gameTypes: ev.gameTypes,
      freeReward: { flare: ev.freeFlare, name: "Snowfall map skin", claimed: userId ? hasFlare(userId, ev.freeFlare) : false },
      badge: achievements.info(ev.achievement),
      badgeEarned: userId ? Boolean(db.prepare("SELECT 1 FROM achievements WHERE user_id=? AND achievement=?").get(userId, ev.achievement)) : false,
      challenges: ev.challenges.map((ch) => ({ id: ch.id, title: ch.title, metric: ch.metric, target: ch.target, reward: ch.reward,
        ...(ch.flare ? { flare: ch.flare, flareName: ch.flareName } : {}),
        progress: t ? Math.min(ch.target, t[ch.metric]) : 0, completed: t ? t[ch.metric] >= ch.target : false, paid: userId ? paid(ch.id, userId) : false })),
    };
  }
  return { settle, backfill, claimFree, current, live, rules: ev };
}
