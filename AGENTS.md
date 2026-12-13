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
- `GLOSSARY.md`: update domain terms when game concepts or terminology change.
- `docs/game-rules.md`: update timing, costs and outcomes when game rules change; keep the player and tabletop walkthrough checkpoints consistent.
- `tabletop/README.md`, `tabletop/rules.txt`: update setup, inventory and assembly when printable components or tabletop procedures change.
- `tabletop/make-printables.py`, `tabletop/make-board.py`, `tabletop/stellar-board.svg`: regenerate affected `tabletop/*.pdf` outputs after source changes and check dimensions, quantities and printable bounds.
- `docs/admin-guide.md`: update installation, CLI/environment settings, secrets, backups, upgrades and troubleshooting when hosting behavior changes.
- `docs/hosting.md`: update the hosting and play summary when its workflows or rules change.
- `docs/showcase/NOTES.md`: update capture and playback notes when the showcase workflow or published media changes.
- `CHANGELOG.md`: record user-visible changes under the existing Unreleased categories.
- `docs/releases/unreleased.md`: update compatibility, upgrade notes, limitations and observed validation when release scope changes; keep package version distinct from publication.
- `docs/adr/`: supersede a record when its durable decision changes; preserve rationale and keep scoped rules/checks accurate.
- `docs/adr/README.md`: add or update the row whenever a record is added, superseded or re-dated.
<!-- END: documentation-maintenance -->
