---
id: ADR-0003
applies_to:
  - "src/cli.ts"
  - "src/credentials.ts"
  - "src/host.ts"
  - "src/server.ts"
  - "public/client.js"
  - "test/cli.test.ts"
  - "test/host.test.ts"
status: Superseded
---

# ADR-0003: Password recovery of bearer-token Host controls

Superseded by [ADR-0004](0004-optional-host-seat.md), which retains the password and shared-control decisions while allowing the Host to release its player Seat. The rules and checks below describe the original decision.

- **Deciders:** Project owner, through the hosting requirements confirmed during implementation.
- **Date:** 2026-12-10
- **Technical Story:** A server may stay running for days while the Host returns from another browser/device. The owner selected a shared, user-chosen host password, multiple control devices, and compatibility with existing private links. No source issue was supplied for this change.

## Agent Rules

- **MUST:** Require a hidden, confirmed password during CLI setup, store a salted verifier in a Podman secret, and bound/rate-limit password verification.
- **MUST:** Keep password login and existing private links behind the same server-side Host authorization checks.
- **MUST:** Keep control connections separate from player connections; multiple controllers may coexist, but the Host has only one reclaimable Seat.
- **MUST NOT:** Include passwords, verifiers, Host tokens or Seat codes in public invitation data or startup output for password-enabled hosting.

## Verify

- **Check:** Run `node --import tsx --test test/host.test.ts test/cli.test.ts`.
- **Expected:** Password login, attempt limits across reconnects, token reuse and multiple controls work; public state/invitations exclude credentials; Podman arguments contain a secret reference rather than its content.
- **Manual check:** Open the ordinary URL on another browser, authenticate, refresh, then restart the server. Refresh reuses the control session; after restart, the password can regain access while the old token is invalid.

## Context and Problem Statement

A startup-only private URL is inconvenient when the person operating Podman is not using the playing device, or when the Host returns after a long break. How can the Host regain controls without creating accounts, reading container logs, or making player invitations administrative credentials?

## Decision Drivers

- Regain controls from the ordinary game URL while the server remains running.
- Let anyone entrusted with the password manage the game from another device.
- Retain existing private-link and Seat-reconnect behavior.
- Keep LAN play independent of account services and external identity providers.

## Considered Options

- Keep private bearer links as the only way to gain Host controls.
- Add a shared host password alongside the existing bearer-token control sessions.
- Replace the old control device whenever another Host logs in.

These are the access and concurrency choices discussed during implementation, not a claim that other identity architectures were evaluated.

## Decision Outcome

Add a shared password alongside bearer-token access. CLI setup hashes the password with a random salt and installs only its verifier as a Podman secret. The browser sends the password over its separate control connection; the server verifies it with bounded work and grants the existing per-process control token. The browser retains that token in session storage, not the password.

The password remains configured across container restarts; control tokens rotate with each server process. Multiple authenticated control connections remain authorized. Reclaiming the single Host Seat moves only its player connection. Existing private links remain an alternative way to obtain the same full privileges.

### Positive Consequences

- The operator can leave the server running without keeping its startup link available.
- Existing controls, private links and player reconnect codes remain compatible.
- LAN operation needs no account database or internet identity service.

### Negative Consequences

- Password holders share full control; there are no individual roles, audit identities or per-person revocation.
- A leaked private link bypasses the password prompt until the process restarts.
- Rate limits can group users behind one proxy IP, and HTTP can expose credentials in transit. Remote use requires an operator-managed HTTPS proxy and access restrictions.

## Pros and Cons of the Options

### Private links only

- Good: already implemented and does not require password verification.
- Bad: returning users need the private startup link or an already authorized browser.

### Shared password plus bearer sessions

- Good: supports ordinary-URL login and tab reconnects without changing existing Host permissions.
- Bad: introduces password/secret lifecycle work while retaining bearer-link secrecy requirements.

### Replace the previous control device on login

- Good: only one control connection would remain active.
- Bad: conflicts with the chosen shared-control behavior and conflates administration with the single Host Seat.

## Links

- Implemented by [credentials](../../src/credentials.ts), [CLI setup](../../src/cli.ts), [server authorization](../../src/host.ts), and [browser control connections](../../public/client.js).
- Related authority boundary: [ADR-0001](0001-local-authoritative-host.md).
- Operational configuration and recovery: [administrator guide](../admin-guide.md#identity-secrets-and-tls).
