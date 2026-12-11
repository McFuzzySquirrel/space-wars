---
id: ADR-0004
applies_to:
  - "src/host.ts"
  - "src/saves.ts"
  - "public/client.js"
  - "test/host.test.ts"
  - "test/lobby.test.ts"
status: Accepted
---

# ADR-0004: Optional Host Seat and session exit

- **Deciders:** Project owner, through the session-exit requirements.
- **Date:** 2026-12-11
- **Supersedes:** [ADR-0003](0003-recoverable-host-controls.md).

## Agent Rules

- **MUST:** Keep password and private-link Host access, separate control and player connections, and concurrent Host controls as described in ADR-0003.
- **MUST:** Allow a connected Lobby player, including the Host, to release their own Seat; invalidate that Seat's old code.
- **MUST:** Allow a Match to start and recover with zero or one Host player, without assigning another player's Seat to the Host.
- **MUST:** Keep a temporarily departed Match Seat reclaimable; departure alone must not forfeit or eliminate it.
- **MUST NOT:** Stop the server or revoke other control devices when one browser exits.
- **MUST:** Clear the exiting device's saved Seat identity and current tab's Host token, reporting storage failures.

## Verify

- **Check:** Run `node --import tsx --test test/host.test.ts test/lobby.test.ts test/persistence.test.ts`.
- **Expected:** Lobby releases invalidate old codes, temporary Match leave retains the Seat, forfeiture is permanent, and hostless Matches can be saved and loaded. Other control sessions remain authorized.

## Context and decision

Previously each Lobby and saved Match required a single Host player Seat, even when the operator only wanted to manage the game. The owner requested a way to exit on a device without stopping the server, release a Lobby Seat for another player, and choose between leaving a Match temporarily and forfeiting.

The server continues to reserve a Host Seat initially and for a fresh Lobby, but a Host player can release it. Host controls can remain active without a player Seat; a Host can explicitly join again when the Lobby has space. Saved Match rosters allow zero or one Host Seat. A temporarily departed Match Seat remains reserved and can be reclaimed using its existing code; forfeiture remains permanent.

Exit removes local Seat credentials and the current tab's control token, closes that device's connections, and leaves the server running. Other Host sessions, copied private links, and the password are not revoked. A disconnected browser cannot confirm a Lobby release and therefore only clears its local credentials.

## Consequences

- Four other players can participate while the Host administers a game.
- Older versions requiring exactly one Host Seat may reject hostless saves, including when listing saves; backups are needed for rollback.
- Players must save their reconnect code before choosing to leave a Match temporarily.
- Per-device sign-out is not server-side revocation of shared bearer credentials.

## Links

- Recovery boundaries remain governed by [ADR-0002](0002-completed-turn-recovery.md).
- Player workflow and privacy details: [user guide](../user-guide.md#exit-a-session).
