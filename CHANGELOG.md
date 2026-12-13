# Changelog

Notable changes are recorded using the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format. The entries below describe the current working tree, not a published release. The package version is `0.1.0`.

## [Unreleased]

### Added

- Scripted three-player walkthroughs for browser and tabletop play, plus beginner-friendly papercraft rockets, planets, buildings, shields, explosions and storage.
- Distinct fictional planetary comms in the battle chronicle, with deterministic live/history wording and factual outcomes kept first.
- Optional Host-controlled computer opponents and personal win, loss, and draw screens with opt-in sound effects.
- Shareable read-only spectator entry that bypasses saved Seat and Host authentication, with explicit return to the Lobby.

- Session exit with Lobby Seat release, temporary Match leave or permanent forfeiture, and local Host sign-out without stopping the server.
- Standalone A4 print-and-play game with a stellar-map board, illustrated cards, planet mats, paper props and tabletop rules.
- Repository-installed global `space-wars` CLI for Podman setup, configurable addresses/ports, detached operation, named saves, and lifecycle commands.
- Password-based Host controls at the ordinary player URL, clean invite-link copying, and confirmed return to a fresh Lobby without restarting the server or deleting saves.
- HTTPS advertised origins for operator-managed reverse proxies; direct HTTP requires a trusted or protected network path.
- Local, host-authoritative LAN play for two to four browser clients, with Host-approved Seats and private reconnect codes.
- Planet selection and abilities, Resource/Power and credit decks, Structures, trades, combat, and Match resolution.
- Greenhouse life recovery, defensive Structure overlays, and Energy-paid weapon launches with reduced repeat-missile costs.
- Host-local saves, completed-Turn checkpoints, explicit loading, and Seat recovery.
- Private LAN host-control links and QR codes for managing the Match from another device.
- Public stellar map with installation/defense readouts, missile routes, and automatic viewing after an authoritative Turn advance.
- Live Three.js command-table board with planet inspection, installed Structures and defenses, missile routes, and pan/zoom controls; existing DOM action controls remain authoritative.
- A visual Lobby and battlefield, inspectable cards, contextual actions, live battle events, tips, and animation controls.
- Opt-in background music, confirmed-event sound effects, and local music/effects volume controls.
- User and administrator guides and architecture decision records.

### Changed

- Replaced the obsolete rules draft with current rules and expanded the in-game Turn checklist and worked example.
- Refreshed full-art tabletop pieces for printer-safe A4 layouts; directional tagged missiles replace the written flight log without changing strike timing or targets.
- Shared Structure supply increases to four of each design, including in resumed Matches; printable cards use the browser game's artwork.
- Trade offers use selections for cards, players and Structure sites instead of typed names and site numbers.
- The hand appears beneath player stats; covered Structures display a shield, and existing public Battle Chronicle events have more narrative descriptions.
- Public map fills the browser viewport with collapsible Planet, Player, flight and chronicle readouts while retaining tabletop visuals and the SVG fallback.
- End Turn moves into a sticky top Turn bar, with explanations for disabled states and no restriction on optional trades.
- Public broadcast map uses the shared Three.js tabletop board with synchronized inspection, Turn-following telemetry and an SVG fallback.
- Battlefield-first command table with compact Turn/resource status, adjacent Planet sites/actions and illustrated Resource/Power cards; confirmed build, Power and strike events have brief visual feedback.
- Action-first command controls that keep the current step prominent and move ahead of the battlefield on narrow screens.
- Removed visible numbering from all battle chronicles while retaining newest-first history and Turn-order numbering.

- The stellar map clearly identifies the inspected Planet and exposes the active Turn in Planet labels, including to screen readers.
- The Host can release its Lobby Seat and administer a Match without occupying a player slot.
- Replaced the short live battle feed with a story-driven public chronicle available throughout the Match and in the Lobby afterward, including after reconnecting.
- Expanded the in-game How to play guide with Planet ability effects, timing, and pricing examples.
- Reduced the starting credit balance and ordinary Turn income; updated Endor and Arak Structure credit surcharges.
- Refreshed the showcase with four-player setup, Turn guidance, a worked example, planetary comms, desktop/mobile stellar readouts and full-art papercraft previews.
- Dependency locking uses `npm-shrinkwrap.json` instead of `package-lock.json` so the locally packed CLI includes the lockfile needed to build its image.
- Hosting documentation distinguishes live reconnects from checkpoint recovery, direct Node saves from Podman volumes, and container starts from image upgrades.
- Interactive setup and hosting documentation include a Tailscale tailnet example and explain interface exposure.

### Fixed

- Report interrupted/buffering music and offer explicit Resume music; restart unexpected media ends and prevent delayed playback from reviving disabled audio.
- Serve byte ranges for background music so browsers that require partial media requests can play it.
- Startup host links respect the configured HTTP/HTTPS origin and public port instead of assuming a localhost HTTP endpoint.

See the [Unreleased notes](docs/releases/unreleased.md) for compatibility, validation boundaries and known limitations.
