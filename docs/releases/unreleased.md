# Space Wars — Unreleased

**Release date:** Not released. The current package version is `0.1.0`; it is not presented here as a published release.

## Summary

The current working tree provides a host-authoritative browser card battle with Match recovery, a stellar map and reusable Podman hosting. It may differ from the repository's published branch; no npm registry release or hosted game service is asserted.

## Highlights

- Learn complete Turns through a scripted three-player battle, with separate browser controls and tabletop instructions, and consult the refreshed [current rules](../game-rules.md).
- Build optional papercraft scenery and storage around full-art A4 pieces; tagged directional missiles need no written flight log.
- Read confirmed events followed by distinct fictional comms from Hermes, Endor, Arak and Gem. Private draws and played Power identities remain concealed.
- A separate A4 [print-and-play kit](../../tabletop/README.md) provides a stellar-map board, illustrated cards, planet mats, paper props and tabletop rules.
- The shared supply has four of each Structure design; select cards, players and sites to compose trades.
- Two to four players occupy Seats and select distinct Planets; the Host approves human join requests.
- The Host can add basic computer opponents to open Seats; players see a personal loss on elimination and a final win, loss or draw presentation.
- Exit a session, release a Lobby Seat, or leave/forfeit a Match; the Host can sign out without stopping the server or occupying a Seat.
- Build, trade, and battle with inspectable cards, Planet abilities, and a story-driven public battle chronicle that survives reconnects.
- Find the hand directly beneath the player/Turn readout, see shields around covered Structures, and follow more narrative public Chronicle entries.
- Start with 5 credits and gain 2 per ordinary Turn (Gem gains 1); a new Greenhouse heals at a Crystal cost, while defensive Structures can cover and protect existing installations.
- Pay 1 Energy for every weapon launch; repeat Attack Missiles also consume half their printed Resource recipe, rounded up. Endor and Arak Structure surcharges are increased.
- Consult the expanded in-game guide for Planet ability timing, effects, and credit-price examples.
- Enable optional background music and confirmed-event sounds with independent volume controls.
- Recover interrupted music with **Resume music** without resetting volumes; unexpected media ends restart while audio remains enabled.
- Use a live Three.js stellar board on the command table, with planet inspection, Structure/Defense readouts, missile paths and pan/zoom controls; existing game actions stay in the accessible DOM.
- Share a direct spectator link that leaves saved Seat/Host credentials unused, watch the same Three.js board publicly, and return explicitly to the Lobby.
- Use a battlefield-first command table with an illustrated hand, adjacent actions/Planet sites, confirmed-event feedback and unnumbered chronicles.
- Follow a prominent next-action prompt above the battlefield, with mobile controls surfaced before the large board.
- Keep End Turn visible in a sticky top Turn bar with legal-state explanations; optional trades do not block ending.
- Fill the spectator browser viewport with tabletop visuals and one collapsible Planet/Player/flight/chronicle readout at a time; no native fullscreen or orientation lock is requested.
- Watch the public stellar map with a clear inspected-Planet readout, active-Turn labels, installation/defense readouts and missile routes; ending a Turn opens the map after the server confirms the advance.
- Recover host-local Matches from completed-Turn checkpoints and reconnect to existing Seats.
- Move Host controls and the Host Seat to another device using a private LAN link or QR code.
- Install the global `space-wars` CLI from the repository, configure Podman hosting, and manage it without manual build/run commands.
- Unlock Host controls with a password from the ordinary game URL, copy a clean player invitation, and return everyone to a fresh Lobby while preserving saves.

## Compatibility and Prerequisites

The tabletop redesign keeps the same gameplay and 148-card set. Use the new missile/target/modifier markers and updated rules together; optional scenery does not affect range. Finished pieces have full-edge artwork but retain printer-safe sheet margins and trim marks, so ordinary A4 printing at 100% is supported without borderless printing. Printed credit balances and hidden card faces still need covers or opaque backs.

Direct hosting and the local CLI require Node.js 20+ and npm. Container hosting also requires a running Podman engine; the image supplies Node.js 22. macOS/Windows need a running Podman machine. Players use browsers that can reach the game URL, directly on a trusted LAN, over a connected tailnet, or through the operator's HTTPS reverse proxy. The game host serves Three.js locally, so the 3D board does not require a runtime CDN connection.

Windows, macOS and Linux are project targets, not a claim that every platform/browser combination has been validated. The current CLI setup is interactive and requires a user-chosen 12-256-character password; private-link-only `npm start` hosting remains available.

## Installation or Upgrade

Follow [Getting Started](../../README.md#getting-started). Install the CLI from a checkout with `npm install --global .`, then use `space-wars setup`; do not assume there is a published registry package. `npm-shrinkwrap.json` replaces `package-lock.json` so packaged installations include exact dependency resolutions. `npm ci` still installs checkout dependencies.

Before upgrading, back up the [correct save directory or named volume](../admin-guide.md#storage-and-backups). **`space-wars start` reuses an existing image/container; it does not deploy updated source.** Follow the [upgrade and rollback procedure](../admin-guide.md#upgrades-and-rollback) to rebuild while preserving the save volume. Cross-version save compatibility is not guaranteed.

Older versions may reject saved Matches started without a Host player or with computer Seats, including while listing saves. They may also be unable to resume computer play. Keep a compatible pre-upgrade backup for rollback.

Resuming a pre-upgrade Match adds two available copies of each existing Structure design; a design absent from an older save starts with four. New checkpoints retain the expanded supply. Rolling back may preserve that larger supply, so restore a pre-upgrade backup if the old rules are required.

The background-music compatibility fix requires the updated server; rebuild an existing container image and reload browser pages after upgrading.

## Known Limitations

- The print-and-play kit has not yet been physically printed or playtested.
- The built-in server has no TLS; use a trusted LAN, connections protected between Tailscale devices, or an HTTPS proxy.
- A running Match depends on the host; incomplete-Turn gameplay is lost on recovery.
- Computer players use a basic strategy, decline Trades, and do not replace disconnected humans.
- The public chronicle stays in host memory until another Match starts, a save is loaded, or the server stops. Loaded Matches start an incomplete chronicle; private draws and trade details are not included. Past animations are not replayed.
- Audio is off until enabled by a player. Music is served locally by the game host; browsers without Web Audio support can still play music but not synthesized effects.
- Browser/OS audio interruptions may require a fresh tap on **Resume music**. The reported prolonged visible-page music stop on iOS/Android has not been reproduced on physical devices; desktop native-loop checks do not establish a mobile root cause.
- The 3D board requires browser WebGL. If WebGL cannot initialize, command-table inspection/actions remain available; the public view falls back to its interactive SVG map.
- One server runs one active Lobby/Match; it is not a multi-room service. Returning to a fresh Lobby preserves existing checkpoints, automatically gives the Host a new Seat, and requires other players to request new Seats.
- Automatic LAN discovery, persistent accounts, and progression are not included. The CLI is installed from the repository; no npm registry release is asserted.
- Public HTTPS requires an externally configured reverse proxy with WebSocket support; the CLI does not configure DNS, TLS or routers.

## Validation

The player-guide battle is covered by an exact-state Match test using normal Main-action and Turn-end APIs. Focused chronicle tests cover all four voices, unchanged outcome reporting, hidden-Power/draw privacy and matching live/history event ordinals, including history viewed from the Lobby. Firefox opened/closed the in-game guide at 1280px and 390px with its example expanded and no horizontal overflow. The redesigned kit has 17 card pages, 6 component pages, 21 prop pages, 7 rule pages and 4 board tiles; generators, A4 geometry, quantities, text bounds and representative renders were checked. Physical tag readability, paper opacity, model stability, tray capacity and family playtesting remain unverified.

The earlier expanded supply and trade changes passed the project test suite and TypeScript checking. A live Chromium Match exercised duplicate-card and credit selection and trade submission; simulated Match state exercised changing Structure sites. A 390px embedded layout showed no horizontal overflow. That earlier kit contained 17 card pages, 7 component pages and 5 rules pages. Physical printing, tabletop playtesting and screen-reader testing remain unverified.

The gameplay-presentation and computer-opponent changes passed 120 tests and TypeScript checking. Browser checks exercised the Host's computer-Seat control, an automated opponent's turns, hand placement, elimination and final-result screens, and the 3D overlay's creation and removal. Physical mobile devices, assistive technologies, and audible result playback remain unverified.

The earlier game-update changes passed all 99 tests and `npm run typecheck`. Chrome screenshots checked the Lobby at 1280x800 and 390x844, but did not capture a live Match at mobile width. Static Impeccable detection reported one existing one-sided chronicle border in `public/style.css`; its URL-rendering scan could not run because Puppeteer is not installed.

The refreshed showcase contains 21 screenshots from isolated seeded Hosts, covering four-player setup, the Turn guide and worked example, all four planetary voices, desktop/mobile stellar boards, spectator readouts and actual print-and-play previews. The GIF is about 37 seconds and the WebM about 36 seconds; both play at 1.7x capture speed. The recorded flow completes a real Main action and Turn advance. Screenshots, motion frames, the gallery and local links were reviewed; papercraft previews are not photographs or evidence of physical assembly.

The music/Turn/immersive-view pass passed 95 tests, TypeScript checks and browser-module syntax checks. Focused cases cover interruption/resume, unexpected media ends, blocked playback, stale startup completions and End Turn prerequisites. Firefox checks exercised a real authoritative Turn advance, sticky control/focus, spectator credential bypass, single-panel Close/Escape behavior, desktop/500px/320px/landscape framing, selection, pan/zoom and interactive SVG fallback. Actual music crossed three native loop boundaries while the page stayed visible and recovered after a deliberate pause using the client Resume control. This did not reproduce the reported prolonged iOS/Android stop; physical mobile playback and screen-reader behavior remain unverified.

The inspected-Planet readout and active-Player labels were checked with focused stellar-map tests and TypeScript checking. Browser and assistive-technology testing for these changes remains unverified.

The command-table board's Match-to-planet readouts and locally served Three.js modules are covered by focused tests. Firefox browser checks at desktop and 500px viewports covered WebGL rendering, planet selection, live Turn/readout changes, zoom, drag-to-pan and the no-WebGL fallback. Screen-reader and other assistive-technology behavior remain unverified.

The broadcast/command-table refresh adds tests for sanitized spectator links, locally served spectator entry/modules and completed-Match Turn labels. Firefox checks exercised saved-credential bypass, explicit Lobby return, synchronized public inspection, actual Power/draw/Turn actions, public Power-identity concealment, spectator exit/re-entry, SVG fallback, reduced motion, persistent-flight cleanup, winner/waiting states, manual link-copy fallback, unnumbered chronicles and a 500px command-table layout. Full screen-reader testing, narrower physical devices and prolonged animation performance remain unverified.

The tabletop PDFs were checked for A4 page size, card quantities and text bounds, and representative game scenarios were compared with the game model. Physical printing and a tabletop playtest remain unverified.

Local validation on 2026-12-11 covered audio and host tests, TypeScript checking, byte-range responses and enabling music in a Chromium browser. Audible playback, the reporting user's browser and a full multiplayer audio session have not been independently verified.

Chronicle validation covered public-event privacy, reconnects, Match completion, Lobby retention, clearing for a new Match and incomplete saved-Match histories. A Chromium browser displayed the previous chronicle after a refresh; cross-browser accessibility and long-Match performance have not been independently verified.

Session-exit validation covered Lobby Seat release, Match leave and forfeiture, Host Seat rejoining, and loading a Match without a Host player. Chromium checks exercised Host sign-out and rejoin, temporary Match leave, and guest forfeiture; other browsers remain unverified.

Earlier hosting validation covered CLI packaging/global installation from a local archive and a real Linux Podman image build and container lifecycle. The container exercise covered password login, Match creation, a fresh Lobby, stop/start and volume-backed saved-Match loading; it predates the audio changes.

Browser checks covered password login, tab refresh, invitation copying and its manual fallback, and new-game cancellation/confirmation. Native macOS/Windows hosting, a public HTTPS proxy deployment, prolonged uptime and cross-version save migration have not been verified. HTTPS origin handling is covered by local host tests, not an external deployment claim.

A user reported successful HTTP access over their Tailscale network using the CLI and an all-interface bind; the specific Tailscale-IP bind example and other network and platform configurations have not been independently verified.

## Security and Privacy

Host passwords and private links grant full Host control; reconnect codes grant access to individual Seats. Signing out clears local access but does not revoke copied links, tokens or passwords. Password setup uses a salted verifier in a Podman secret, but existing private links remain bearer credentials that bypass the password prompt. Saves contain Match data and Seat codes. Direct HTTP exposes credentials on unprotected network paths; see the [Tailscale example](../admin-guide.md#tailscale-tailnet) and [security checklist](../admin-guide.md#security-and-privacy-checklist). See also the [Host-control decision](../adr/0004-optional-host-seat.md).

## Documentation

- [User guide](../user-guide.md)
- [Administrator guide](../admin-guide.md)
- [Architecture decisions](../adr/README.md)
- [Changelog](../../CHANGELOG.md)
- [README](../../README.md)
