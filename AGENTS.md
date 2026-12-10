## Agent skills

### Issue tracker

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context domain docs: `GLOSSARY.md` at the repo root and decisions in `docs/adr/`. See `docs/agents/domain.md`.

<!-- BEGIN: documentation-maintenance -->
## Documentation Maintenance

Update the affected documentation in the same change as its behavior, or explain why no update is needed.

- `README.md`: update quickstarts, feature/configuration summaries and navigation when entry points or capabilities change; link to guides for operating detail.
- `docs/user-guide.md`: update player/Host workflows, visible states, privacy and recovery when browser behavior changes.
- `docs/admin-guide.md`: update installation, CLI/environment settings, secrets, backups, upgrades and troubleshooting when hosting behavior changes.
- `CHANGELOG.md`: record user-visible changes under the existing Unreleased categories.
- `docs/releases/unreleased.md`: update compatibility, upgrade notes, limitations and observed validation when release scope changes; keep package version distinct from publication.
- `docs/adr/0001-local-authoritative-host.md`, `docs/adr/0002-completed-turn-recovery.md`, `docs/adr/0003-recoverable-host-controls.md`: supersede a record when its durable decision changes; preserve rationale and keep scoped rules/checks accurate.
- `docs/adr/README.md`: add or update the row whenever a record is added, superseded or re-dated.
<!-- END: documentation-maintenance -->
