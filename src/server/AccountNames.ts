import { ServerEnv } from "./ServerEnv";

// OPENLINKD: account usernames are unique (case-insensitive) in shop-api.
// A signed-in player always plays under theirs (Worker.ts takes it from the
// /users/@me answer for the verified JWT). A guest may not wear one: a guest
// join whose name is a registered username gets " guest" appended. Account
// names are [A-Za-z0-9_] only, so a name with a space can never be one, and
// the suffix stays inside the wire charset (JoinUsernameSchema / UsernameSchema)
// so every client can still parse the lobby and game updates that carry it.

const GUEST_SUFFIX = " guest";
const MAX_LEN = 20;

export function guestVariant(name: string): string {
  return name.slice(0, MAX_LEN - GUEST_SUFFIX.length).trimEnd() + GUEST_SUFFIX;
}

/** The name a guest may use: unchanged unless it is a registered username. Fails open. */
export async function guestSafeUsername(
  name: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  try {
    const url = `${ServerEnv.apiFetchBase()}/internal/username-taken?name=${encodeURIComponent(name.trim())}`;
    const res = await fetchFn(url, {
      headers: { "x-api-key": ServerEnv.apiKey() },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return name;
    const body = (await res.json()) as { taken?: unknown };
    return body?.taken === true ? guestVariant(name) : name;
  } catch {
    return name;
  }
}
