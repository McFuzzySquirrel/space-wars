# Administrator Guide

## Responsibilities and Architecture

The operator keeps the server running; the Host uses browser controls to approve Seats, manage reconnect codes, and recover Matches. They need not use the same device. One Node.js process owns one active Lobby/Match and serves the interface, public joining information at `/join.json`, login availability at `/hosting.json`, and WebSockets at `/lobby`. Clients connect over a trusted LAN or Tailscale network, or through the operator's HTTPS reverse proxy. See [ADR-0001](adr/0001-local-authoritative-host.md).

## Prerequisites

Install Node.js 20 or newer and npm. Container hosting also requires Podman and a running engine; its image supplies Node.js 22. Players need browsers that can reach the advertised URL. Internet access is needed to obtain the repository, dependencies and container image inputs; LAN play does not require it afterward.

Linux, macOS and Windows are CLI targets. Linux installation, container operation and browser workflows have been exercised locally; native macOS/Windows behavior and an external HTTPS deployment have not been verified. See [Podman prerequisites](#install-and-set-up) for machine setup.

## Installation

From a checkout, run:

```sh
npm ci
npm start
```

This is direct Node hosting, not the Podman CLI. By default, open the private localhost URL printed by the server; when `SPACE_WARS_URL` is set, the printed private link uses that origin. To move Host controls and the Host Seat, use **Move host controls to another device** and its private link/QR code. Keep the server running, and invite players with the separate player URL or **Copy invite link**. Stop with Ctrl+C; connected players are notified on graceful shutdown.

For a password-enabled, detached container instead, follow [Podman setup](#podman).

## Configuration

| Setting | Default | Description |
|---|---|---|
| `PORT` | `3000` | Integer TCP port from 1 through 65535. |
| `SPACE_WARS_URL` | Automatic LAN addresses | Optional reachable HTTP/HTTPS origin used for player and private host links; no credentials, path, query or fragment. |
| `SPACE_WARS_HOST_PASSWORD_FILE` | Unset (private links only) | File containing a salted scrypt verifier, not a plaintext password. CLI setup creates and mounts this as a Podman secret. Invalid/unreadable files prevent startup. |

These settings configure the Node process. For example, in a POSIX shell use `PORT=3001 npm start`; in PowerShell use `$env:PORT = "3001"; npm start`. The standard entry point binds `0.0.0.0`. It advertises non-internal IPv4 addresses, or localhost if none are found. Choose an address reachable from the players' devices. Password-file content must be an exact application-generated verifier, not a plaintext password or a newline-terminated secret; use CLI setup to create it.

Direct Node saves default to `~/.space-wars/saves` in the server user's home directory. Podman saves live in the named volume described below, not in that host directory. Neither command-line entry point exposes a save-directory option.

## Podman

### Install and set up

Install Node.js 20+, npm and Podman. On macOS/Windows, Podman needs a running machine: initialize one once with `podman machine init`, then use `podman machine start`. The CLI checks engine readiness but does not install Podman or provision/start machines.

From the repository, install the executable globally on this computer:

```sh
npm install --global .
space-wars setup --address 192.168.1.10 --port 3000 --bind 0.0.0.0
```

No npm registry package or prebuilt image is required. The installed package includes the application and Containerfile; `npm-shrinkwrap.json` ships the dependency lock needed by `npm ci` in the image. Keep the checkout when npm installs it as a global symlink. Setup builds from the installed package location even when invoked from another directory. Building needs internet access to obtain the base image/dependencies; subsequent starts do not.

Omit setup settings to be prompted, or consult `space-wars --help` without starting Podman.

| Setup option | Default when left blank | Purpose |
|---|---|---|
| `--address` | First non-internal IPv4 address, otherwise `localhost` | Advertised IP/hostname; combined with `--port` into an HTTP URL. |
| `--url` | Unset | Complete advertised HTTP/HTTPS origin; mutually exclusive with `--address`. |
| `--port` | `3000` | Published port on this computer, from 1 through 65535. |
| `--bind` | `0.0.0.0` | Local IPv4/IPv6 address to publish on; not the advertised hostname. |
| `--name` | `space-wars` | Container name; also prefixes its image, secret and save volume. |

Container port 3000 remains internal. Use a reachable LAN address, not a container address. `PORT` in your shell is not a substitute for the launcher's `--port`. Use `--name friends` to create an independently named instance, and supply that name to every later command, for example `space-wars status --name friends`.

Setup always prompts in a terminal for a hidden, confirmed password of 12-256 characters. There is deliberately no password argument or unattended setup mode. It creates a salted scrypt verifier, transfers it through a temporary private file that is removed afterward, and mounts the Podman secret `<name>-host` read-only at `/run/secrets/host-password` for the container user. It never prints the password. Open the ordinary player URL, unlock **Host controls**, and approve Seats as usual. Anyone knowing the password can regain controls; reclaiming the Host Seat replaces its previous player connection, not other authorized control connections. See [ADR-0004](adr/0004-optional-host-seat.md).

### Long-running operation

```sh
space-wars status
space-wars logs
space-wars stop
space-wars start
```

The detached container continues when the terminal closes. Start reuses the configured container, URL, password secret, and `<name>-saves` volume. Setup refuses to overwrite an existing container/secret. The restart policy is `unless-stopped`; automatic startup after a computer reboot still depends on the operating system's Podman service/machine. CLI lifecycle commands reject containers without the launcher's ownership label.

Browser disconnections do not reset the running Match. To play another Match, use **New game / return to Lobby** and confirm: the roster is cleared, the Host automatically reclaims a fresh Host Seat, and other players request new Seats. Previous saves remain at their existing recoverable checkpoints, without capturing unfinished-Turn progress. Host controls stay authorized. To resume an older Match, return to the Lobby and select it from **Saved Matches**.

**Exit session** signs the current browser out without stopping the server. In the Lobby it releases the connected Seat, including the Host Seat; a Host may sign back in to manage games without playing or rejoin when a slot is available. During a Match, players may leave their Seat reserved for reconnection or explicitly forfeit. Other authorized Host devices remain connected.

Stopping/restarting the container loses live, incomplete-Turn state; unlock controls again and explicitly load a saved Match. The password remains usable, but browser host-session tokens change on server restart. Verify the advertised URL from another device; startup's local readiness check does not verify remote routing.

### Change settings or recover a password

Choose a new instance name, or deliberately stop and remove the old managed container and secret before rerunning setup:

```sh
space-wars stop
podman rm space-wars
podman secret rm space-wars-host
space-wars setup
```

Do not pass `-v` or delete `space-wars-saves`: rerunning setup with the same name reuses it. The CLI does not recover plaintext passwords or silently remove partially created resources. If setup fails, inspect the named container/secret before explicitly removing those resources and retrying. Protect volumes and backups because saves contain Seat codes. If using manual bind mounts, ensure the container's `node` user can write them; rootless user mapping and SELinux labeling may need configuration.

### Tailscale tailnet

With Tailscale connected on the host and player devices, find the host's Tailscale IPv4 address:

```sh
tailscale ip -4
```

Replace `YOUR_TAILSCALE_IP` with that local IP and the example hostname with your own MagicDNS name:

```sh
space-wars setup --address your-host.your-tailnet.ts.net --port 3000 --bind YOUR_TAILSCALE_IP
```

Alternatively, run `space-wars setup` and enter the Tailscale IP at **Bind IP** and your tailnet hostname or IP at **Reachable IP/hostname**. Open the printed `http://your-host.your-tailnet.ts.net:3000` URL from each player's tailnet-connected device. Direct Tailscale connections encrypt traffic between devices; a separate HTTPS proxy is not required for this setup. Tailnet access controls and host firewall rules must permit the connection. If using a hostname, MagicDNS must resolve it on the player devices; otherwise use the host's Tailscale IP as the advertised address.

Binding to the Tailscale IP avoids publishing the port on every interface. The default `0.0.0.0` publishes the HTTP port on all host interfaces, including other networks that may access it without Tailscale encryption; restrict access with a firewall. `127.0.0.1` is reachable only locally unless a proxy forwards traffic to it. On macOS or Windows, check that the IP is available to the Podman machine and that its port forwarding allows the connection. For an existing installation, follow [change settings](#change-settings-or-recover-a-password) before rerunning setup.

### HTTPS reverse proxy

For an existing same-machine proxy, for example:

```sh
space-wars setup --url https://game.example.com --port 3000 --bind 127.0.0.1
```

Configure DNS and the HTTPS proxy separately, forwarding HTTP and WebSocket upgrades for `/lobby` to `http://127.0.0.1:3000` and preserving the browser Origin. The public URL's port is independent of the local published port. Browser WebSockets must originate from the configured advertised origin; arbitrary forwarded headers are not trusted. Do not expose the backend port publicly. If the proxy is on another machine/container, choose an appropriately reachable bind address and firewall rules.

The CLI does not issue certificates, provision proxies, configure routers, or turn the game into a hardened internet service. Host logins are rate-limited; behind a proxy clients share its backend IP limit. Keep access restricted to your intended group.

## GitHub Pages

Pages serves static files only; it cannot run the authoritative Node.js host. The current frontend uses same-origin HTTP/WS or HTTPS/WSS, depending on how the game is served. A separately hosted Pages frontend is unsupported: it would require asset-path and host-endpoint changes, not just an advertised URL. Use the server-served frontend over a trusted LAN, a tailnet or the HTTPS proxy described above.

## Identity, Secrets, and TLS

The host-only URL contains a randomly generated control token. Anyone with it can control the host from a reachable device, even when a host password is configured. Keep private URLs/QR codes, the password and Host browser session private. The browser remembers a control token in session storage, never the entered password; tokens change when the host restarts. CLI-managed startup prints only public links. A player can reclaim a Seat with its display name and reconnect code; verify identity outside the game before resetting a lost code and deliver the replacement privately.

Exiting clears the current tab's token and local Seat identity; it does not revoke a copied Host link, the shared token in other tabs, or the password. Restarting rotates the token. If browser storage cannot be cleared, the exit screen reports the failure and the device's site data must be cleared manually.

The built-in server uses HTTP and unencrypted WebSockets, not TLS. Use it directly only on a trusted LAN or over connections protected between Tailscale devices, or put it behind your own HTTPS proxy as described above. HTTP passwords and tokens can be intercepted on unprotected network paths. Do not assume LAN traffic, browser storage, or save files protect codes from someone with access to them.

## Storage and Backups

Each Match has one latest recoverable JSON save. The host creates the directory with private permissions where supported, writes saves with private permissions, and uses a temporary file, fsync, and atomic rename. Saves include Seat codes and serialized Match state; protect backups like credentials. Do not load untrusted or modified save files.

Matches started without a Host player save a roster with no Host Seat. Older versions that require a Host Seat may reject these saves, including when listing saves; use a compatible backup when rolling back.

Computer Seats are saved with their identity and without a reconnect code. Older versions may reject these saves, including while listing them, or fail to resume computer play. Keep a compatible pre-upgrade backup for rollback.

Initial Match setup and Planet-selection progress are also checkpointed. Once Turns begin, the recovery boundary is the last completed Turn or resolved eliminated-Seat slot, with independent forfeits/code changes retained. Stopping the server or returning to the Lobby does not save unfinished-Turn gameplay.

### Direct Node hosting

Stop with Ctrl+C, then copy `~/.space-wars/saves` to protected storage. Restore that directory for the same server user before restarting. No external database is used.

### Podman hosting

For the default instance, stop it and export its volume:

```sh
space-wars stop
podman volume export --output space-wars-saves.tar space-wars-saves
space-wars start
```

Move the archive to protected backup storage. For a custom instance, substitute `<name>-saves` and pass `--name` to the lifecycle commands. The volume is mounted inside the container at `/home/node/.space-wars/saves`; backing up the host's `~/.space-wars/saves` will not back it up.

Restore into a new, empty volume. For example, before setting up a replacement instance named `restored`:

```sh
podman volume create restored-saves
podman volume import restored-saves space-wars-saves.tar
space-wars setup --name restored
```

Choose a nonconflicting published port if another instance is running. The archive contains saves, not the host-password secret or container settings; setup prompts for those again.

After either restore, unlock Host controls and explicitly load the desired Match. Restoring an older backup can restore older Seat codes or forfeiture state; verify identities and reset codes as needed.

## Health Checks and Monitoring

Startup prints private host access only for token-only hosting; password-enabled hosting prints public player links instead. A local `GET /join.json`, for example `curl http://127.0.0.1:3000/join.json`, checks the HTTP server; `GET /hosting.json` reports whether password login is enabled, without exposing credentials. Neither proves that a Match, save or external route is healthy. For Podman, use `space-wars status` for container state and `space-wars logs` for its last 100 log lines; logs are not followed continuously. The server has no documented metrics integration.

## Upgrades and Rollback

Stop the server and [back up its actual save location](#storage-and-backups) before changing versions. There is no general cross-version compatibility guarantee; retain the old revision and backup for rollback. Resuming a Match saved before the four-copy Structure supply adds two available copies of each existing design; new checkpoints retain the expanded supply. Restore the pre-upgrade backup if rolling back to the old supply rules.

For direct Node hosting, update the checkout deliberately, run `npm ci`, and restart with `npm start`.

For CLI-managed Podman hosting, update the checkout and reinstall with `npm install --global .`. **`space-wars start` does not rebuild or upgrade an existing container.** Follow [Change settings or recover a password](#change-settings-or-recover-a-password) to remove only the old container/secret, then run setup to build the updated source while reusing its named save volume. Setup requires a password again. Avoid running a globally symlinked CLI from an unintended checkout.

After either upgrade, explicitly load a saved Match and check recovery with a protected copy before relying on it. Rollback uses the old revision and matching backup, not an assumed backward-compatible save format.

## Troubleshooting

- **Port unavailable or invalid:** For direct Node hosting use `PORT`; for new CLI setup use `--port`. Changing an existing container's mapping requires reconfiguration, not just `space-wars start`.
- **Players cannot connect:** Check the advertised address, host firewall, and client isolation. Behind HTTPS, check the exact advertised origin and WebSocket upgrade forwarding. Local readiness does not confirm public connectivity.
- **Podman unavailable:** Install Podman, make sure it is on `PATH`, and start its engine/machine. The launcher reports the engine failure rather than provisioning it.
- **Container or secret already exists:** Use the matching instance's lifecycle commands, choose another `--name`, or explicitly remove only the old resources after preserving saves.
- **Host password rejected:** Use the configured password, not a Seat code. After repeated attempts, wait a minute. For a lost password use the [reconfiguration procedure](#change-settings-or-recover-a-password).
- **Host access expired:** Re-enter the password after a restart, or open the current printed private link for token-only hosting.
- **Invite copy unavailable:** Select and copy the displayed player URL manually; clipboard access may be restricted on HTTP or by browser permissions.
- **Seat cannot reconnect:** Confirm the name and current code. Verify the player outside the game before resetting a code. Forfeited Seats cannot be reclaimed.
- **Save error:** The host stops accepting actions after a persistence failure. Preserve the save directory, inspect terminal errors and storage permissions/capacity, restart, and explicitly load the last recoverable Match.

## Security and Privacy Checklist

- Use a trusted LAN, connections protected between Tailscale devices, or an operator-managed HTTPS reverse proxy with restricted access; never expose the HTTP backend directly to the internet.
- Keep the password, host-only URL, Podman secret, Seat codes, browser storage, saves, and backups private. Anyone with a valid private host link can bypass the password prompt.
- Review filesystem permissions, particularly when copying saves or operating on platforms with different permission semantics.
- Verify players outside the game before resetting codes. Never paste secrets into public issues or logs.

## Recovery and Support

Restart the server. For password-enabled hosting, open the ordinary player URL and unlock Host controls; for token-only hosting, use the newly printed private link. Select a Match in **Saved Matches**. Players reclaim their Seats by name and code. The latest recoverable checkpoint is restored, not unfinished-Turn gameplay; independently saved forfeits and code resets remain. The Host can rename a save in the Lobby. See the [user guide](user-guide.md#offline-and-reconnect-behavior) and [ADR-0002](adr/0002-completed-turn-recovery.md).

Report non-sensitive issues through the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues); do not attach saves or credentials.
