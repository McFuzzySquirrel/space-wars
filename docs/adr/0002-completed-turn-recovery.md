---
id: ADR-0002
applies_to:
  - "src/host.ts"
  - "src/match.ts"
  - "src/saves.ts"
  - "test/persistence.test.ts"
  - "test/host.test.ts"
status: Accepted
---

# ADR-0002: Completed-Turn recovery

- **Deciders:** Not recorded in the source issue.
- **Date:** 2026-12-10
- **Technical Story:** [Saving, loading, and reconnect behavior](https://github.com/McFuzzySquirrel/space-wars/issues/10).

## Agent Rules

- **MUST:** Save a recoverable checkpoint at the completed-Turn boundary, persist Seat forfeits and code changes independently, and require the Host to select a save to load.
- **MUST NOT:** Present incomplete-Turn gameplay changes as recoverable after a restart.
- **MUST:** Preserve existing recoverable saves when returning to a fresh Lobby; require explicit loading to resume an older Match.

## Verify

- **Check:** Run `node --import tsx --test test/persistence.test.ts test/host.test.ts`.
- **Expected:** Recovery restores checkpoints and independently persisted Seat changes, requires explicit loading, and preserves saves when starting another Lobby.

## Context and Problem Statement

The host may stop or crash during a Match. How can players resume without treating partially resolved gameplay as a completed Turn or restoring a revoked Seat code?

## Decision Drivers

- Recover on the same host machine from a consistent gameplay boundary.
- Retain Seat forfeits and code resets even if gameplay rolls back.
- Let the Host explicitly choose among saved Matches.

## Considered Options

- One latest recoverable checkpoint per Match, committed at completed-Turn boundaries, with Seat changes persisted separately.
- The source issue does not record a comparative evaluation of other persistence strategies.

## Decision Outcome

Use a completed-Turn checkpoint and separately persist Seat changes. Initial Match setup and Planet-selection progress are also checkpointed before normal Turns begin. On restart, the Host explicitly selects a saved Match; gameplay after the last recoverable checkpoint is discarded.

Returning to a fresh Lobby detaches the active Match and resets its Seats without deleting its saved checkpoint or recording unfinished-Turn gameplay. The Host can then start a new Match or explicitly load an older one. The new Lobby and a server restart are not implicit save actions.

### Positive Consequences

- Recovery returns to a defined boundary rather than a partially completed Turn.
- Revoked codes and forfeits remain effective across recovery.

### Negative Consequences

- Incomplete-Turn gameplay can be lost.
- Only the latest recoverable state of each Match is available through the application.

## Pros and Cons of the Options

### Completed-Turn checkpoint with separately persisted Seat changes

- Good: gameplay recovery has a consistent boundary while Seat changes survive.
- Bad: the current incomplete Turn cannot be resumed exactly.

### Other persistence strategies

- No alternative or comparative evaluation is recorded in the source issue.

## Links

- Implemented by [`src/host.ts`](../../src/host.ts), [`src/match.ts`](../../src/match.ts), and [`src/saves.ts`](../../src/saves.ts).
- Verified in [`test/persistence.test.ts`](../../test/persistence.test.ts).
- Fresh-Lobby save preservation is verified in [`test/host.test.ts`](../../test/host.test.ts).
- Related: [ADR-0001](0001-local-authoritative-host.md).
