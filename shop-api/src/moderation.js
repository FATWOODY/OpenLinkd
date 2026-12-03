// OPENLINKD clan name/tag moderation: basic length and character rules plus a
// small blocklist. Matching folds case, common digit/symbol swaps and
// repeated letters, so "N4ZI" or "faaag" are caught. Deliberately small: it
// stops the obvious cases, staff can still rename anything by hand.
export const CLAN_RULES = Object.freeze({
  tag: /^[A-Za-z0-9]{2,5}$/,
  nameMin: 3,
  nameMax: 35,
  name: /^[A-Za-z0-9][A-Za-z0-9 '._-]*$/,
  descriptionMax: 200,
});
const RESERVED = ["ADMIN", "ADMN", "MOD", "MODS", "STAFF", "DEV", "DEVS", "OFFIC", "OLINK", "OPENL", "SYS", "ROOT"];
const RESERVED_NAMES = ["admin", "moderator", "staff", "openlinkd", "official", "developer", "system"];
// Matched anywhere in the folded text: words with no innocent superstrings.
const SUBSTR = ["nigger", "nigga", "faggot", "fagot", "retard", "tranny", "wetback", "hitler", "rapist", "pedo", "paedo",
  "fuck", "shit", "bitch", "whore", "porn", "jizz", "pussy", "vagina", "penis"];
// Matched only as a whole word (or the whole tag): short words that sit
// inside innocent names ("Scunthorpe", "Analytics", "Essex", "Cocktail").
const WORD = ["niger", "fag", "fags", "kike", "spic", "chink", "gook", "nazi", "nazis", "heil", "kkk", "isis", "rape",
  "cunt", "dick", "cock", "anal", "cum", "sex", "slut", "nsfw", "fuk"];
const SWAP = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g", "@": "a", $: "s", "!": "i", "|": "i" };
export function fold(s) {
  return String(s ?? "").toLowerCase().replace(/[0134578 9@$!|]/g, (c) => SWAP[c] ?? "")
    .replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
}
/** The blocked word a text contains, or null. */
export function blocked(text) {
  const f = fold(text);
  for (const w of SUBSTR) if (f.includes(fold(w))) return w;
  const words = String(text ?? "").split(/[\s._'-]+/).map(fold).filter(Boolean);
  for (const w of WORD) { const fw = fold(w); if (f === fw || words.includes(fw)) return w; }
  return null;
}
/** {ok:true, tag} or {ok:false, code, message}. */
export function checkTag(tag) {
  const t = String(tag ?? "").trim();
  if (!CLAN_RULES.tag.test(t)) return { ok: false, code: "bad_tag", message: "Tags are 2 to 5 letters or numbers." };
  if (RESERVED.includes(t.toUpperCase()) || blocked(t)) return { ok: false, code: "tag_not_allowed", message: "That tag is not allowed." };
  return { ok: true, tag: t.toUpperCase() };
}
export function checkName(name) {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  if (n.length < CLAN_RULES.nameMin || n.length > CLAN_RULES.nameMax || !CLAN_RULES.name.test(n)) {
    return { ok: false, code: "bad_name", message: "Names are 3 to 35 characters: letters, numbers, spaces and ' . _ -" };
  }
  if (RESERVED_NAMES.some((r) => fold(n).includes(fold(r))) || blocked(n)) return { ok: false, code: "name_not_allowed", message: "That name is not allowed." };
  return { ok: true, name: n };
}
export function checkDescription(d) {
  const s = String(d ?? "").trim();
  if (s.length > CLAN_RULES.descriptionMax) return { ok: false, code: "bad_description", message: "Descriptions are at most 200 characters." };
  if (s && blocked(s)) return { ok: false, code: "description_not_allowed", message: "That description is not allowed." };
  return { ok: true, description: s };
}
