// OPENLINKD Supporter lobby perk: the host sets their lobby name color.
import type { SupporterLobbyColor } from "@openfront/shared/WireSchemas";
import { getPlayToken } from "./Auth";
import { ClientEnv } from "./ClientEnv";
import { ensureServerList } from "./ServerList";

/** POST /api/game/:id/supporter_style on the game server. */
export async function setSupporterLobbyColor(
  gameID: string,
  color: SupporterLobbyColor | null,
): Promise<{ ok: true } | { ok: false; error?: string }> {
  try {
    await ensureServerList();
    const token = await getPlayToken();
    const response = await fetch(
      `${ClientEnv.gameHttpBase(gameID)}/${ClientEnv.gameWorkerPath(gameID)}/api/game/${gameID}/supporter_style`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ color }),
      },
    );
    if (response.ok) return { ok: true };
    const body = await response.json().catch(() => null);
    return { ok: false, error: body?.error };
  } catch {
    return { ok: false };
  }
}
