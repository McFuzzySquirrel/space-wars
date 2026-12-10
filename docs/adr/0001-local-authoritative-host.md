---
id: ADR-0001
applies_to:
  - "src/host.ts"
  - "src/server.ts"
  - "src/match.ts"
  - "public/**/*"
status: Accepted
---

# ADR-0001: Local authoritative host

- **Deciders:** Not recorded in the source issue.
- **Date:** 2026-12-10
- **Technical Story:** [Choosing the local host architecture and launch flow](https://github.com/McFuzzySquirrel/space-wars/issues/3).

## Agent Rules

- **MUST:** Keep the host authoritative for Lobby and Match state and validate client actions on the host.
- **MUST NOT:** Require an external service for ongoing LAN play after runtime dependencies/container image inputs are installed.

## Verify

- **Check:** Run `npm test` and review `src/host.ts` and `src/match.ts` when changing the client/server boundary.
- **Expected:** Host and gameplay tests pass; client actions remain subject to host validation and no external service is required for play.

## Context and Problem Statement

Players need to share a game on a LAN without internet access, while one player also hosts and participates. Where should the game run and how should devices join?

## Decision Drivers

- Local play without an internet dependency.
- One host participating alongside browser clients on desktop and mobile devices.
- A simple initial launch and join flow.

## Considered Options

- A Node.js/TypeScript host serving browser clients over the LAN with WebSockets.
- The source issue does not record other server architectures evaluated. Launch tooling and LAN discovery are separate from this server-authority decision.

## Decision Outcome

Use one authoritative Node.js/TypeScript host and same-origin WebSocket-connected browser clients. Direct Node hosting and the Podman launcher run the same server and rules. LAN play remains self-contained; an operator-managed HTTPS reverse proxy can expose the same origin without moving authority to the browser or a hosted service.

### Positive Consequences

- Players need browsers rather than separate client installations, and play can remain on the LAN.
- The host validates actions and keeps shared state in one place.

### Negative Consequences

- The server needs a Node.js runtime, directly or inside its container, and must remain reachable for the Match to continue.
- Network configuration and host-machine availability are the operator's responsibility.

## Pros and Cons of the Options

### Local authoritative host with browser clients

- Good: one authority coordinates game state without an internet service.
- Bad: the host is a single point of availability and needs a local runtime.

### Other server architectures

- No alternative or comparative evaluation is recorded in the source issue.

## Links

- Implemented by [`src/server.ts`](../../src/server.ts), [`src/host.ts`](../../src/host.ts), and [`src/match.ts`](../../src/match.ts).
- Related: [ADR-0002](0002-completed-turn-recovery.md).
- Host-control access: [ADR-0003](0003-recoverable-host-controls.md).
- Operation: [administrator guide](../admin-guide.md).
