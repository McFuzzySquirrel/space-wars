# Space Wars

>**Before you read any further**
>This game was thought of and created by my youngest son in grade school with some guidance from me - the guidance I gave him was to focus on the idea and the plan, which he did. The idea is his, the game is based on something he built on paper and which we played at home as a board game, but he always wanted to see if it could be digitised - which it is now.
>He brought in the research, the notes and the rules he made and I got him setup using [Matt Pocock's Skills](https://github.com/mattpocock/skills), which as you can be quite demanding on the questions it asks - which he diligently went through, challenged and progressed to end up with what we have here.
>**If nothing else**, this goes to show that the more you spend on your idea, the planning and the spec - the more you can achieve what you set out to do - amazing things, no matter how old or young you are.
>
>Can`t wait to see how he improves this.
>
>The showcase skill that was used to provide the screenshots and showcase reel comes from my older son and you can find that here: [sixstringbny showcase-capture](https://github.com/SixStringBny/sixstring-toolbox/tree/main/skills/showcase-capture)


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

### Run with Podman

With Podman installed, build once and run the host (replace the example address with this computer's LAN IP):

```sh
podman build -t space-wars -f Containerfile .
podman run --name space-wars -p 3000:3000 \
  -e SPACE_WARS_URL=http://192.168.1.10:3000 \
  -v space-wars-saves:/home/node/.space-wars/saves space-wars
```

Open the private localhost link printed in the terminal; share the separate LAN URL. Stop with Ctrl+C, and start again with `podman start -a space-wars`. The named volume preserves saves. See the [administrator guide](docs/admin-guide.md#podman) for ports, permissions and recovery.

## Features

- Four planets with different abilities and an illustrated battlefield.
- A live stellar map with missile trajectories and public Planet/Player readouts, available without taking a seat.
- Resource and power cards, structures, trading, and turn-based combat.
- Automatic resource selection for building and clear affordability indicators.
- Host-approved seats, reconnect codes, and saved matches at completed-turn checkpoints.
- Browser-based play on desktop and mobile, with animation and reduced-motion controls.

GitHub Pages can serve static files, but it cannot run the authoritative host. A future Pages frontend would also require a reachable HTTPS/WSS host and frontend changes; the current trusted-LAN HTTP host is not suitable for direct internet exposure.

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
