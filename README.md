# Space Wars

Space Wars is a turn-based card battle for two to four players on the same local network. Each player commands a Planet; the last Planet standing wins.

## Table of Contents

- [About](#about)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Security](#security)
- [How to Contribute](#how-to-contribute)
- [What's Next](#whats-next)
- [License](#license)
- [Acknowledgements](#acknowledgements)
- [Author](#author)

## About

One player runs the host on their computer; everyone joins using a browser on the same LAN. Build Structures, use your Planet's abilities, trade, and attack opponents.

The documentation describes the current working tree, including unreleased changes. The package version is `0.1.0`; there is no published release documented here.

## Features

- Host-approved Lobby Seats and private reconnect codes.
- Distinct Planets, Resource/Power cards, Structures, trading, and combat.
- Inspectable cards, a visual battlefield, live battle feed, and motion controls.
- Host-local Match saves and recovery from completed-Turn checkpoints.

See the [user guide](docs/user-guide.md) for playing, the [administrator guide](docs/admin-guide.md) for hosting and recovery, the [changelog](CHANGELOG.md), and the [unreleased notes](docs/releases/unreleased.md).

## Tech Stack

Node.js 20 or newer, TypeScript, browser HTML/CSS/JavaScript, WebSockets (`ws`), and `qrcode`. The host runs TypeScript with `tsx`; saves are local JSON files.

## Architecture

The Node.js host serves the browser client and owns the Lobby and authoritative Match state. Clients communicate with it over WebSockets; the host writes recoverable checkpoints to local storage. See the [architecture decision records](docs/adr/README.md).

## Project Structure

- `src/` — host, game logic, catalog, and save storage.
- `public/` — browser interface and client.
- `test/` — automated game, host, and persistence tests.
- `docs/` — guides, architecture decisions, and release notes.
- `GLOSSARY.md` — domain vocabulary.
- `package.json` and `package-lock.json` — dependencies and scripts.

## Getting Started

Install Node.js 20 or newer and npm on the host computer, then:

```sh
git clone https://github.com/McFuzzySquirrel/space-wars.git
cd space-wars
npm ci
npm start
```

Open the host-only localhost URL printed in the terminal. To play and manage the Match from another device, open **Move host controls to another device** and scan the private QR code. Share the separate player LAN URL or QR code with other players, not the host-only link. See the [user guide](docs/user-guide.md) for the rest of the flow.

## Configuration

`PORT` selects the listening TCP port, defaults to `3000`, and must be an integer from 1 to 65535. The host listens on all IPv4 interfaces. See [configuration and operations](docs/admin-guide.md#configuration).

## Security

Play only on a trusted network. Host controls require a private token and are accessible across the LAN; Seats use private reconnect codes. Connections are unencrypted HTTP/WebSockets and saves contain sensitive Match data and codes. See the [security checklist](docs/admin-guide.md#security-and-privacy-checklist). No dedicated vulnerability-reporting process is documented; avoid posting sensitive details publicly.

## How to Contribute

Set up the repository as above, make a focused change, and run `npm run typecheck` and `npm test`. Open a pull request describing the change and its validation for maintainer review. Use the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues) to discuss bugs and proposed changes.

## What's Next

Not yet shipped: a packaged launcher and automatic LAN discovery were deferred, as were persistent accounts and player progression. See the [project issue](https://github.com/McFuzzySquirrel/space-wars/issues/1) for the current scope; these are not promises of a release.

## License

[MIT](LICENSE).

## Acknowledgements

Space Wars uses the [`ws`](https://github.com/websockets/ws), [`qrcode`](https://github.com/soldair/node-qrcode), [`tsx`](https://github.com/privatenumber/tsx), and [TypeScript](https://www.typescriptlang.org/) projects.

## Author

McFuzzySquirrel. For questions or non-sensitive bug reports, use the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues).
