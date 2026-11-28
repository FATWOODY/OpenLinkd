// Caps (soft currency) earned by playing. OPENLINKD Caps rules, revision 1.
// Credited automatically (no claim step) through the same ledger as
// Plutonium, once per game per account (ledger ref caps:game:<game>:<user>).
//
// Per finished game of at least 60 s, by a signed-in player:
//   played   100
//   time     20 per full minute, capped at 30 minutes (600)
//   win      300
//   subtotal x game multiplier: public 1x, ranked 1.25x, private 0.5x,
//            singleplayer 0.25x
// Daily cap (per Central-time day, America/Chicago): 3,000 Caps from games,
// of which at most 600 may come from singleplayer games. Past the cap a game
// still earns XP but no game Caps.
// First win of the day: +500 for the first victory in a public, ranked or
// private multiplayer game each Central day (outside the daily cap).
// Level rewards: +150 Caps for every level reached, +1,000 more on every
// 10th level (10, 20, ... 100). Paid once per level per account.
// Games shorter than 60 s earn nothing.

export const CAPS_RULES = Object.freeze({
  revision: 1,
  minGameSeconds: 60,
  played: 100,
  perMinute: 20,
  maxMinutes: 30,
  win: 300,
  permille: { Public: 1000, Ranked: 1250, Private: 500, Singleplayer: 250 },
  dailyCap: 3000,
  soloDailyCap: 600,
  firstWinBonus: 500,
  levelReward: 150,
  milestoneEvery: 10,
  milestoneBonus: 1000,
  timeZone: "America/Chicago",
});

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: CAPS_RULES.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
/** Central-time calendar day, "YYYY-MM-DD". */
export function capsDay(ms) { return dayFmt.format(new Date(ms)); }

/** The per-game Caps before the daily cap. `kind` is Public | Ranked | Private | Singleplayer. */
export function computeGameCaps({ kind, durationSec, result }) {
  const R = CAPS_RULES;
  if (!(durationSec >= R.minGameSeconds)) return { eligible: false, reason: "too_short", total: 0 };
  const played = R.played;
  const time = Math.min(R.maxMinutes, Math.floor(durationSec / 60)) * R.perMinute;
  const win = result === "victory" ? R.win : 0;
  const subtotal = played + time + win;
  const permille = R.permille[kind] ?? R.permille.Public;
  return { eligible: true, played, time, win, subtotal, permille, total: Math.floor((subtotal * permille) / 1000) };
}

/** Caps for each level in (fromLevel, toLevel]. */
export function levelRewards(fromLevel, toLevel) {
  const R = CAPS_RULES; const out = [];
  for (let l = fromLevel + 1; l <= toLevel; l++) {
    out.push({ level: l, amount: R.levelReward + (l % R.milestoneEvery === 0 ? R.milestoneBonus : 0) });
  }
  return out;
}

/** Apply the daily caps: how much of `total` may still be paid today. */
export function capToday({ total, kind, usedToday, soloUsedToday }) {
  const R = CAPS_RULES;
  let room = Math.max(0, R.dailyCap - usedToday);
  if (kind === "Singleplayer") room = Math.min(room, Math.max(0, R.soloDailyCap - soloUsedToday));
  const paid = Math.min(total, room);
  return { paid, capped: paid < total };
}
