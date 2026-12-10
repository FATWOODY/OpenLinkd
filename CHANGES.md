# CHANGES: OpenFront self-host stack (openlinkd.com)

All times US Central (CT). Server clock is UTC; CT = UTC-6.

This directory is a git checkout of Michael's fork <https://github.com/FATWOODY/OpenLinkd> (`origin`), with
`openfrontio/OpenFrontIO` as the `upstream` remote. Upstream `LICENSE` (AGPL-3.0), `LICENSE-ASSETS`,
`LICENSING.md` and `CREDITS.md` are untouched. The AGPL applies to this deployment, so source for any
modifications must be offered to users of the site.

## 2026-11-27

- ~6:07 PM CT: Fresh wiki backup (the stock wiki-backup.sh prunes old backups, so the same steps were run by hand
  without the prune) into `/srv/data/db-backups/wiki-retire-20261127-1807CT/` (root-only):
  `wiki-db.sql.gz` (561,906 B), `wiki-files.tar.gz` (155,413,839 B; /srv/data/wiki minus raw db dir),
  `wiki-stack-compose.tar.gz` (751 B; /opt/stacks/wiki incl. .env). All three verified readable.
  Nothing deleted: /srv/data/wiki and all earlier backups are intact.
- ~6:08 PM CT: Cloned upstream into /opt/stacks/openfront, then repointed to the fork:
  `origin` = FATWOODY/OpenLinkd, `upstream` = openfrontio/OpenFrontIO. Fork `main` = `1636e2049c3aee43384ac72521a142ef85314aba`
  ("Beat Playwire's !important body padding...", Nov 20 2026): identical to upstream at that commit, 0 ahead / 48 behind
  upstream `main` (f3325100d, Nov 27 2026). No code changes were made.
- ~6:10 PM CT: Added `compose.yaml` (service/container `openfront`, image `openfront-app:local`, built from the
  repo Dockerfile, container :80 published on 127.0.0.1:3100, healthcheck on /api/health, wud.watch=false)
  and `.env` (chmod 600, not committed; `.env*` is gitignored).
  Env: GAME_ENV=dev, DOMAIN=openlinkd.com, NUM_WORKERS=4, GIT_COMMIT=<fork commit>, TURNSTILE_SITE_KEY=Cloudflare
  public test key, API_KEY=random. SUBDOMAIN/SITE_HOST/INSTANCE_LETTER unset on purpose.
- ~6:14 PM CT: Image built and container started. 
- ~6:20 PM CT: Local tests on 127.0.0.1:3100 passed (page 200, hashed JS assets 200, /api/health ok,
  /commit.txt = fork commit, POST /api/create_game 200, /api/game/<id>/exists true, websocket /w0/lobbies and /w1/lobbies open
  and deliver a message).

## Why GAME_ENV=dev
Per upstream code (src/server/ServerEnv.ts, jwt.ts, Worker.ts), staging/prod modes verify JWTs against
https://api.<DOMAIN>/.well-known/jwks.json, refuse anonymous persistent-id tokens, require Turnstile verification and
check in with the OpenFront API. That API is not part of the repo. With no API at api.openlinkd.com, dev mode is the only
mode where anonymous play, private lobbies and public FFA lobbies work. Consequences: no accounts/login/store/cosmetics,
no ranked matchmaking (log lines "Error polling ... lobby: fetch failed" for api.openlinkd.com are expected), no cluster check-in,
and public lobbies are scheduled every 5 s (dev gameCreationRate).

## Turnstile
Not needed: the dev server never verifies tokens. The client still loads the widget, so the site key is Cloudflare's
public always-pass test key (1x00000000000000000000AA). The Cloudflare connector had no tunnel scope and a real widget was
not created.

## Status of public routing
Until 6:18 PM CT this stack was only on 127.0.0.1:3100. A parallel deployment at /opt/openfrontio (container `openfrontio`, upstream
f3325100d) held 127.0.0.1:5055, which is what the tunnel already mapped for openlinkd.com and www; the wiki had been moved to 127.0.0.1:5056.
At 6:18 PM CT (see the cutover entry below) openfrontio was stopped and this fork took 5055. The tunnel ingress was not edited.

## Update / rebuild
    cd /opt/stacks/openfront && git pull origin main   # then set GIT_COMMIT in .env to `git rev-parse HEAD`
    docker compose build && docker compose up -d

## 2026-11-27 (cutover, ~6:18 PM CT)

Michael approved serving the fork. `/opt/openfrontio` was stopped with `docker compose stop` (no `down -v`, files and image left in place). After 127.0.0.1:5055 was confirmed free, this stack's compose port was changed from 127.0.0.1:3100 to 127.0.0.1:5055 and `docker compose up -d` recreated `openfront`. Healthy at 6:18:30 PM CT. Public openlinkd.com / www then served this fork (`/commit.txt` = 1636e2049c3aee43384ac72521a142ef85314aba). darkthrones.com, legal.openlinkd.com and posts.openlinkd.com still responded. A short note was added at the top of `/opt/openfrontio/DEPLOY_NOTES.md`.

## 2026-11-27 (rebrand + ad removal, deployed ~7:08 PM CT)

Michael asked for OPENLINKD branding throughout, no Steam/Discord/Reddit/GitHub/etc. links, no ads, and version v1.00.0. Committed locally on main as 5b9234136 (parent 1636e2049; NOT pushed: no git credentials on this server, so run `git push origin main` from a machine with access). Rollback: `docker tag openfront-app:pre-rebrand openfront-app:local && cd /opt/stacks/openfront && docker compose up -d` (branch backup/pre-rebrand-20261127 holds the old source).

- Brand: page title/meta/OG/JSON-LD/manifest, nav + play-page logos, loading logos, all 41 resources/lang files (OpenFront -> OPENLINKD; the AGPL "© OpenFront and Contributors" notice and map credits kept). New logo/icon assets in resources/images + resources/icons (generator in brand/gen_assets.py); proprietary/ untouched and no longer referenced.
- Ads/trackers removed: Playwire/RAMP, Admiral, AdShield, Google Analytics + Ads tags, Cloudflare Insights beacon, in-game and homepage ad slots, portal midgame ads, ads.txt. (Cloudflare may still inject its own Web Analytics beacon at the edge: dashboard setting.)
- Links removed: footer GitHub/Reddit/Discord/wiki/Steam; Steam wishlist, featured stream/streaming-now, YouTube tutorial, ban-appeal Discord, win-modal promos, X/Discord share, OFstats credit, Discord/Steam login + Steam link buttons, clan Discord card, news links, GitHub credits link. Footer now has v1.00.0, Terms/Privacy, "Based on OpenFront (openfront.io), AGPL-3.0" and a Source link to https://github.com/FATWOODY/OpenLinkd.
- resources/version.txt = v1.00.0 (package.json 1.0.0). news.json = one welcome item; changelog.md = v1.00.0 entry.
- Trusted-only public lobbies disabled (TRUSTED_PUBLIC_EVERY = 0 in src/server/MapPlaylist.ts).
- Legal pages (terms/privacy) intentionally left as upstream text (handled separately). Press page replaced with a stub.
- .env GIT_COMMIT updated to 5b9234136...; /commit.txt now shows it.

## 2026-11-27 (store pass, ~6:45–7:21 PM CT) — NOT deployed

Commits on `main` (fast-forwarded onto the rebrand 5b9234136, not pushed): 36f24b407, 940c911b1, 7d136002f, 3d22cf444.
The live container (`openfront`, image `openfront-app:local`) was NOT rebuilt or restarted.

- Original cosmetics catalog: `resources/public/openlinkd-cosmetics/` (cosmetics.json, crowns/flags/skins art),
  generator `scripts/openlinkd/gen_cosmetics.py`, credits in `ASSET_CREDITS.md` (also served at /openlinkd-cosmetics/CREDITS.txt).
  29 patterns (16 palettes), 12 flags, 8 crowns, 6 skins, 19 effects, 5 bundles, 5 Plutonium packs. Third-party art:
  game-icons.net (CC BY 3.0, attributed) and ambientCG textures (CC0). Nothing from OpenFront's CDN/catalog.
- `shop-api/`: self-hosted account/shop API (Node 24, SQLite). Email + unique username (case-insensitive) + password,
  email verification, magic links, rate limits, Ed25519 JWT + JWKS, /users/@me, /cosmetics.json, /shop/purchase(/pack),
  PayPal Orders v2 create/capture + webhook verification with idempotent crediting, PayPal Subscriptions for
  "OPENLINKD Supporter" (verified badge, monthly Plutonium, exclusive pattern). 7 node:test tests (mocked PayPal/mail).
- Game: everything is opt-in through `API_PUBLIC_BASE` (page gets BOOTSTRAP_CONFIG.apiBase; JWT issuer) and
  `API_INTERNAL_BASE` (server-side fetches). With it set: PayPal buttons replace Stripe, Supporter tab replaces
  subscription tiers, tribes/leaderboard/clans/ranked hidden, sign-in is email/username/password + magic link only.
  nginx proxies `/api-shop/` to compose service `shop` (same origin; no DNS/tunnel change).
- Footer Terms/Privacy → https://legal.openlinkd.com/openlinkd/terms and /privacy; terms-of-service.html and
  privacy-policy.html now redirect there. Checkout shows "Sold by Guardmount LLC. All sales are final. 13+" + Purchase Terms link.
- `compose.shop.yaml` (overlay, untracked like compose.yaml) adds the `shop` service + `shop-data` volume.
  Deploy later with: `docker compose -f compose.yaml -f compose.shop.yaml up -d --build`.
- `.env`: appended PAYPAL_ENV=live, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET (values not printed; file still 600).
- Image backups: `openfront-app:backup-rebrand-20261127` (= current :local), `openfront-app:backup-pre-shop-20261127` (pre-rebrand).
- Loopback test: images `openfront-app:shop-test` + `openlinkd-shop:test`, containers `openfront-shoptest` (127.0.0.1:5077)
  and `openlinkd-shop-test` (127.0.0.1:5078) on network `openlinkd-shoptest`, PayPal secret blanked and mail log-only.
  Vitest: same 4 failures as the rebrand commit itself (EnJsonSorted, QuickChat, TranslationSystem, RenderHtml), all else pass.
- Still needed: SMTP sending path for openlinkd.com, PayPal webhook registration (+PAYPAL_WEBHOOK_ID), Supporter plan
  (price approval, then PAYPAL_SUPPORTER_PLAN_ID).

## 2026-11-27 (store launch, ~7:24–7:33 PM CT) — LIVE

Michael approved (Brevo reuse; Supporter $4.99/month, 300 Pu, verified badge, Supporter Sigil).
- Deployed at ~7:29 PM CT: `docker compose -f compose.yaml -f compose.shop.yaml up -d` after building first
  (about 15 s of downtime). Live: `openfront` (openfront-app:local, commit 56e8d4eed) + `openlinkd-shop`
  (openlinkd-shop:local, SQLite in named volume `openfront_shop-data`). Rollback image: openfront-app:backup-rebrand-20261127
  (recreate with plain `docker compose up -d` after retagging it as :local and `docker compose -f compose.yaml -f compose.shop.yaml rm -sf shop`).
- Loopback test containers, network and volume removed.
- PayPal live (same REST app as darkthrones): product PROD-88B54437F60619001, plan P-7R7072762D053335ENMFC3KQ
  ("OPENLINKD Supporter", $4.99 USD monthly, no end), webhook 8AC087256E6605209 →
  https://openlinkd.com/api-shop/payments/paypal/webhook (11 events). None existed before. darkthrones' own webhook untouched.
  Because the app is shared, the shop only acts on its own orders/plan (commit 56e8d4eed).
- .env (600): + SMTP_URL (Brevo relay, from the darkthrones mail config; not printed), MAIL_FROM=OPENLINKD <no-reply@openlinkd.com>,
  PAYPAL_SUPPORTER_PLAN_ID, PAYPAL_WEBHOOK_ID, SUPPORTER_MONTHLY_PLUTONIUM=300; GIT_COMMIT updated.
- DNS (Cloudflare): the one SPF TXT on openlinkd.com is now
  `v=spf1 include:_spf.mx.cloudflare.net include:spf.brevo.com ~all`. MX, DMARC unchanged.
  NOT done (no Brevo API key exists): adding openlinkd.com in Brevo and its brevo-code TXT + brevo1/brevo2 DKIM CNAMEs.
  Until then Brevo accepts but does not deliver mail from no-reply@openlinkd.com (test verification mail never arrived).
- Nightly backup: /etc/cron.d/openlinkd-shop-backup (03:45 server time) runs /usr/local/bin/openlinkd-shop-backup.sh
  → /srv/data/db-backups/openlinkd-shop/shop-YYYYMMDD-HHMM.db.gz (VACUUM INTO, 14-day retention). First run OK.
- Public checks OK: site 200 (OPENLINKD), /commit.txt, lobby websocket 101, create_game with an account token,
  /api-shop health/catalog/JWKS/config, password login, PayPal order (PAYER_ACTION_REQUIRED, approve link, not paid),
  Supporter subscription create (APPROVAL_PENDING, approve link, not approved), webhook rejects unsigned posts.
  darkthrones.com, legal.openlinkd.com, www OK; posts.openlinkd.com 307 (its login redirect).
- Test account `grokbot_test` (bot inbox) was marked verified directly in the DB because mail is not delivered yet.

## 2026-11-27 7:40 PM CT
- Footer copyright changed from "OpenFront and Contributors" to "© 2026 OPENLINKD" in all languages. AGPL attribution line kept.

## 2026-11-27 8:00 PM CT (OPENLINKD theme)
- New visual identity so the site no longer looks like OpenFront. Palette: lagoon teal (primary #0a8f70, light #33d1ab), gold accent (#f2b632), deep green ink surfaces (#07191b). Done centrally in src/client/styles.css: the Tailwind blue/sky/cyan/indigo ramps are remapped to teal and gray/slate/zinc/neutral to green tinted ink, brand variables (malibu-blue etc., names kept so classes still work) re-valued, hardcoded blues/navies replaced in a few components.
- New menu background (resources/images/background.webp, generator brand/gen_theme_bg.py), no hex grid or world map. Logo, favicon, key art and icons regenerated in white and gold (brand/gen_assets.py).
- Fonts: Barlow (body) and Barlow Condensed (headings, buttons, nav), SIL OFL, self-hosted in src/client/fonts with OFL.txt. Credits in ASSET_CREDITS.md.
- Not changed: gameplay, map rendering, AGPL "Based on OpenFront" line and Source link, halloween.css.
- Rollback: docker tag openfront-app:backup-pre-theme-20261127 openfront-app:local && cd /opt/stacks/openfront && docker compose -f compose.yaml -f compose.shop.yaml up -d openfront
- Note: the footer copyright image from 739e4e3b4 was deployed at 7:50 PM CT (a stuck watcher that never fired was killed first).

## 2026-11-27 (~9:45-10:05 PM CT) Bot/nation fix for public team games

Michael's report (9:39 PM): bots built nothing, sent no trade ships, did not push; no win at 80%.
- Game was public team game aGA41WW7WV (w_2, 9:17-9:38 PM CT), 1 human (team Red) plus tribes only.
  Upstream MapPlaylist sets `nations: "disabled"` for every public team lobby (humans are meant to fill the
  teams). Tribes never build (TribeExecution deletes structures) and have no trade ships, so a lone human
  faced passive filler. Our 5 s dev lobby timer makes this the normal case. Engine code is identical to upstream.
- Headless sim (tests/perf/fullgame/OpenlinkdTeamSim.ts, Europe, 2 teams, 6000 ticks): nations disabled ->
  only tribes, 1 unit total, land frozen at 99.3% after ~100 s; nations on -> cities 156, ports 124,
  trade ships 738, factories 48, trains 392, warships 50, silos 41.
- Fix: `TEAM_GAMES_HAVE_NATIONS = true` in src/server/MapPlaylist.ts so public team lobbies (regular and
  special) keep nations; HvN and the 25M-gold rule unchanged. Test: tests/server/MapPlaylistTeamNations.test.ts.
- Win at 80%: no bug found. The server log shows the client's win vote for team Red at tick 10521
  (9:35:20 PM CT) and the server's replay agreed; Michael left at 9:38:06 PM. WinModal renders
  ("Your team won", Exit Game / Keep Playing) in a browser test. Upstream keeps the map running after the
  win card if the player picks Keep Playing.
- Vitest (node 24 container, copy in /tmp/oltest): MapPlaylist*, TribeBehavior, NationStructureBehavior,
  NationCreation: 9 files, 97 tests pass.
- Image backup: `openfront-app:backup-pre-botfix-20261127`.

## 2026-11-27 (~10:40 PM CT) Win card closed by a stray tap on phones
- Michael's 9:17-9:38 PM CT team game: his client sent the team win vote (server logged the Red win at
  9:35:20 PM CT), so the win card was opened, but he never saw it. On a phone the card opens in the middle
  of the screen while the player is tapping the map, so a tap meant for the map lands on "Keep playing"
  and closes it in the same instant. Chromium iPhone emulation shows the card fine when nothing taps it.
- Fix (WinModal.ts): on touch screens the card's buttons ignore taps for 1.5 s after it opens (shown
  dimmed meanwhile). Desktop clicks unchanged. Test in WinModalTick.test.ts.

## 2026-11-27 (~9:00-10:35 PM CT) Audit fixes (audit-20261127), LIVE
Deployed ~10:10 PM CT (f0309670a), final deploy 10:30 PM CT (fe0cfd3ae, includes the bot/nation fix 32048d1da).
- Lobbies: `LOBBY_WAIT_SECONDS=75` in .env (ServerEnv.gameCreationRate, valid 5-600, dev default stays 5 s).
  Client bootstrap carries lobbyWaitMs. Verified: lobby batches about every 76 s; a lone human's FFA lobby
  started with 30 nations; public team lobbies have nations "default".
- Per-IP join cap: `ENFORCE_IP_CAP=1` in .env turns on the upstream 3-clients-per-IP check in dev mode.
- shop-api: register limits (5/h and 10/day per IP, 60/h global, honeypot field) and a 503 `email_failed`
  when the verification mail cannot be sent (the account is removed so the user can retry). Login limits
  keyed by IP (40/15 min) and by login+IP (8/15 min). Signed-out /auth/refresh answers 200 with jwt null.
- shop-api stub routes so the game server and client stop logging failures: POST /matchmaking/checkin
  (holds 15 s, returns disabled), /cluster.json, /news.json (OPENLINKD welcome), /friends, /friends/requests,
  /custom_tribes, /csp-report. Game records: GET/POST /game/:id and POST /archive_singleplayer_game, stored
  gzipped in SQLite (8 MB per record, 1 GB total, oldest pruned). Game server uses the internal shop URL.
- nginx: security headers on every location (X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy,
  CSP in Report-Only mode that allows PayPal and Cloudflare), X-Powered-By hidden, 410 for old wiki paths,
  cosmetics.json cached 60 s. Master returns real 404s for missing files. New favicon.ico and sitemap.xml;
  robots.txt points to the sitemap.
- Copy and SEO: stats/achievements claims reworded (other languages fall back to English for those keys),
  map descriptions without OpenFront, absolute og/twitter image tags, twitter card, JSON-LD name OPENLINKD.
- Theme: OpenFront font removed, map surround ink #10211f, Spark buy button teal, CJK fonts after Barlow,
  store cards no longer lift on touch screens (translate reset kept in its own CSS rule because the minifier
  folded it into transform).
- Not done: Turnstile and legal@ Email Routing (the Cloudflare connector lacks those scopes), Brevo DKIM,
  GitHub push. CSP stays Report-Only until reports are reviewed.
- Backups: images `openfront-app:backup-pre-auditfix-20261127`, `openlinkd-shop:backup-pre-auditfix-20261127`;
  .env copy `/root/openfront-env-backup-pre-auditfix-20261127`.
- Rollback: `docker tag openfront-app:backup-pre-auditfix-20261127 openfront-app:local && docker tag
  openlinkd-shop:backup-pre-auditfix-20261127 openlinkd-shop:local && sudo cp
  /root/openfront-env-backup-pre-auditfix-20261127 .env && sudo chmod 600 .env &&
  docker compose -f compose.yaml -f compose.shop.yaml up -d`

## 2026-11-27 (~10:40-11:35 PM CT) Stats, profiles, leaderboard, XP; account usernames enforced, LIVE
Deployed 10:59 PM CT (d9acf8ccd), redeployed 11:21 PM CT (0c392ada6, guest suffix fix). commit.txt = 0c392ada6.
- shop-api `src/stats.js`: every archived game record (multiplayer and singleplayer) is attributed to signed-in
  players by `players[].persistentID` (= users.id, the JWT sub). Tables `game_players` (one row per game and
  user) and `game_processed`; processing is idempotent and runs at store time plus a startup backfill.
  Backfill: the 2 records already stored belong to guest test players, so nothing could be attributed.
- New routes (client zod schemas): /public/player/:id, /public/player/:id/games (cursor paging, ffa/team/hvn
  and public/private/singleplayer filters), /public/player/:id/progress, /player/:id, /public/progression/config,
  /users/@me/xp/:gameId, /users/@me/ffa_rating/:gameId, /users/@me/ffa_rank_position, /leaderboard/ranked
  (50 per page, 20 pages), POST /users/@me/prestige (409, prestige is off), /internal/username-taken (API key).
  /users/@me carries `progress`. Public reads limited to 240/min per IP.
- XP: 25 per finished game + 5 per full minute (max 30 min) + 100 for a win; public x1, private x0.75,
  singleplayer x0.5; games under 60 s give none. Level L costs 100 + 20*(L-1) XP, levels 1-100.
- FFA Elo: start 1000, K 32, scored against the mean rating of the other signed-in humans (1000 if none).
  Only public/private FFA games with a result count; first 3 games show as calibrating. No tiers or seasons.
- Leaderboard: tabs "Players" (wins and games, public and private) and "FFA Elo". Clans, tribes and 2v2 tabs hidden.
- Usernames: a signed-in player always plays under their account username. The name control shows it locked
  (no free text, no random button) and Worker.ts replaces the join name with the /users/@me usernameBase for
  the verified JWT, so a client cannot spoof it. A guest whose name is a registered username is renamed
  "<name> guest" (a space is never in an account name and stays inside the wire charset; the first deploy
  used "(guest)", which clients could not parse, fixed at 11:21 PM CT). Fails open if the shop is down.
  Clan tags unchanged.
- Verified live with Playwright (desktop and mobile), fresh account OL_StatsTest (agent inbox, real Brevo
  verification mail): 2 public FFA games and 1 solo game show in account and profile stats, games and
  progression (75 XP), and the Players leaderboard; guest "OL_StatsTest" joined as "OL_StatsTest guest".
  Tests: shop-api node tests 12/12, vitest AccountNames, OpenlinkdStatsContract, UsernameAccountLock,
  LeaderboardModal and related suites pass; tsc clean.
- Backups: images `openfront-app:backup-pre-stats-20261127`, `openlinkd-shop:backup-pre-stats-20261127`;
  DB copy `/data/shop-backup-pre-stats-20261127.db` in the shop-data volume.
- Rollback: `docker tag openfront-app:backup-pre-stats-20261127 openfront-app:local && docker tag
  openlinkd-shop:backup-pre-stats-20261127 openlinkd-shop:local`, set GIT_COMMIT in .env back to
  56a1ac787, then `docker compose -f compose.yaml -f compose.shop.yaml up -d`. The new tables are ignored by
  the old shop-api; restoring the DB copy is optional (it would drop accounts and stats made after 10:59 PM CT).

## 2026-11-28

- 9:00 to 9:45 AM CT: Store audit (every catalog item bought with test Plutonium on OL_StatsTest, ownership checked
  in /users/@me, items equipped through the Inventory UI, real games joined). Result: all 117 single cosmetics
  (72 pattern x palette variants, 12 flags, 8 crowns, 6 skins, 19 effects) and all 5 bundle packs were bought,
  charged the listed price and granted. Skin, flag, crown and 7 effect slots were accepted by the game server
  (validated cosmetics came back on the player). /payments/paypal/order returns a live PayPal order for all 5
  Plutonium packs and the custom amount with the right Pu and USD (nothing was paid).
- Bug fixed: the Ember Lord pack granted `pattern:dragon_banner:ol_ember` and Neon Nights granted
  `pattern:circuit:ol_neon`, but those patterns did not list those palettes, so the client had no tile for them
  and buyers owned a pattern they could never see or equip. Both patterns now list the palette (dragon_banner 3
  palettes, circuit 4, so they are also sold singly in those colours at the pattern price). Existing owners need
  no migration, the flare was already granted. `scripts/openlinkd/gen_cosmetics.py` now adds a pack's palette to
  its pattern, and the new `shop-api/test/catalog.test.js` fails if a pack item is missing or names a palette the
  pattern does not offer. Shop tests 14/14. Commit e09932f20.
- Deployed about 9:27 AM CT with `docker compose -f compose.yaml -f compose.shop.yaml build` then `up -d`;
  GIT_COMMIT set to e09932f20. Verified: site 200, /commit.txt matches, live catalog shows the new palettes,
  Circuit shows 4 swatches, and `pattern:circuit:ol_neon` equips and joins a game.
- Backups: images `openfront-app:backup-pre-storefix-20261128` and `openlinkd-shop:backup-pre-storefix-20261128`.
  Rollback: tag them back to `:local`, set GIT_COMMIT to 0fb999815, then `up -d`.
- Test data: OL_StatsTest got 45,000 test Plutonium (ledger ref `testaudit:grant:20261128`) and a temporary fake
  Supporter row (no PayPal) to check the Supporter perks (bare verified name, `verified` badge on the player, the
  Supporter Sigil accepted in a game). All of it, 119 flares and 97 ledger rows, was removed; the account is back
  to 0 Plutonium and no items. No real account was touched. 8 unapproved PayPal orders from the create-order
  checks remain in `orders` as CREATED (unpayable by anyone but the test account, they expire at PayPal).
- PayPal live check from the shop container (read only): plan P-7R7072762D053335ENMFC3KQ is ACTIVE at USD 4.99 per
  month, and the webhook points at /api-shop/payments/paypal/webhook with the order, capture, refund and
  subscription events the shop handles.

## 2026-11-28 (~9:49-10:00 AM CT) Google AdSense site verification, LIVE

- Michael asked (9:44 AM CT) for the AdSense verification script and ads.txt. This reverses the earlier "remove all
  ads" decision for the verification script only: no ad units, slots or auto-ads code were added.
- `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2143309892217993"
  crossorigin="anonymous">` is in the `<head>` of: the app shell `index.html` (also served for every unknown path, so
  it covers the SPA 404), `resources/public/privacy-policy.html`, `terms-of-service.html`, `press/index.html`, and
  the two retired-wiki 410 responses in `nginx.conf` (now small HTML pages instead of plain text).
- `/ads.txt` is served by nginx (`location = /ads.txt`, text/plain, 1 h cache) for openlinkd.com and
  www.openlinkd.com: `google.com, pub-2143309892217993, DIRECT, f08c47fec0942fa0`.
- CSP (still report-only) in `openlinkd-security-headers.conf` now allows pagead2.googlesyndication.com,
  googleads.g.doubleclick.net, tpc.googlesyndication.com, adservice.google.com, www.google.com and
  fundingchoicesmessages.google.com in script-src, connect-src and frame-src.
- Legal pages (separate `legal-pages` stack, /opt/stacks/legal-pages, not in git): the 7 OPENLINKD pages under
  html/openlinkd/ carry the same script, and nginx/default.conf gives /openlinkd/ its own (enforced) CSP that allows
  the Google ad hosts. The root posts.openlinkd.com pages were not touched. Backup:
  /opt/stacks/legal-pages-backup-pre-adsense-20261128.tgz. The box generator build_pages.py includes the tag too.
- Commit 6327767e0. Backups: images `openfront-app:backup-pre-adsense-20261128`,
  `openlinkd-shop:backup-pre-adsense-20261128`, DB copy /opt/stacks/openfront-backups/backup-pre-adsense-20261128.db.
- Verified live: script inside `<head>` on /, an unknown path, /wiki/*, /index.php (410), the legal redirects, /press/,
  www, and all 7 legal pages; /ads.txt and www/ads.txt 200 text/plain with the exact line, cf-cache-status DYNAMIC
  (no stale Cloudflare 404); /commit.txt = 6327767e0.
- Note: GIT_COMMIT is a build arg (baked into static/commit.txt), so it must be set in .env before the build.

## 2026-11-28 (~9:45-10:30 AM CT) Caps earned by playing (OPE-11), LIVE

- Asked by Michael 9:43 AM CT ("add a way to earn caps"). Commit 5456cdce9, deployed ~10:05 AM CT.
- Rules (shop-api/src/caps.js, revision 1; also served at /api-shop/public/caps/rules), per finished game of 60 s or
  more by a signed-in player, credited automatically through the ledger (ref `caps:game:<game>:<user>`, once):
  - played 100 + 20 per full minute (max 30 min = 600) + win 300, times: public 1x, ranked 1.25x (rated ranked games
    only, from the ranked release), private 0.5x, singleplayer 0.25x.
  - Daily cap per Central-time day: 3,000 Caps from games, of which at most 600 from singleplayer.
  - First win of the day: +500 for the first victory in a public, ranked or private multiplayer game (outside the cap).
  - Level rewards: +150 per level reached, +1,000 extra at every 10th level (once per level per account).
  - Games under 60 s pay nothing. Earning starts with games finished after the deploy (no back pay; levels already
    held before the deploy pay nothing).
  - Typical 15 min public game: 400 Caps (loss) or 700 (win), +500 on the first win of the day. Store Caps prices
    are 45x Plutonium: 3,375 (cheapest effects) about 5-8 games, 4,500 about 7-10, 9,000 about 15-20, 18,000 about
    30-40, 45,000-49,500 about 80-100 games and at least 15 days at the daily cap.
- Anti-farm: single-player uploads come from the browser, so they are now always scored as Singleplayer whatever
  gameType they claim (this also fixes XP: a forged "Public" upload used to earn 1x XP).
- UI: the end-of-game XP panel shows a "Caps earned" row (+N Caps, "Added"), from `rewards` in
  /users/@me/xp/:gameId (all marked claimed, no claim step). Account page shows "Caps from games today: X / 3,000"
  and whether the first-win bonus is still available (`player.caps` in /users/@me).
- DB: game_players gains caps_game, caps_total, caps_day, caps_json (added on startup by ALTER, idempotent).
- Tests: shop-api 16/16 (new test/caps.test.js); vitest GameXpRewards + AccountModal suites 62/62; tsc clean.
- Backups: images `openfront-app:backup-pre-caps-20261128`, `openlinkd-shop:backup-pre-caps-20261128`, DB copy
  /opt/stacks/openfront-backups/backup-pre-caps-20261128.db. Rollback: tag back to :local, GIT_COMMIT=6327767e0,
  build-free `up -d` (the new columns are harmless to the old code).
- Verified live: OL_StatsTest played a real 103 s solo game, got exactly 30 Caps (ledger caps:game:atJkywEvZ), the
  account page and the end-of-game panel (real component, real server answer) show it on desktop and mobile, and a
  Caps purchase through the store UI (Effects, Ember Wake 3,375 Caps, Confirm) succeeded and debited 3,375.
  The temporary 4,470 test Caps grant (ref testcaps:grant:20261128), the purchase and the flare were removed; the
  account keeps only the 30 Caps it earned. Screenshots: /workspace/openlinkd/caps/shots (box).

## 2026-11-28 (~11:36 AM-12:15 PM CT) Ranked verified live (OPE-12), plus two fixes

- Found: multiplayer game records were refused by the game server's own schema since the AdSense deploy
  (~9:56 AM CT) because GIT_COMMIT in .env was a 9-char short hash (`gitCommit` must be 40 hex). No public,
  private or ranked game finished in that window was saved, so those games gave no XP, stats or Caps. Fixed by
  deploying with the full hash (helper ~/ol-deploy.sh now always writes `git rev-parse HEAD`). /commit.txt now
  shows the full hash.
- Found: the Ranked leaderboard tab called /leaderboard/ranked/ffa/<tier> and /ffa/all, which did not exist (404,
  "Try again"). Added both (tier boards and the global top 250, global rank numbers). Profile label "FFA Rating"
  is now "Ranked Rating". Commit 0a22ea40b; shop-api tests 20 pass, 2 skipped.
- Verified live: guests get "Sign in to play Ranked" (desktop and mobile); OL_StatsTest (desktop) and a new
  verified test account OL_RankTest (mobile) both joined the ranked lobby (12 slots, Europe Classic, standard
  settings) and played a 134 s ranked game. It was saved as ranked, unrated_no_winner (as designed), 140 Caps each.
- Rating math checked with the live code: 6 synthetic ranked games between the two test accounts (first on a DB
  copy, then briefly on the live DB for screenshots): placement K 48 gave +24/-24, game 6 at K 32; both placed
  (Silver III 1039, Bronze I 961), board, tier tabs, profile tier and account all showed it. The synthetic games,
  their Caps, level and first-win rewards were then removed; both accounts are back to 170 and 140 Caps.
- Backups: images and DB `backup-pre-gitcommitfix-20261128`, `backup-pre-rankedboard-20261128`.
- Screenshots: /workspace/openlinkd/ranked/shots (box).

## 2026-11-28 OPE-17 magic sign-in link fixed
- Cause: the shop-api email wrote the link as `https://openlinkd.com/#token-login=<token>`, but the client reads the
  token from the query part of the hash (`#token-login?token-login=<token>`, the upstream format). The client found
  no token, showed "login failed" and stripped the hash, so the click never called the API. The token was never
  used, so it was not a scanner or cookie problem: the token sits in the URL hash, which browsers and link
  scanners never send to the server; only the page script spends it (GET /api-shop/auth/login/token).
- Fix: email now sends `/#token-login?token-login=<token>`; the client also accepts the old `#token-login=<token>`
  form, so links already sent still work until they expire (15 min). Shop-api test updated.
- Team color pick (OPE-16) work in progress is stashed (`git stash` "OPE-16 team pick WIP", patch copy
  /tmp/ope16-wip.patch on the server).

## 2026-11-28 OPE-16 team color pick in team lobbies
- Team lobbies with 2 to 7 colored teams (host or public/private join view) show a "Pick your team" row of color
  swatches (36 px tall, wraps on phones). Tap a color to join it, tap it again to go back to automatic. Friends on
  the same color are allies. A color takes picks up to max(2, ceil(players / teams)), so two friends can always
  pair up and nobody can stack a side; full colors are greyed out. Everyone without a pick is balanced around the
  picks by the existing assignTeams.
- Server: new `team_pick` message (lobby phase only, players only). Picks are dropped when a player leaves or
  spectates, and trimmed to the cap at start if players left. Not offered in ranked, matchmade, Humans vs Nations,
  or Duos/Trios/Quads lobbies.
- Tests: tests/server/TeamPick.test.ts (5).
- OPE-16 verified live (commit 3861ddc1e): host (desktop, OL_StatsTest) and join (iPhone-size, OL_RankTest) both saw the
  picker, counts update live, tap again returns to Auto, both picked Blue and both landed on Blue in the started game.
  Screenshots on the box: /workspace/openlinkd/teams/shots.
- OPE-15 re-checked on the live build (contains 5fc38b3aa and c313ae69a): desktop double click expands, attacks an
  enemy and upgrades a city twice; phone double tap on land attacks the neighbouring enemy and the second tap on the
  radial menu is caught as the double tap. Phone upgrade by double tap not re-verified (city build by script is flaky).

## 2026-11-28 OPE-18 player classes
- Five classes, picked on the play page before each match (class is part of the join; the server keeps it only if
  the account owns it, otherwise Commander). Nations, tribes and bots always play Commander.
  - Commander: no bonuses, no weaknesses.
  - Tycoon: +25% gold (passive, trade, trains), Markets (+3 gold per tick per City level), trade ships also sail
    between your own ports; army 90%.
  - Warlord: land attacks and expansion lose 10% fewer troops and run 10% faster, Barracks (+3% troop growth per
    Defense Post, up to +30%), Trophy Hall (conquest gold x1.5 plus a troop bounty of 10% of max troops); gold 75%.
  - Admiral: 6 transport boats instead of 3, boats 50% faster, warships half price with 1.5x health; land attacks
    on players lose 5% more troops and are 5% slower (not when the attack started from a landing).
  - Aviator: Airlift (radial action; 150k gold, up to 33% of troops, lands anywhere after 5 s, 60 s cooldown),
    Aegis (SAMs half price, reload twice as fast), Stealth Missile (Atom Bombs hidden from the target until impact);
    army 95%.
- Ownership: Commander and the daily free class for everyone (guests too); Tycoon and Warlord free for every signed-in
  account; Admiral and Aviator unlock in the shop for 400 Plutonium or 18000 Caps (flare class:<name>).
- Daily free class rotates by UTC day: Warlord (2026-11-28), Admiral, Tycoon, Aviator, then repeats.
- Ranked plays Commander for everyone (server strips the class at start).
- Balance: tests/perf/fullgame/OpenlinkdClassSim.ts (CLASS_TUNE env overrides). Tune C adopted (Tycoon army 75% -> 90%,
  Aviator 85% -> 95%, Admiral land penalty 15%/10% -> 5%/5%). AI does not use Airlift, domestic trade or extra boats,
  so the sim understates Tycoon, Admiral and Aviator.
- Also: HomeShoutbox no longer throws when window.matchMedia is missing (jsdom test).
- Backups: images and DB `backup-pre-classes-20261128`.

## 2026-11-28 XP end screen stuck on "Calculating XP"

- Report 10:19 PM CT: end of game stuck on "Calculating XP". Game aSuhWSvAtG (admin, public FFA vs nations, 20k turns,
  lost to Hubei) ended 10:18:47 PM CT.
- Cause: a game decided by one player's vote (always the case solo vs nations) is replayed on the server before it is
  archived and scored. That replay took 293 s for this game (131 s for the 8:46 PM team game). The progression config
  has no provisional formula, so the end screen had no figure to show meanwhile, asked the API for only 60 s, then hid.
  Nothing was lost: the game was scored at 10:23:40 PM CT (175 XP, 850 Caps). No backfill needed.
- Fix (commit 10f0cfc7e):
  - Server: a lone human's vote that a nation won is archived at once, unconfirmed, no replay (rewards read only the
    server-measured length and the winner, so a self-reported loss gains nothing). Wins and games with other humans
    still replay.
  - Client: end screen asks for 12 minutes instead of 60 s, adds "Verifying the game result. Long games can take a few
    minutes..." after 12 s, and at the end says the XP will show on the profile instead of hiding.
  - Tests: WinnerReplaySettle (3 new), WinModalXp (4 new/updated), WinModalProvisionalXp (timeouts updated).
- Backups: images and DB `backup-pre-xpfix-20261128`, git tag `backup-pre-xpfix-20261128`.
- Deployed ~10:36 PM CT.

## 2026-11-29 No pay-to-win: every class free; source link now FATWOODY/OpenLinkd
- Request 7:49 AM CT: "remove any pay to win mechanics", "let classes be free to choose from". 7:52 AM CT: source
  links to https://github.com/FATWOODY/OpenLinkd.
- Classes: all five (Commander, Tycoon, Warlord, Admiral, Aviator) are free for every player, guests included. Removed
  the shop unlock (cosmetics.json `classes`, shop-api `class` purchase type), the daily free rotation, the
  "Unlock in Shop" / "Free today" / "Sign in to unlock" / lock UI, and the server ownership check (resolveJoinClass now
  only validates the name). Ranked stays Commander only; AI stays Commander. Existing `class:*` flares rows: none.
- Paid class purchases in the ledger: only OL_StatsTest (test account, from test grants): 400 Plutonium for Admiral,
  18,000 Caps for Aviator. No real player paid. Nothing refunded.
- P2W audit: shop catalog (patterns, flags, crowns, skins, effects, palettes, bundles) is visual only; Plutonium packs and
  Caps only buy those; Supporter = 300 Plutonium/month, Sigil patterns, verified name badge (no XP or Caps multiplier,
  subscriberPermille stays 1000); Caps/XP rules give no paid boosts (ranked 1.25x Caps is for everyone). Left as is:
  listing a private lobby publicly needs a subscription (upstream rule, not an in-game edge).
- Source link: footer, press page, CHANGES, package.json `repository`, compose.yaml comment, and legal pages
  (/opt/stacks/legal-pages/html/openlinkd/{index,terms,credits}.html; backup
  /opt/stacks/legal-pages-backup-pre-nop2w-20261129.tgz). Git remote not changed, nothing pushed. Upstream OpenFrontIO
  attribution unchanged.
- Backups: git tag `backup-pre-nop2w-20261129`, DB `/data/shop.db.backup-pre-nop2w-20261129` in openlinkd-shop.
- Commits dfbaa061a, fc7139e48, 94f336367. Deployed ~8:04 AM CT (local 200, commit.txt = 94f336367, public 200).
- Verified live: footer bundle, /press and legal index/terms/credits link to FATWOODY/OpenLinkd, no Globalmmo left;
  cosmetics.json has no `classes`. Picker shows all five as Select for a mobile guest, OL_StatsTest (desktop) and
  OL_RankTest (mobile). Private lobby awPqMT16b7 started with OL_StatsTest as Admiral and OL_RankTest as Aviator
  (server kept both). Screenshots: box /workspace/openlinkd/nop2w/shots.

## 2026-11-29 Class perk audit (are the classes really applied?)

- ~8:45-9:05 AM CT: Audited every class perk on the real tick path (PlayerExecution, AttackExecution,
  TransportShipExecution, ConstructionExecution, SAMLauncherExecution, NukeExecution, PortExecution/TradeShipExecution,
  Executor airlift intent). New test `tests/OpenlinkdClassesSim.test.ts` (13 tests) measures each perk vs a Commander
  control. All engine perks work: gold 1.25x/0.75x, army 0.90x/0.95x, Markets +3 gold/tick per City level, Warlord
  attacks 0.90x loss and 1.11x tiles, Admiral land attacks 1.05x loss and 0.95x tiles (landings unaffected), 6 vs 3
  boats, boats about 1.33x faster on the short test route, warships 125K and 1500 HP vs 250K and 1000, SAMs 750K and
  45-tick reload vs 1.5M and 90, no inbound warning for an Aviator atom bomb (H-bombs still warn), airlift works from
  a wire intent and is refused for other classes, Barracks +3%/Defense Post capped at +30%, Trophy Hall 1.5x conquest
  gold plus a troop bounty, Tycoon ports trade with each other.
- Live records: the server start info carries the picked class (admin played Tycoon in 4 public games; private
  awPqMT16b7 had Admiral and Aviator).
- Fixed two client display bugs (sim was already right): the warship health bar ignored the Admiral 1.5x health (bar
  hidden until under 1000 HP, then drawn against 1000), and the SAM reload bar used the base 90 ticks for Aviator SAMs
  (bar jumped from half to full). BarPass now scales by the owner's class via `ClassBarScale.ts`; the Renderer maps
  smallID to class from the name-label class icon.
- Not deployed. Full test suite: 25 failures, all also failing without this change (InventoryModal, PlayerName,
  WinModalProvisionalXp, ScenarioEditing, ImpassableTerrain, MapConsistency, QuickChat, TranslationSystem, UsernameInput,
  GameServerJoin); not investigated.

## 2026-11-29 Proprietary assets replaced (OPE-3)
- ~9:00 to 10:25 AM CT. Michael approved (8:56 AM CT) replacing everything in upstream's `proprietary/` folder.
  Backup tag `backup-pre-assets-20261129` (local only, at 532522d2f).
- Music, same file names, now in `resources/sounds/music/` (all CC0 1.0, license read on each OpenGameArt page,
  re-encoded 160 kbps MP3 and loudness-normalized):
  `gameplay.mp3` War Theme (ver 2) by Spring Spring (opengameart.org/content/war-theme),
  `gameplay-2.mp3` Laments of the War by Cethiel (opengameart.org/content/laments-of-the-war),
  `gameplay-3.mp3` Inevitable by vitalezzz (opengameart.org/content/inevitable),
  `menu-theme.mp3` Fantasy Orchestral Theme by Joth (opengameart.org/content/fantasy-orchestral-theme).
- `resources/sounds/effects/game-start-alert.mp3`: original synthesized fanfare (2.5 s), CC0.
- Font, icons and images (`OpenFront.ttf`, `icon512_*`, `Favicon.svg`, `KeyArt.jpg`, `OF.*`, `OpenFront.*`,
  `OpenFrontLogo*`) were already unused: the OPENLINKD logo, favicon, icons and key art are original, generated by
  `brand/gen_assets.py` from Barlow Condensed (OFL) outlines and gradients, no upstream art. They were deleted.
- `proprietary/` (and its LICENSE) removed. Build no longer reads it: vite.config.ts sourceDirs = resources only (dev
  middleware for it removed), `getProprietaryDir` removed, Dockerfile `COPY proprietary` removed, tsconfig and
  split-packages scan lists updated. README logo now the OPENLINKD SVGs.
- Credits: OPENLINKD section in `CREDITS.md`, new page `/credits.html` (linked from the footer next to Source and from
  the press page), fork notes in `LICENSE-ASSETS` and `LICENSING.md`. The old files remain in git history.
- Tests: typecheck clean; oxlint clean on changed files (45 pre-existing errors elsewhere, shop-api and tests/perf);
  `npm run build-prod` OK, the asset manifest maps all 5 sounds to the new files; dev server serves them (audio/mpeg).
  Full vitest: no new failures (pre-existing: ImpassableTerrain, MapConsistency, QuickChat, TranslationSystem,
  UpdateRegister, UsernameInput, InventoryModal, PlayerName, ScenarioEditing; MainInitialize timed out once and
  RenderHtml failed only because of the build output in the test copy, both pass on rerun).
- Not deployed, not pushed.

## 2026-11-29 AGPL source and copyright notice

- Lewis (COO, OpenFront) asked that the running source be public (AGPL section 13) and that
  "© OpenFront and Contributors" stay in the footer and on the loading screen. He had seen
  github.com/FATWOODY/OpenLinkd with no commits of its own and 50 behind upstream; that was
  true until this morning's push. After that push, GitHub main was 9b071302e (same as the live
  site), 54 commits ahead of openfrontio/OpenFrontIO main and still 50 behind. Being behind
  is expected; upstream was not merged.
- The running game source was already in the repo except `compose.yaml` and `compose.shop.yaml`
  (how the live containers are built and run). Both are now tracked. They only reference `.env`
  (still gitignored); no secrets, keys or databases were added. shop-api, the Dockerfiles and
  nginx config were already in the repo.
- Restored the upstream notice in `main.copyright` (footer and the game-starting / loading
  modal both use that string) in all 27 locales that had been changed to "© 2026 OPENLINKD"
  (commit 739e4e3b4). The line is now "© OpenFront™ and Contributors · © 2026 OPENLINKD".
- Footer Source link now points at https://github.com/FATWOODY/OpenLinkd/tree/<GIT_COMMIT>
  for the exact commit baked into the build, and falls back to the repo root if the commit
  is unknown. Footer tests cover both cases.
- Backup tag `backup-pre-agpl-20261129` (local, at 9b071302e).

## 2026-11-29 README rewritten for OPENLINKD; legal-page HTML added to the repo

- Rewrote `README.md` so it describes this fork rather than upstream OpenFront: OPENLINKD
  name and logo, play link https://openlinkd.com, clone URL https://github.com/FATWOODY/OpenLinkd.git,
  a modification notice (AGPL section 5a) with date 2026-11-27 and a short summary linking
  CHANGES.md, and a section 13 note that the live source is this repo and that the footer
  Source link points at the exact running commit. Copyright line updated to the current
  wording, "© OpenFront™ and Contributors · © 2026 OPENLINKD".
- Kept attribution to OpenFront and WarFront.io, the AGPL v3 license section, and links to
  LICENSE, LICENSE-ASSETS, LICENSING.md and CREDITS.md. Asset text matches those files (CC BY-SA
  4.0 for `/resources` generally; CC0 and SIL OFL for the OPENLINKD replacement assets listed
  in CREDITS.md). Removed CI, Crowdin and CLA badges, and the api.openfront.io staging/prod
  backend instructions. Prerequisites and npm commands match package.json and .npmrc (no
  `.nvmrc`). Dev instructions now say Vite, not webpack. Project structure lists folders that
  are actually in the tree, including shop-api and the compose files. Contributing points at
  this repo; CONTRIBUTING.md is kept but described as the upstream guide.
- Added `legal-pages/openlinkd/` (snapshot of the HTML at legal.openlinkd.com/openlinkd/) so
  those pages are in the public repo. The shared nginx stack and other sites' legal pages were
  not added. No secrets or server IPs. Docs and legal HTML only; the game was not redeployed.

## 2026-12-02 Forgot-password flow; magic link only on Sign in

- Added a "Forgot password?" link on the Sign in tab. Entering an email or
  username always returns the same generic response so account existence is not
  revealed. If the account exists, a one-time hashed reset token is emailed from
  no-reply@openlinkd.com through the same SMTP path as verification and magic
  links. The link expires in 1 hour. Rate limit matches register: 5 per IP per
  hour, 10 per IP per day, 60 global per hour. A newer request marks earlier
  unused reset tokens as used.
- The emailed link opens a set-new-password modal (`#reset-password?token=`)
  with the same password rules as register (10-200 characters). On success the
  token is consumed, all existing sessions for that account are revoked, the
  email is marked verified (the click proves inbox control, same as the verify
  link), and the player is signed in.
- Moved "Get magic link" so it only shows on the Sign in tab, not Create account,
  on both desktop and mobile.
- Backup tag `backup-pre-pwreset-20261202`. shop-api tests cover the generic
  response, single-use tokens, verification, the new password, and session
  revocation.


## 2026-12-02 Phase 1: class perk details, lobby class change, weekly rule, challenges

- Class picker: a "perks in detail" panel under the class cards (and a tooltip on
  each card) lists every perk with its real numbers. The text is built from the
  same constants the engine uses (`CLASS_MODIFIERS`, `AIRLIFT` in
  `PlayerClasses.ts`), so it cannot drift; `tests/OpenlinkdClassDetails.test.ts`
  checks the numbers against what `OpenlinkdClassesSim` measures. Markets,
  Barracks and Trophy Hall stay passive class bonuses and the panel says so.
- Changing class in a lobby now applies. Before, the class was read only from
  the join message, and the lobby screens had no picker, so a change after
  joining never reached the game. Join and host lobby screens now show a class
  row; a pick sends a new lobby-only `class_pick` message (appended at the end of
  the client message union, so existing wire indices are unchanged), and the
  server uses the class held at game start. Ignored after the start; Ranked is
  still Commander only. `tests/server/ClassPick.test.ts`.
- Weekly rule rotation (`packages/shared/src/WeeklyRule.ts`): one rule per week,
  weeks start Monday 00:00 America/Chicago, rotating Gold Rush (2x gold), No
  Nukes, Rich Start (5M gold), Random Spawn, Lone Wolves (no alliances), Peace
  Time (4 min). Applied by `MapPlaylist` to regular public FFA lobbies only (not
  Ranked, team or special). Each rule only sets existing GameConfig fields plus
  the matching lobby badge, so it is in the recorded config and replays and
  server verification match. Fast troops and fog of war were not added: the
  engine has no clean config for them. Main-menu banner with this week's rule
  and a countdown. `tests/OpenlinkdWeeklyRule.test.ts`.
- Daily and weekly challenges (`shop-api/src/challenges.js`, table
  `challenge_progress`): 3 daily and 3 weekly, picked deterministically per
  period from a pool (play N public games, minutes played, wipe out tribes,
  eliminate players or nations, build Cities or Warships, play or win as a
  class, win a public game). Progress is counted inside `processRecord`, the
  same transaction that pays XP and Caps, and only from Public games (Ranked
  included) posted by the game servers. Single-player uploads and private
  lobbies do not count. A finished challenge pays its Caps at once through the
  ledger (ref `chal:<period>:<id>:<user>`, so never twice); the client toasts it.
  Days and weeks roll over at midnight and Monday midnight Central. Routes:
  `GET /public/challenges`, `GET /users/@me/challenges`. New Challenges tab in
  the account modal. `shop-api/test/challenges.test.js`; `caps.test.js` now
  leaves challenge payouts out of its game-Caps balance checks.
- Backup tag `backup-pre-phase1-20261202`.

## 2026-12-03 Phase 2: match history and stats, class mastery, seasons

- Match history and stats: `game_players` gains `player_class` and `placement`
  (1 on a win, else the engine's `deathPosition`), set in `processRecord`;
  rows recorded before this are filled at startup from the stored game records
  (`backfillClasses`). The Games tab rows now show class, place, XP and Caps
  next to date, map, mode, result and duration (the existing replay button
  stays). New summary at the top of the account Stats tab and the public
  profile: verified games, wins, win rate, favorite class, public win rate,
  average place, public Caps, and a per-class table with mastery bars. Only
  server-verified games count (public and private; single-player uploads come
  from the browser and are left out). Routes `GET /users/@me/summary`,
  `GET /public/player/:publicId/summary`. Lookup by username was not added.
- Class mastery (`shop-api/src/mastery.js`): per-class mastery XP is the XP of
  verified games played as that class. Levels at 500, 1,500, 3,500, 7,000 and
  12,000 XP unlock, per class, a title (levels 1, 3, 5), a class-colour name
  border (level 2) and a gold border (level 4). Cosmetic only. New account tab
  Mastery shows progress and lets the player pick one unlocked title and one
  border (`GET`/`POST /users/@me/identity`, validated server-side; table
  `user_identity`). `/users/@me` carries the pick as `player.identity`; the game
  server stamps it on the lobby roster (`ClientInfo.olIdentity`, from its own
  lookup, never from the client, withheld on anonymized names) and the lobby
  list draws the title pill and border. Wire note: `olIdentity` follows
  `levelBadge`, so ClientInfo now has a second header byte; client and server
  ship together and the join version check keeps builds from mixing.
  In-game name labels (WebGL) do not show it yet.
- Seasons (`shop-api/src/seasons.js`): 6-week seasons starting Monday 00:00
  America/Chicago. Season 1 is Mon 2026-11-30 to Mon 2027-01-11 00:00 CT and
  started tracking at this deploy (no backfill). Season Caps are a separate
  tally (`season_caps`) of Caps earned from verified public and private games
  and challenge payouts; single-player Caps do not count and Caps balances are
  never reset. When a season ends, its top 10 (ties: who got there first) get
  that season's border and "S<n> Top 10" title in `identity_unlocks`, once
  (`season_settled`; checked at startup, hourly and on every season read).
  `GET /public/season`, `GET /users/@me/season`. Season strip with a countdown
  on the play page, a Season tab in the leaderboard and the account modal.
  Ranked's own season is unchanged.
- Tests: `shop-api/test/phase2.test.js`, `tests/server/OlIdentity.test.ts`,
  `tests/OpenlinkdPhase2.test.ts`; `ClientInfoLevelBadgeWire.test.ts`, the
  leaderboard tab test and the GameServer wire golden snapshot updated for the
  new field and tab.
- Backup tag `backup-pre-phase2-20261203`.

## 2026-12-03 Phase 3: friends, clans, small fixes

- Friends (`shop-api/src/social.js`, stock FriendsApi contract): send, accept,
  decline/withdraw and remove; the target can be a username (any case, with or
  without the `.1234` suffix) or a player ID. A request to someone who already
  asked you accepts both. Limits: 5 requests a minute and 20 an hour per
  account, 50 pending outgoing, 200 friends. `/users/@me` now lists friend IDs
  (the game server already uses them for friend markers and team placement).
- Presence: a signed-in page sends `POST /users/@me/presence` every 60 s and
  soon after moving between menu, lobby and game (status from the page only;
  streamer mode reports plain "online"). Online means seen in the last 150 s.
  The friends list shows a dot and Online / In a lobby / In a game, sorts
  online friends first, and has Join for a friend in a lobby.
- Lobby invites: the existing copy-link button is the shareable link. New
  "Invite friends" box in the host and join lobby modals lists online friends
  with one-click Invite (friends only, 10 a minute). The friend gets a toast
  with Join and Dismiss (hidden in game; invites expire after 15 minutes).
  Public FFA lobbies keep sharing off, as upstream does (teaming); public team
  and private lobbies have it.
- Unread count: the bell shows a number (friend requests + clan invites +
  lobby invites) and a "clan invites" row.
- Clans (stock ClanApi contract plus `POST /clans`, invites by username,
  `GET /users/@me/clan_invites`): create with a unique name (3 to 35 chars,
  letters, numbers, space and `' . _ -`) and a unique 2 to 5 character tag;
  one clan per player. Roles leader, officer, member; open clans or join
  requests; invites (7 days); kick, ban/unban, promote/demote, transfer
  leadership, leave (a leader must transfer first; the last member leaving
  ends the clan), disband. Moderation in `shop-api/src/moderation.js`: length
  and character rules, reserved words (ADMIN, MOD, STAFF, DEV, OPENLINKD,
  OFFICIAL and similar) and a small blocklist that folds case, digit swaps and
  repeats without blocking names like "Scunthorpe" or "Analytics". The Clans
  nav link is back. The clan treasury (donate, boost, fund card, donations tab)
  and the clan map are hidden on this API.
- Clan tag: `/reserved_clan_tags` now returns every clan tag, so the game
  server's existing check drops a real clan's tag from non-members. A member
  who picked no tag now wears their clan's tag automatically. Anonymized
  lobbies still hide tags (NameVisibility), and lobbies that disable tags still
  do. In-game labels already show clan tags.
- Clan page and leaderboard: the stock clan detail (overview, members, game
  history from verified public and private games played while in the clan),
  plus a Leaderboard tab in Clans: members' Caps this season, then lifetime
  wins, verified games only (`GET /public/clan_leaderboard`).
- Clan-only lobbies: new `GameConfig.clanOnly`; host toggle "Clan members
  only" (shown when the host is in a clan). The game server reads the host's
  clan from their account when it is turned on and admits only accounts in
  that clan (plus the host and admins), at join and at the Play/Spectate
  switch; others are closed with "This lobby is for members of the host's
  clan." Players already in the lobby are not removed.
- Small fixes: the season "You: 0 Caps , not ranked yet" stray space; public
  stats lookup by username ("View stats" next to Add Friend, and
  `GET /public/player/by-username/:name`). Titles and borders on in-game
  (WebGL) name labels were not added.
- Tests: `shop-api/test/social.test.js`, `tests/OpenlinkdPhase3Contract.test.ts`
  (responses parse with the client schemas), `tests/client/OlPhase3.test.ts`,
  `tests/server/OlClanOnly.test.ts`; `api.test.js` stub check updated.
- Backup tag `backup-pre-phase3-20261203`.

## 2026-12-03 Phase 4: store cosmetics, Supporter lobby perks

- Map skins (new): a terrain and ocean color palette, sold in the store under
  Effects > Map Skin and equipped in Inventory like any effect. Added as a new
  effect type `mapSkin` (`packages/shared/src/CosmeticSchemas.ts`), so the
  existing store, inventory, purchase path (`effect:<name>` flare) and the
  game server's ownership check (`Privilege.ts isEffectAllowed`) all apply
  unchanged. Rendered client-side for the owner only: the client reads its own
  server-validated cosmetics from the game start info and recolors its terrain
  (`src/client/OlMapSkin.ts`, `ClientGameRunner.ts`). Other players keep their
  own view. Terrain data and gameplay are untouched. Store cards draw a small
  original island in the skin's colors; the preview window bakes the colors
  into the real terrain renderer. Seven skins: polar_map, dune_sea_map,
  tropic_map (200 Pu), autumn_map, parchment_map (400 Pu), ashfall_map,
  midnight_map (1000 Pu).
- Territory patterns: eight more on upstream's existing pattern system (same
  palettes and flares as the others): herringbone, basketweave, triangles
  (100 Pu), lattice, ripples, crescents (200 Pu), sunburst, labyrinth (400 Pu).
- Nuke explosions: six more on upstream's existing explosion effects, which
  are already synced to every player like other cosmetics: plasma_ring (atom,
  75 Pu), solar_flare (atom, 400 Pu), abyss_ring (hydrogen, 200 Pu),
  crimson_embers (hydrogen, 400 Pu), frost_shards (MIRV, 200 Pu),
  toxic_embers (MIRV, 200 Pu).
- Prices follow the existing tables (patterns and map skins 100/200/400/1000
  Pu by rarity, explosions 75/200/400 Pu; Caps price is 45x). Items are
  generated by `scripts/openlinkd/gen_phase4_cosmetics.py`, which edits
  `resources/public/openlinkd-cosmetics/cosmetics.json` in place (rerun after
  changing a price). All art is original and made in code; see CREDITS.md.
- Supporter lobby perks (cosmetic only, no matchmaking effect): a Supporter
  hosting a private lobby gets a "Lobby name color" picker (six fixed colors
  or none). The game server sets it only for the lobby creator, before start,
  and only when `/users/@me` shows an active Supporter subscription
  (`POST /api/game/:id/supporter_style`). Listed lobbies then show the name in
  that color with a Supporter badge in the lobby browser and on lobby cards,
  and the Open lobbies list has a "Supporter lobbies" filter. New optional
  `supporterColor` on `GameInfo` and `PublicGameInfo` (last field).
- Tests: `shop-api/test/phase4.test.js`, `tests/OpenlinkdPhase4.test.ts`,
  `tests/client/OlPhase4.test.ts`, `tests/server/OlSupporterStyle.test.ts`;
  the effect editor (debug GUI) skips map skins.
- Backup tag `backup-pre-phase4-20261203`.

## 2026-12-03 Production mode

Michael approved switching the live openlinkd.com server from development
mode to production mode.

- `.env` `GAME_ENV` changed from `dev` to `prod` (runtime; the Vite client
  build was already `mode=production`). `INSTANCE_LETTER=a` is now set in
  `.env` and in `compose.yaml`. In prod, ServerEnv refuses to boot or render
  the page without a letter; `a` is the letter dev mode already used to mint
  game ids.
- What prod changes at runtime (no OpenFront.io API is used; shop-api stays
  the issuer at `API_PUBLIC_BASE` / `API_INTERNAL_BASE`):
  - Anonymous persistent-id tokens are rejected. Playing a multiplayer game
    (private lobby, public lobby, or joining one) requires a signed-in
    account JWT from the shop API. The shop API does not issue guest JWTs.
  - First joins require a Turnstile token. The site still uses Cloudflare's
    always-pass test site key `1x00000000000000000000AA`. shop-api now
    serves `POST /join_verify` (API-key required). With no `TURNSTILE_SECRET`
    (current setup) it skips siteverify and approves after accepting the
    name, so the test key is not rejected and signups are unchanged (the
    account API never used Turnstile). If a real secret is added later,
    siteverify is called. The game server already fails open on a
    join_verify error. `verifyJoin` now calls `apiFetchBase()` (the shop
    container) instead of the public issuer URL.
  - Listing a private lobby as public now checks `canCreatePublicLobbies` on
    the account (dev skipped that check).
  - Lobby queue and map-boost routes would charge Plutonium; those catalog
    items are still absent, so the buttons stay hidden.
  - A second tab with the same account in the same game is evicted (prod
    duplicate-session rule). The in-game multi-tab warning is enabled.
  - Public lobby countdown stays 75 s (`LOBBY_WAIT_SECONDS` is already set;
    without it prod would use 2 min). The 3-clients-per-IP cap on public
    games was already on (`ENFORCE_IP_CAP=1`).
- Left unchanged on purpose:
  - `SUBDOMAIN`, `SITE_HOST`, `GAME_HOST`, and `CDN_BASE` stay unset, so the
    master does not check in with `/cluster/checkin` or poll `/map_weights`,
    and clients keep using the server that rendered the page (`/cluster.json`
    already returns an empty list). Websockets stay same-origin.
  - JWT issuer/audience, shop and cosmetics URLs, PayPal, CSP (still
    report-only, already allows Turnstile and PayPal), and nginx / worker
    routing are unchanged. No Faro/OTEL collector is configured, so those
    stay off. `/desktop/release.json` still requires a CDN in prod; this
    site has no Steam desktop CDN, so that desktop endpoint may 500 (the
    website does not use it).
- Tests: shop-api `/join_verify` cases in `shop-api/test/api.test.js`.
- Backup tag `backup-pre-prodmode-20261203`.


## 2026-12-03 Guest multiplayer in production

Michael asked to keep GAME_ENV=prod but let guests host and join private and
public lobbies again, the way they did in dev.

- New switch `ALLOW_GUEST_MULTIPLAYER` (true / 1 / yes). Set in `.env` and in
  `compose.yaml`. When it is on, `verifyClientToken` accepts an anonymous
  persistent-id (a UUID, no shop-api JWT) even in prod. The client already
  sends a JWT when signed in and a local persistent-id when not
  (`getPlayToken`).
- Guests still have `claims: null`, so they do not get `/users/@me`: no
  account cosmetics, no clan tag, no friends list, no level badge, no Caps,
  challenges, mastery, or ranked credit. shop-api attributes game records to
  `users.id` matching the JWT `sub`; a guest UUID does not match an account.
  `guestSafeUsername` still blocks a guest from wearing a registered
  username. Clan-only lobbies still fail closed (only the host, admins, or a
  member of the host's clan). Ranked still requires a signed-in account.
- Everything else from the prod switch stays: `INSTANCE_LETTER=a`,
  `join_verify` (test Turnstile site key, siteverify skipped without a
  secret), duplicate-session eviction, the 3-clients-per-IP cap, 75 s public
  lobby countdown, and public-listing entitlement checks.
- Tests: `tests/server/OlGuestMultiplayer.test.ts` and
  `tests/server/OpenlinkdServerEnv.test.ts`.
- Backup tag `backup-pre-guestmp-20261203`.


## 2026-12-04 Winter event, recap card, achievements (feature batch phase 1)

- Winter 2026 event (`shop-api/src/events.js`): Dec 1 00:00 to Dec 31
  11:59:59 PM CT. Four challenges, counted from the server's verified results
  of public games (Ranked included, 60 s or longer) that started in the
  window, so games from Dec 1 count: play 10 games (500 Caps and the Holly
  Burst nuke explosion), play 120 minutes (500), eliminate 15 players or
  nations (750), win a game (1000). Each pays once (ledger `ev:winter2026:*`).
  Finishing all four grants the exclusive Winter 2026 badge and title. Nothing
  is paid or granted after the window. The Snowfall map skin is a free claim
  for any signed-in account in December (`POST /users/@me/event/claim`).
  Neither item is sold (`"event": "winter2026"`, no price;
  `scripts/openlinkd/gen_winter_cosmetics.py`), so both stay exclusive.
  `GET /public/event`, `GET /users/@me/event`. Menu banner with a countdown
  and an expandable event panel; "Winter 2026" tab in the account modal.
- Achievements (`shop-api/src/achievements.js`): 15 permanent badges from
  verified public games only: First Victory, Regular (10 games), Veteran (100),
  Warlord of Ten (10 wins), Clean Hands (win without launching a nuke),
  Comeback (win after losing 75% of your land), Last One Standing (win with 5+
  people), Hunter (10 eliminations), Executioner (100), a win badge per class,
  and the Winter 2026 event badge. Each unlocks a name title (Mastery tab).
  Per-game facts are stored on `game_players` (`elims`, `nukes`, `land_peak`,
  `land_ddp`, `land_ddt`) and backfilled from archived records at startup,
  then badges are backfilled from all match history.
  `GET /users/@me/achievements`, `GET /public/player/<id>/achievements`, and
  `/users/@me` `achievements.player` is filled. New "Achievements" tab.
  Cut: "win from the smallest start" (records have no start size); replaced
  by Comeback and Last One Standing.
- Recap card (`src/client/OlRecapCard.ts`): "Recap" on the end-of-game card
  draws a 1200x630 PNG in the browser (place, class, eliminations, land held,
  map, length, OPENLINKD branding, openlinkd.com and the game link) with
  Download, Copy image, Copy link and Share. The public link is the existing
  `/game/<id>` page; no server-side image.
- Guests earn nothing (no account), private and single-player games do not
  count. Cosmetic and Caps rewards only, no gameplay effect.
- Tests: `shop-api/test/winter.test.js`, `tests/OpenlinkdWinter.test.ts`.
- Backup tag `backup-pre-winter-20261204`.

## 2026-12-04 Weekly tournament and bounties (feature batch phase 2)

- Saturday Showdown (`shop-api/src/tournaments.js`): every Saturday, 8:00 to
  10:00 PM CT, first one Dec 5. Signed-in accounts with a verified email sign
  up any time before 10 PM (withdraw until 8 PM). Rounds are the existing
  Ranked FFA lobbies (trusted-only, standard settings): every rated ranked
  game a signed-up player starts in the window, after signing up, scores
  2 points per signed-in player finished ahead of, +5 for the win, +1 per
  elimination (max 3). Best 3 games count; ties go to more wins, then to
  whoever got there first. Results are final at 11 PM CT (5-minute settle
  timer, also on read). With 2+ scorers the system pays a Caps pool of
  min(15000, 3000 + 1000 per scorer), split 50/30/20 (ledger
  `tourney:<date>:<place>:<user>`). The winner gets the "Reigning Champion"
  title for 7 days after the results and the permanent "Tournament
  Champion" badge. Fewer than 2 scorers: no contest, no prize.
  `GET /public/tournament`, `GET /users/@me/tournament`,
  `POST /users/@me/tournament/signup|withdraw`. Tournament tab in the
  Leaderboard, and a menu strip with the countdown.
- Bounties (`shop-api/src/bounties.js`): stake 100 to 5,000 Caps on one of
  the Most Wanted (top 10 by verified public wins in the last 30 days, plus
  the Reigning Champion). Caps are escrowed at once (ledger
  `bounty:stake:<id>`). Whoever eliminates the target in a public game of 60
  s or longer that started after the bounty was placed, with a signed-in
  account, collects (from the record's `killedBy`). Not allowed: a bounty on
  yourself, on a friend or clanmate; collecting your own bounty; collecting
  from a target or staker who is your friend or clanmate. Guest, private and
  single-player kills never pay. 3 active per staker, 1 per target per
  staker, verified email required. Unclaimed after 7 days, or target account
  gone: full refund (`bounty:refund:<id>`). `GET /public/bounties`,
  `GET|POST /users/@me/bounties`. Bounties tab in the Leaderboard.
- Cut: a separate tournament lobby type or bracket. Rounds reuse Ranked FFA,
  so non-entrants can be in the same games (they just don't score). Bounty
  targets are not marked in-game yet.
- Tests: `shop-api/test/weekly.test.js`.
- Backup tag `backup-pre-weekly-20261204`.

## 2026-12-04 Clan treasury, clan wars, titles on in-game name labels (feature batch phase 3)

- Clan treasury (`shop-api/src/clanwars.js`): each clan has a Caps
  treasury. Members donate from their own balance (10 to 5,000 per
  donation, 20,000 per player per day). Only the leader spends it: war
  stakes, or grants to members who have been in the clan 3+ days (10 to
  5,000 each, 20,000 out per day). Members see the treasury log; everyone
  sees the balance. When a clan ends (disband, or the last member leaves),
  open wars are forfeited and the balance goes to the leader who ended it,
  in the same transaction. `GET /clans/<tag>/treasury`,
  `POST /clans/<tag>/treasury/donate|grant`. Treasury tab on the clan page.
- Clan wars: a leader or officer challenges another clan for 24, 48 or 72
  hours, with an optional stake of up to 10,000 Caps from the treasury
  (escrowed) that the other clan matches when its leader or officer
  accepts (24 hours to answer; decline or no answer refunds). Rosters are
  frozen at the start. Scoring uses verified public games (60 s or longer,
  started during the war) where both rosters played: 1 point per enemy
  roster member you finished ahead of, +3 for the win, first 10 such games
  per player. Final 1 hour after the end: the winner's treasury gets both
  stakes, a tie refunds both, and the winning roster's scorers get the
  "War Victor" badge and title. Both clans need 2+ members, one pending or
  active war per clan, 7 days before the same two clans meet again. No Caps
  are created: stakes only move between the two treasuries. Private,
  single-player and guest games never count. `GET /public/clan_wars`,
  `GET|POST /clans/<tag>/wars`, `POST /clans/<tag>/wars/<id>/accept|decline|cancel`.
  Wars tab on the clan page and a Wars list tab in Clans.
- Titles on in-game name labels: the title a player picked (mastery,
  achievement, season, Reigning Champion, War Victor) is drawn in its color
  under the troop count on the map. The game server stamps it into the
  start message's cosmetics from its own /users/@me lookup (new optional
  `olTitle`, appended last in `PlayerCosmeticsSchema`); never on anonymized
  names, and it follows the cosmetics visibility settings. Single player
  shows your own title whenever you are signed in (only you see that game). Name pass:
  a third text line and a tenth player-data column.
- Cut: no Caps-for-perks shop for the treasury (only stakes and grants),
  and wars count placement only (no head-to-head kill tracking).
- Tests: `shop-api/test/clanwars.test.js`, `tests/server/OlIdentity.test.ts`,
  `tests/zbin/wire.test.ts`.
- Backup tag `backup-pre-clanwars-20261204`.

## 2026-12-04 Historical scenarios, replays and spectating (feature batch phase 4)

- Spectating: workers now report their running public games (id, map, mode,
  players, start time) with the lobby list; the master serves them at
  `GET /api/live_games`. Matchmaking, hidden-name, trusted-only, clan-only and
  allowlist games are never listed, nor games everyone has left. A new Watch tab (Leaderboard) lists them
  with a Spectate button that opens the game's existing `?spectate` link, so
  the server seats the visitor as a spectator, not a player.
- Replays: shop-api `replays.js` keeps a `replay_index` row for each archived
  public multiplayer game (at least 60 s, same exclusions as above), filled on
  archive and backfilled once from stored records at startup, pruned with the
  records. `GET /public/replays` lists the newest 30 with the build that
  recorded each; the Watch tab opens a replay in the replay viewer through the
  game's archive link when this build recorded it, and marks older ones
  "Older version" (the engine is deterministic, and no older builds are
  served). Single player games are never listed.
- Historical scenarios: Europe 1805 (Age of Napoleon), 1914 (The Great War)
  and 1939 (The Gathering Storm), single player on the stock Europe map.
  Built in the browser with the scenario editor's own pipeline (stock map
  start, export, test-play start): each power's land is grown over land from
  the stock map's country anchors and a few cities it held that year, so
  borders are approximate. Pick a power and AI difficulty from the new
  "Historical scenarios" button on Play. Flags are ones already in
  `resources/flags`. Usual single player rewards only.
- Replay viewer fix: its processing worker got a relative asset base (no CDN
  here) and could not fetch the map, so every new-viewer replay failed with
  "Processing this game failed". It now gets the page origin.
- Main menu: a Watch strip under the tournament strip (live count, replays,
  historical scenarios).
- Cut: no curated per-tile historical borders (approximate fill instead), no
  multiplayer scenario lobbies, and the live list is per server process
  (one cluster here), refreshed every 15 s while the tab is open.
- Tests: `shop-api/test/replays.test.js`, `tests/server/OlLiveGames.test.ts`,
  `tests/client/scenario/HistoricalScenarios.test.ts`; lobby service mocks
  gained `liveGames`.
- Backup tag `backup-pre-scenarios-20261204`.

## 2026-12-04 Team war scenarios in multiplayer lobbies

- Four historical team scenarios, built in the browser on stock maps with the
  phase 4 pipeline (no new map data or art):
  - World War I: Entente vs Central Powers (`olteam1914`, Europe, 1914 borders).
  - World War II: Allies vs Axis (`olteam1939`, Europe, 1939 borders, sides as
    of 1941).
  - Middle East: The Gulf War (`olgulf1991`, stock Middle East map). Iraq with
    Kuwait, plus Yemen, Sudan and Jordan as a what-if bloc, against Saudi
    Arabia, the US-led coalition, Egypt, Syria, Turkey and the Gulf States.
    The map's anchors are its 1920s states, so a few tile seeds place the 1991
    ones and keep Iran and Israel neutral.
  - The Vietnam War (`olviet1965`, stock Southeast Asia map, with a fitted
    projection for city seeds). North Vietnam, Viet Cong, Pathet Lao and
    China against South Vietnam, US forces, Thailand, the Philippines and
    Royal Laos.
  Neutral states are free land. Borders are approximate, as in phase 4.
- Teams: the export now takes a config overlay and extra commands, and
  `set_nation` takes an optional `team` (side index, ignored outside Team
  mode, never set by editor edits). A team scenario's snapshot is a Team game
  with two teams (side 0 Red, side 1 Blue); AI nations are allied with their
  side.
- Lobby: the host picks a team war in a private lobby (new Team war panel).
  The host's browser builds the bundle once for its hash and sends
  `gameConfig.olScenario` {id, hash, AI difficulty, playable nations and
  sides}. The server caps the lobby at the playable nations, keeps it FFA in
  the lobby, and reuses `team_pick` as a nation pick (one player per nation,
  dropped when the scenario changes). At the start, picks stand, everyone else
  gets a free nation on the side with fewer humans, and the start info carries
  the scenario assignments. Each browser then builds the same bundle, checks
  its hash against the host's, and plays from the snapshot. Unpicked nations
  are AI. Works for guests and signed-in players.
- Team war games earn no XP, Caps or rating (players start as whole powers)
  and are not listed as replays (no snapshot in the record). Ranked untouched.
- The single player scenario picker lists the four team wars too (normal
  single player rewards, as with the other scenarios).
- Fix: single player scenarios no longer open on "Game paused". The resume
  pause meant for saved games also hit fresh scenario starts.
- Fix: a scenario start (single player or team war) now moves the camera to
  your nation, zoomed out to fit a whole country. It used to try before the
  first name placement, find nothing, and never try again.
- Cut: team wars are not in the public lobby rotation (each build would need
  its bundles and hashes built on the server); no World map versions.
- Tests: `tests/OlTeamScenarioExport.test.ts` (Team snapshot, sides,
  same hash twice), `tests/server/OlTeamWarLobby.test.ts`, team checks in
  `tests/client/scenario/HistoricalScenarios.test.ts`, shop-api caps and
  replays tests.
- Backup tag `backup-pre-warmaps-20261204`.

## 2026-12-09 Home screen, SEO and guest prompt (batch 5)

- Players online and next lobby: workers now report their open lobby-list
  sockets (visitors on the home screen) and their connected game clients
  (`online` on the `lobbyList` IPC message, optional so an older worker still
  works). The master sums them (`MasterLobbyService.onlineSnapshot`) and
  serves `GET /api/online` (no-store): `players`, `menu`, `inGame`, `next`
  (soonest scheduled Free For All or Teams lobby: `startsAt`, `type`,
  `gameID`) and `serverTime`. The home strip (`ol-online-strip`) polls it
  every 15 s and counts down against the server clock. The lobby feed closes
  once a player joins, so nobody is counted twice. It is a live count of
  connected browsers, not unique accounts. If the server can't be reached
  the strip says so instead of showing numbers.
- Invite friends: a gold "Invite friends" button in the strip (share sheet,
  or copies the site link), and the lobby's invite card is now a prominent
  gold-bordered card with a "Copy invite link" button (works for guests).
- Win screen: Share is a labelled gold button (a full row after a win)
  instead of a small icon.
- No fixed community match time was added (asked for suggestions only).
- SEO: served title is "OPENLINKD - Free Multiplayer Strategy .io Game"
  (`index.html` and `main.title` in `en.json`, since the client rewrites the
  title from it), og/twitter titles match, and the served HTML carries a real
  h1, a short description and links to two static pages: `/how-to-play` and
  `/faq` (`resources/public/*.html`, also at `.html`; clean routes in
  `Master.ts`), both in `sitemap.xml`. The FAQ also has FAQPage JSON-LD. Every
  fact on them was taken from the game's own text and code (80% land win bar,
  75 s lobby wait from `LOBBY_WAIT_SECONDS`, Saturday Showdown 8:00 to 10:00
  PM CT, Ranked needs a verified email, classes, buildings).
- Guest prompt: after a signed-out player wins, a small dismissible card
  "Save your progress and join the leaderboard" with Sign up and Sign in
  (opens the account page in a new tab so a running game is untouched).
  Not shown for the tutorial, replays, spectators or accounts; a dismissal
  keeps it quiet for 7 days; it hides itself after 60 s. Guests have no
  levels (they earn no XP), so there is no guest level-up moment to hook.
- Tests: `tests/server/MasterLobbyServiceOnline.test.ts`,
  `tests/client/OlOnlineStrip.test.ts`, `tests/client/OlGuestPrompt.test.ts`,
  `tests/StaticSeoPages.test.ts`, WinModal tests, worker mocks gained
  `activeClients`.
