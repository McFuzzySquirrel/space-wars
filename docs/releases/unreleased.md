# Space Wars — Unreleased

**Release date:** Not released. The current package version is `0.1.0`; it is not presented here as a published release.

## Summary

The current working tree provides a host-authoritative local-network card battle with Match recovery and a visual browser interface. It may differ from the repository's published branch.

## Highlights

- Two to four players join through Host-approved Seats and select distinct Planets.
- Build, trade, and battle with inspectable cards, Planet abilities, and a live battle feed.
- Recover host-local Matches from completed-Turn checkpoints and reconnect to existing Seats.
- Move Host controls and the Host Seat to another device using a private LAN link or QR code.

## Compatibility and Prerequisites

The host requires Node.js 20 or newer and npm; players use browsers on a reachable LAN. Windows, macOS, and Linux hosts and desktop/mobile browsers are project targets, not a claim that every combination has been validated.

## Installation or Upgrade

Follow [Getting Started](../../README.md#getting-started). Before changing versions, back up saves and follow the [upgrade and rollback guidance](../admin-guide.md#upgrades-and-rollback); cross-version save compatibility is not guaranteed.

## Known Limitations

- The built-in server has no TLS and is intended for a trusted LAN.
- A running Match depends on the host; incomplete-Turn gameplay is lost on recovery.
- Battle events are transient and are not replayed after reconnecting.
- A packaged launcher, automatic LAN discovery, persistent accounts, and progression are not included.

## Validation

The repository provides `npm run typecheck` and `npm test`. Validation is local to the current working tree; no published release or external production deployment is asserted.

## Security and Privacy

Host-only URLs and reconnect codes grant access and must remain private. Saves include sensitive Match data and Seat codes. See the [security checklist](../admin-guide.md#security-and-privacy-checklist).

## Documentation

- [User guide](../user-guide.md)
- [Administrator guide](../admin-guide.md)
- [Architecture decisions](../adr/README.md)
- [Changelog](../../CHANGELOG.md)
