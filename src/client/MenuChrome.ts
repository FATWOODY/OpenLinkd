/**
 * Tracks whether the menu chrome has been torn down for a starting game.
 *
 * The torn-down flag is keyed on the teardown ITSELF rather than on the
 * `in-game` body class: the teardown runs in `prestart.then(...)`, while
 * setInGameSignal(true) runs later in `join.then(...)`, and for multiplayer
 * those are two distinct server messages with a real gap between them. A leave
 * inside that window must still find the chrome marked as torn down.
 */
let tornDown = false;

export function menuChromeIsTornDown(): boolean {
  return tornDown;
}

/** Mark the menu chrome as hidden for a game that is starting. */
export function hideMenuChrome(): void {
  tornDown = true;
}

/** Mark the menu chrome as restored after an in-place leave. */
export function restoreMenuChrome(): void {
  tornDown = false;
}
