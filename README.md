# Space Wars

Space Wars is a turn-based card battle for two to four players on the same local network. Build and defend your planet, trade resources, and outlast the other players.

![Space Wars showcase](docs/showcase/space-wars.gif)

[View the screenshot gallery](docs/showcase/README.md) for the lobby, planet selection, command table, battlefield, and mobile layouts.

## Getting Started

### Requirements

The host needs Node.js 20 or newer and npm. Each player needs a browser and a connection to the host's local network.

### Installation

```sh
git clone https://github.com/McFuzzySquirrel/space-wars.git
cd space-wars
npm ci
```

For an existing checkout, run `npm ci` there. Git worktrees have separate files, so run the game from the worktree containing the changes you want to play.

### Configuration

The optional `PORT` environment variable selects the listening port; it defaults to `3000` and must be an integer from 1 to 65535.

### Start a game

```sh
npm start
```

Open the private host-only URL printed in the terminal. Share the separate player LAN URL or QR code with the other players. Once two to four players have joined and the host has approved their seats, start the match and choose planets. Use **How to play** in the lobby or match for the rules and controls.

> [!WARNING]
> Play on a trusted network. Connections are unencrypted. Keep the host-only link and reconnect codes private.

## Features

- Four planets with different abilities and an illustrated battlefield.
- Resource and power cards, structures, trading, and turn-based combat.
- Automatic resource selection for building and clear affordability indicators.
- Host-approved seats, reconnect codes, and saved matches at completed-turn checkpoints.
- Browser-based play on desktop and mobile, with animation and reduced-motion controls.

## Documentation

- [Player guide](docs/user-guide.md) — joining, playing, and reconnecting.
- [Administrator guide](docs/admin-guide.md) — hosting, configuration, privacy, and recovery.
- [Domain glossary](GLOSSARY.md) and [architecture decisions](docs/adr/README.md).

## Development

The Node.js host owns the match state and serves the browser client over the local network. Run the existing checks with:

```sh
npm test
npm run typecheck
```
