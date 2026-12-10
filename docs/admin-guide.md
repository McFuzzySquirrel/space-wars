# Administrator Guide

## Responsibilities and Architecture

The Host runs the local Node.js server, approves Seats, manages reconnect codes, and controls Match recovery. Browser clients connect over the LAN; game state is authoritative on the host. The server serves the interface and a WebSocket endpoint at `/lobby`.

## Prerequisites

Install Node.js 20 or newer and npm. The host and player devices need a reachable shared network. An internet connection is needed to obtain the repository and dependencies; normal play does not require one after installation.

## Installation

From a checkout, run:

```sh
npm ci
npm start
```

Open the host-only localhost URL printed by the server on the host machine. To use Host controls and the Host Seat on another device, open **Move host controls to another device** and scan its private QR code or open its link on that device. The host computer must continue running. Invite players with the separate LAN URL or QR code displayed in the Lobby. Stop the host with Ctrl+C; connected players are notified on a graceful shutdown.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `PORT` | `3000` | Integer TCP port from 1 through 65535. |
| `SPACE_WARS_URL` | Automatic LAN addresses | Optional reachable HTTP origin used for player and private host links; useful with container port mapping. |

For example, in a POSIX shell use `PORT=3001 npm start`; in PowerShell use `$env:PORT = "3001"; npm start`. The standard entry point binds `0.0.0.0`. It advertises non-internal IPv4 addresses, or localhost if none are found. Choose an address reachable from the players' devices.

Saves default to `~/.space-wars/saves` in the host user's home directory. The standard CLI does not expose a save-directory setting.

## Podman

Install Podman and build the image from the repository root. Building downloads the base image and dependencies; the resulting image can be used without internet access.

```sh
podman build -t space-wars -f Containerfile .
podman run --name space-wars -p 3000:3000 \
  -e SPACE_WARS_URL=http://192.168.1.10:3000 \
  -v space-wars-saves:/home/node/.space-wars/saves space-wars
```

Replace `192.168.1.10` with the host computer's reachable LAN address, not a container address. `SPACE_WARS_URL` must be an HTTP origin without credentials, path, query or fragment; it sets the advertised player and private host links and their QR codes. The example maps host port 3000 to container port 3000. If the host port differs, set it in both the `-p` mapping and `SPACE_WARS_URL`; keep the container port at 3000 unless also setting `PORT`. Verify the shared player URL from another device. The printed localhost host-only URL uses the advertised host port; keep it and the container logs private.

The named volume persists saves across container restarts and removal. Stop with Ctrl+C or `podman stop space-wars`; restart the same container with `podman start -a space-wars`, open its new host-only URL and explicitly load a saved Match. If using a bind mount instead, ensure the container's `node` user can write it; rootless user mapping and SELinux labeling may require additional configuration. Protect the volume and backups because saves contain reconnect codes. Check the host firewall and client isolation if devices cannot connect.

## GitHub Pages

Pages serves static files only; it cannot run the authoritative Node.js host. The current frontend assumes it is served by that host and uses HTTP/WS on a trusted LAN. A future full Pages frontend would need path and host-endpoint changes plus a reachable HTTPS/WSS endpoint and appropriate browser-compatible security configuration. It is not currently supported, and the built-in host should not be exposed directly to the internet.

## Identity, Secrets, and TLS

The host-only URL contains a randomly generated control token. Anyone with it can control the host from a reachable device, so keep the URL, private QR code, terminal output, and Host browser session private. The token changes when the host restarts; existing authorized control sessions remain active until disconnection or restart. A player can reclaim a Seat with its display name and reconnect code; verify identity outside the game before resetting a lost code and deliver the replacement privately.

The built-in server uses HTTP and unencrypted WebSockets, not TLS. It is intended for a trusted LAN, not direct internet exposure. Do not assume LAN traffic, browser storage, or save files protect codes from someone with access to them.

## Storage and Backups

Each Match has one latest recoverable JSON save. The host creates the directory with private permissions where supported, writes saves with private permissions, and uses a temporary file, fsync, and atomic rename. Saves include Seat codes and serialized Match state; protect backups like credentials. Do not load untrusted or modified save files.

For a consistent backup, stop the host cleanly and copy `~/.space-wars/saves` to protected storage. Restore that directory for the same host user before starting the host, then explicitly load the desired Match in Host controls. Restoring an older backup can restore older Seat codes or forfeiture state; verify identities and reset codes as needed.

## Health Checks and Monitoring

The startup output identifies the listening port and host-only URL. A local `GET /join.json`, for example `curl http://127.0.0.1:3000/join.json`, checks that the HTTP server responds; it does not prove that a Match or save is healthy. Watch terminal errors and client status messages. The server has no documented metrics or external monitoring integration.

## Upgrades and Rollback

Stop the host and back up the saves before changing versions. Update the checkout deliberately, run `npm ci`, restart, and explicitly load a saved Match. Test recovery with a protected copy before relying on an upgrade. No cross-version save migration or compatibility guarantee is documented; retain the old checkout and backup for rollback.

## Troubleshooting

- **Port unavailable or invalid:** Choose an unused integer port from 1 to 65535 with `PORT`, then restart.
- **Players cannot connect:** Check the selected LAN address, host firewall, and client isolation; allow inbound TCP on the configured port only on the intended network.
- **Seat cannot reconnect:** Confirm the name and current code. Verify the player outside the game before resetting a code. Forfeited Seats cannot be reclaimed.
- **Save error:** The host stops accepting actions after a persistence failure. Preserve the save directory, inspect terminal errors and storage permissions/capacity, restart, and explicitly load the last recoverable Match.

## Security and Privacy Checklist

- Use a trusted LAN and avoid exposing the host to the internet or an untrusted reverse proxy.
- Keep the host-only URL, Seat codes, browser storage, saves, and backups private.
- Review filesystem permissions, particularly when copying saves or operating on platforms with different permission semantics.
- Verify players outside the game before resetting codes. Never paste secrets into public issues or logs.

## Recovery and Support

Restart the host, open its new host-only URL, and select the Match in **Saved Matches**. Players reclaim their Seats by name and code. The latest completed-Turn checkpoint is restored, not incomplete-Turn gameplay; independently saved forfeits and code resets remain. The Host can rename a save in the Lobby. See the [user guide](user-guide.md#offline-and-reconnect-behavior) and [ADR-0002](adr/0002-completed-turn-recovery.md).

Report non-sensitive issues through the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues); do not attach saves or credentials.
