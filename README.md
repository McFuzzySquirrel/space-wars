# Space Wars

>**Before you read any further**
>This game was thought of and created by my youngest son in grade school with some guidance from me - the guidance I gave him was to focus on the idea and the plan, which he did. The idea is his, the game is based on something he built on paper and which we played at home as a board game, but he always wanted to see if it could be digitised - which it is now.
>He brought in the research, the notes and the rules he made and I got him setup using [Matt Pocock's Skills](https://github.com/mattpocock/skills), which as you can be quite demanding on the questions it asks - which he diligently went through, challenged and progressed to end up with what we have here.
>**If nothing else**, this goes to show that the more you spend on your idea, the planning and the spec - the more you can achieve what you set out to do - amazing things, no matter how old or young you are.
>
>Can`t wait to see how he improves this.
>
>The showcase skill that was used to provide the screenshots and showcase reel comes from my older son and you can find that here: [sixstringbny showcase-capture](https://github.com/SixStringBny/sixstring-toolbox/tree/main/skills/showcase-capture)


Space Wars is a turn-based browser card battle for two to four players. Build and defend your planet, trade resources, and outlast the other players. Run it on a trusted local network, directly with Node.js or as a long-running Podman container.

Prefer playing at the table? Download the [print-and-play board game](tabletop/README.md), with full-art cards and planet mats, a stellar map, optional papercraft scenery and storage, and token-tracked missiles without a written log.

![Space Wars showcase](docs/showcase/space-wars.gif)

[View the screenshot gallery](docs/showcase/README.md) for invitations, four-player setup, the Turn guide and worked example, the planet-personality chronicle, desktop/mobile stellar maps, and full-art papercraft previews.

## Table of Contents

- [About](#about)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Security](#security)
- [Documentation](#documentation)
- [Development](#development)
- [How to Contribute](#how-to-contribute)
- [What's Next](#whats-next)
- [License](#license)
- [Acknowledgements](#acknowledgements)
- [Author](#author)

## About

Space Wars brings a tabletop game to a shared browser battlefield. One server keeps the rules and Match state authoritative; the Host approves human Seats and manages recovery, optionally playing alongside human and computer opponents. Human players need only a browser and a reachable player URL.

The package version is `0.1.0`. These docs describe the working tree, not a published npm release; see the [Unreleased notes](docs/releases/unreleased.md).

## Features

| Feature | What it provides |
|---|---|
| Planet battles | Four Planet abilities, Greenhouse life recovery, defensive overlays, Resource/Power cards, trading and turn-based combat with Energy costs. |
| Browser play | Desktop/mobile layouts with inspectable cards, a sticky Turn bar, personal Match results, reduced-motion controls, and opt-in music and effects. |
| Learn to play | Current rules, a scripted three-player walkthrough for browser and tabletop play, and a step-by-step in-game Turn reference. |
| Planet comms | A factual battle chronicle with distinct fictional voices for Hermes, Endor, Arak and Gem, without exposing private draws or played Power identities. |
| Stellar board | Shared Three.js command-table and viewport-filling public views with detailed Planets, shielded Structure overlays, missile routes and pan/zoom; collapsible readouts and a spectator link without taking a Seat. The public map falls back to SVG when 3D is unavailable. |
| Host controls | Approved human Seats, optional computer opponents, private reconnect codes, optional Host participation, session exit, and password-based access. |
| Reusable hosting | A globally installed, repository-sourced CLI for detached Podman operation and fresh Lobbies between games. |
| Invitations | Player URLs, QR codes and **Copy invite link** for your own messaging app. |
| Recovery | Host-local saved Matches at defined checkpoints, with explicit loading and Seat recovery. |

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20+; the container uses Node.js 22 on Debian Bookworm slim. |
| Server and CLI | TypeScript, `tsx`, Node.js HTTP APIs, `ws` WebSockets and `qrcode`. |
| Browser | HTML, CSS, JavaScript modules and locally served Three.js; no separate frontend build or runtime CDN dependency. |
| Persistence | Local JSON files; a named save volume for CLI-managed Podman containers. |
| Development | TypeScript typechecking and Node.js's built-in test runner. |

Dependency ranges are in [`package.json`](package.json); exact resolutions are in [`npm-shrinkwrap.json`](npm-shrinkwrap.json), which also ships with locally packed installations.

## Architecture

[`src/server.ts`](src/server.ts) starts the authoritative host; [`src/host.ts`](src/host.ts) serves the browser and handles Lobby connections and authorization. [`src/match.ts`](src/match.ts) validates gameplay, and [`src/saves.ts`](src/saves.ts) writes recoverable checkpoints. One server process runs one active Lobby/Match.

The optional [`space-wars` launcher](src/cli.ts) builds and manages that same application in Podman. It does not host game state itself, so closing the launcher's terminal does not stop a detached game. Browsers connect over HTTP/WS on a trusted LAN or Tailscale network, or HTTPS/WSS through an operator-managed reverse proxy. See the [architecture decisions](docs/adr/README.md).

## Project Structure

```text
src/                     Server, game rules, saves, credentials and Podman CLI
public/                  Browser interface, stellar map and styling
scripts/space-wars.js     Globally installed executable entry point
test/                    Gameplay, host, persistence and CLI tests
docs/                    Player/operator guides, ADRs, release notes and showcase
tabletop/                Standalone printable board game and editable sources
GLOSSARY.md              Canonical game vocabulary
Containerfile            Runtime image definition
npm-shrinkwrap.json      Locked dependencies for checkout and packaged builds
```

Agent/tooling configuration lives in `AGENTS.md` and `.agents/`; it is not part of the game.

## Getting Started

### Requirements

The server operator needs Node.js 20+ and npm. Podman hosting additionally needs Podman with a running engine; macOS/Windows users must initialize/start a Podman machine. Each player needs a browser and access to the advertised URL. See [platform prerequisites](docs/admin-guide.md#prerequisites).

### Installation

```sh
git clone https://github.com/McFuzzySquirrel/space-wars.git
cd space-wars
npm ci
```

For an existing checkout, run `npm ci` there. Git worktrees have separate files, so run the game from the worktree containing the changes you want to play.

### Direct Node hosting

```sh
npm start
```

Open the private host-only URL printed in the terminal. Share the separate player URL or QR code, approve Seats, optionally add computer opponents, then start with two to four players. Keep the terminal running; Ctrl+C stops the server. The [player guide](docs/user-guide.md) covers gameplay and reconnecting.

Use **Copy spectator link** for viewers who only want to watch. The `/?view=spectator` entry opens the public map without restoring saved Seat or Host access; **Return to Lobby** explicitly returns to the normal player flow.

> [!WARNING]
> Play on a trusted network. Connections are unencrypted. Keep the host-only link and reconnect codes private.

### Long-running Podman hosting

From the installed checkout above, install the CLI globally on this computer; no npm registry publication is needed:

```sh
npm install --global .
space-wars setup --address 192.168.1.10 --port 3000 --bind 0.0.0.0
space-wars status
```

Replace the example IP with this computer's reachable address, or run `space-wars setup` to be prompted. Setup builds the application, requires a hidden host password, and leaves the server running after the terminal closes. Use a user-writable npm global installation location.

For a Tailscale network, see the [tailnet setup example](docs/admin-guide.md#tailscale-tailnet).

Open the printed player URL and unlock **Host controls**. Use **Copy invite link** for player invitations. Later, reopen the same URL to continue, or select **New game / return to Lobby** while preserving previous saves.

Use `space-wars stop`, `space-wars start`, and `space-wars logs` to manage the container. A restart requires explicitly loading a saved Match; it does not restore unfinished-Turn progress. The [administrator guide](docs/admin-guide.md#podman) covers custom names, save-volume backups, password recovery and image upgrades.

## Configuration

| Node setting | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Server port, an integer from 1 through 65535. |
| `SPACE_WARS_URL` | Detected LAN IPv4 URLs | Advertised HTTP/HTTPS origin; no credentials, path, query or fragment. |
| `SPACE_WARS_HOST_PASSWORD_FILE` | Unset | File containing the password verifier; CLI setup manages this as a Podman secret. |

For CLI-managed containers, use `--port` for the published port, `--bind` for the local IP, and either `--address` or `--url` for invitations. Defaults and all options are in `space-wars --help` and the [configuration guide](docs/admin-guide.md#install-and-set-up).

GitHub Pages cannot run the authoritative host or serve the current frontend independently. An existing same-machine HTTPS proxy can use `space-wars setup --url https://game.example.com --port 3000 --bind 127.0.0.1`; configure DNS, TLS and WebSocket forwarding separately as described in [HTTPS reverse proxy](docs/admin-guide.md#https-reverse-proxy).

## Security

Host passwords and private host links grant administrative control; reconnect codes grant access to individual Seats. Keep all of them out of invitations, screenshots and public reports. CLI setup stores a salted password verifier in a Podman secret; private host links remain valid bearer credentials even when password login is enabled.

Direct HTTP is for a trusted LAN or traffic protected between devices on a tailnet. For public access, use an operator-managed HTTPS reverse proxy and restrict access to your intended group; a password alone does not make this a hardened public service. Review [identity and TLS](docs/admin-guide.md#identity-secrets-and-tls) and the [security checklist](docs/admin-guide.md#security-and-privacy-checklist).

Report non-sensitive bugs through the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues). For vulnerabilities, use GitHub's private vulnerability reporting if enabled; otherwise arrange a private channel with the maintainer before sending sensitive details. Never post credentials or exploit details in public issues.

## Documentation

- [Player guide](docs/user-guide.md) — joining, completing Turns, a [worked battle](docs/user-guide.md#play-by-play-a-three-player-battle), and reconnecting.
- [Current game rules](docs/game-rules.md) — timing, costs, actions, combat and victory.
- [Administrator guide](docs/admin-guide.md) — hosting, configuration, privacy, and recovery.
- [Domain glossary](GLOSSARY.md) and [architecture decisions](docs/adr/README.md).
- [Changelog](CHANGELOG.md) and [Unreleased notes](docs/releases/unreleased.md).

## Development

The Node.js host owns the match state and serves the browser client over the local network. Run the existing checks with:

```sh
npm test
npm run typecheck
```

There is no separate application build or configured lint/documentation-check script. Exclude generated `node_modules/`, packaged archives and rendered showcase captures from hand-edited source documentation; their source/configuration files remain authoritative.

## How to Contribute

Use the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues) to discuss gameplay or hosting changes. Follow [Getting Started](#getting-started), keep Match rules and authorization on the server, and add focused tests for changed behavior. Run the [development checks](#development) and update the affected guides and Unreleased entries in the same change.

Open a pull request explaining the change, its player/operator impact, and the checks performed. Use the [glossary](GLOSSARY.md) for game terms and consult [ADRs](docs/adr/README.md) before changing architecture.

## What's Next

Not shipped: automatic LAN discovery, persistent accounts, multiple simultaneous game rooms, exact incomplete-Turn recovery after a server restart, and automatic DNS/TLS/router setup. These are boundaries, not release commitments; discuss priorities in the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues). Current limitations are recorded in the [Unreleased notes](docs/releases/unreleased.md#known-limitations).

## License

Space Wars is available under the [MIT License](LICENSE).

## Acknowledgements

The family story and skill credits above describe where the game and showcase came from. The implementation uses the Node.js ecosystem, TypeScript, `tsx`, `ws` and `qrcode`; container hosting uses Podman.

## Author

Maintained by [McFuzzySquirrel](https://github.com/McFuzzySquirrel). Use the repository's [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues) for non-sensitive questions and bug reports.
