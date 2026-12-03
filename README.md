<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="resources/images/OpenlinkdLogo.svg">
    <source media="(prefers-color-scheme: light)" srcset="resources/images/OpenlinkdLogoDark.svg">
    <img src="resources/images/OpenlinkdLogoDark.svg" alt="OPENLINKD logo" width="300">
  </picture>
</p>

# OPENLINKD

[OPENLINKD](https://openlinkd.com) is an online real-time strategy game focused on territorial control and alliance building. Players compete to expand their territory, build structures, and form strategic alliances on maps based on real-world geography.

OPENLINKD is a modified fork of [OpenFront](https://github.com/openfrontio/OpenFrontIO). OpenFront itself is a fork/rewrite of WarFront.io. Credit to https://github.com/WarFrontIO.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)

Play at https://openlinkd.com.

## Modification notice (AGPL section 5a)

This repository is a modified version of OpenFront. Modifications for OPENLINKD began on 2026-11-27. A running log is in [CHANGES.md](CHANGES.md).

In summary, OPENLINKD adds or changes:

- Branding, site name, and original logo, favicon, icons, and key art
- Account sign-in with email, username and password, plus magic links
- A self-hosted store with Plutonium, cosmetics, and a Supporter subscription
- Player classes (free to choose; not sold)
- Ranked FFA, player levels and XP, and Caps earned by playing
- A weekly rule for public FFA lobbies, and daily and weekly challenges that pay Caps
- Additional chats, team color pick in team lobbies, and related lobby rules
- Replacement of upstream proprietary music and the start alert with CC0 and original audio (see [CREDITS.md](CREDITS.md))

The public site is this fork, not official OpenFront, and is not endorsed by OpenFront.

## Source of the running site (AGPL section 13)

The source of the version running at https://openlinkd.com is this repository: https://github.com/FATWOODY/OpenLinkd. The footer Source link on the site points to the exact git commit that build was made from (`https://github.com/FATWOODY/OpenLinkd/tree/<GIT_COMMIT>`).

Shop API, Dockerfiles, nginx config, and the Docker Compose files used to build and run the game and shop are in this repository. Secrets and `.env` are not. A snapshot of the OPENLINKD legal-page HTML served at https://legal.openlinkd.com/openlinkd/ is in [legal-pages/openlinkd/](legal-pages/openlinkd/).

## License

OPENLINKD (and the OpenFront source it is based on) is licensed under the **GNU Affero General Public License v3.0**.

Current copyright notices appear in the footer and on the loading screen as:

- "© OpenFront™ and Contributors · © 2026 OPENLINKD"

Modified versions must preserve the OpenFront notice in reasonably visible locations, as required by the additional terms in [LICENSE](LICENSE).

See the [LICENSE](LICENSE) for complete requirements.

For asset licensing, see [LICENSE-ASSETS](LICENSE-ASSETS).
For license history, see [LICENSING.md](LICENSING.md).
For credits, including OPENLINKD replacement audio and brand art, see [CREDITS.md](CREDITS.md).

Assets under `/resources` are generally licensed under Creative Commons BY-SA 4.0, with attribution "OpenFront" or "OpenFront Inc.", as described in LICENSE-ASSETS. Files listed in CREDITS.md under "OPENLINKD replacement assets" keep the licenses shown there: CC0 1.0 for the replacement music and start alert, and SIL Open Font License 1.1 for Barlow and Barlow Condensed, which is used to generate the original OPENLINKD logo, favicon, icons, and key art. Upstream's `/proprietary` directory is not in this tree.

## Features

- **Real-time strategy gameplay**: Expand your territory and engage in strategic battles
- **Alliance system**: Form alliances with other players for mutual defense
- **Multiple maps**: Play across various geographical regions
- **Resource management**: Balance expansion with defense
- **Cross-platform**: Play in any modern web browser
- **Player classes**: Choose a class with its own perks; all classes are free
- **Accounts and store**: Sign in, buy cosmetic items with Plutonium, optional Supporter subscription
- **Ranked, levels, and Caps**: Ranked FFA, XP levels, and Caps earned by playing
- **Chats and team colors**: Additional in-game chats, and team color pick in team lobbies

## Prerequisites

- [Node.js](https://nodejs.org/) v24.15.0 or newer, in the Node 24 release line (see `engines` in package.json: `>=24.15.0 <25`). This repository has no `.nvmrc`.
- [npm](https://www.npmjs.com/) v12.1.0 or newer, in the npm 12 release line (`>=12.1.0 <13`)
- A modern web browser (Chrome, Firefox, Edge, etc.)

Node.js may bundle an older npm version. Upgrade it before installing project dependencies:

```bash
npm install --global --ignore-scripts npm@12.1.0
```

## Installation

1. **Clone the repository**

   ```bash
   git clone https://github.com/FATWOODY/OpenLinkd.git
   cd OpenLinkd
   ```

2. **Install dependencies**

   ```bash
   npm run inst
   ```

   Do not use `npm install` or `npm i` for project dependencies. Use `npm run inst`; it runs the safer `npm ci --ignore-scripts` to install exactly the versions in `package-lock.json` without running lifecycle scripts.

   `.npmrc` is set to `engine-strict=true`, `ignore-scripts=true`, `min-release-age=7`, and it rejects dependency sources from Git, remote URLs, and local tarballs (`allow-git=none`, `allow-remote=none`, `allow-file=none`). Wait until a new release is at least seven days old before updating it.

## Running the game locally

### Development mode

Run both the client and the server in development mode with live reloading:

```bash
npm run dev
```

This starts the Vite dev server for the client and the game server with development settings (`GAME_ENV=dev`). Vite opens the game in your default browser. To disable that, set `SKIP_BROWSER_OPEN=true`.

### Client only

```bash
npm run start:client
```

### Server only

```bash
npm run start:server-dev
```

## Self-hosting

The live site is built from this repository with Docker Compose. Copy [example.env](example.env) to `.env` and fill in your own values. `.env` is not included in the repository and must not be committed.

```bash
docker compose -f compose.yaml -f compose.shop.yaml build
docker compose -f compose.yaml -f compose.shop.yaml up -d
```

`compose.yaml` builds the game image (nginx plus game workers) from the repo Dockerfile. `compose.shop.yaml` adds the shop API from `shop-api/`. The shop stores data in a Docker volume. No secrets are stored in the compose files.

## Development tools

- **Format code**: `npm run format` (oxfmt)
- **Lint code**: `npm run lint` (Oxlint)
- **Lint and fix**: `npm run lint:fix`
- **Test**: `npm test` (Vitest)

## Project structure

- `/src/client` - Frontend game client
- `/src/server` - Backend game server
- `/packages/engine` - Deterministic game simulation (`@openfront/engine`)
- `/packages/engine-api` - The engine's contract: types, schemas, game updates and the worker protocol (`@openfront/engine-api`)
- `/packages/engine-lib` - Engine code also used outside the engine: map grid, rules, helpers (`@openfront/engine-lib`)
- `/packages/shared` - Code shared by client and server: wire schemas, env, asset URLs (`@openfront/shared`)
- `/packages/zbin` - Compact binary wire format for zod schemas (self-contained, zod-only)
- `/resources` - Static assets (images, maps, sounds, translations, and public files)
- `/shop-api` - Self-hosted account, shop, and related API
- `/tests` - Unit, integration, and simulation tests
- `/scripts` - Build and helper scripts
- `/map-generator` - Map generation tool
- `/brand` - Scripts that generate the OPENLINKD logo and related art
- `/compose.yaml`, `/compose.shop.yaml` - Docker Compose files for the game and shop
- `/legal-pages/openlinkd` - Snapshot of the OPENLINKD legal-page HTML

## Contributing

Bug reports and pull requests for OPENLINKD are welcome at https://github.com/FATWOODY/OpenLinkd.

[CONTRIBUTING.md](CONTRIBUTING.md) is the upstream OpenFront contributing guide (workflow, coding standards, tests, and translations). It still describes OpenFront's own governance, Discord, Crowdin, and approved-issue process, which this fork does not use. For changes to this repository, open an issue or pull request here rather than on openfrontio/OpenFrontIO, unless you intend to contribute upstream.
