# Showcase capture notes

The [capture scenario](../../showcase.config.ts) uses isolated, seeded local Hosts and fictional players. It prepares the recorded Match before the camera starts, then captures a real Main action, Turn advance, public readouts and papercraft preview. The screenshot flow also covers joining and Planet selection. Printed previews show actual board artwork and PDF pages, not photographs of assembled models; physical assembly and playtesting remain unverified. See the [complete kit](../../tabletop/README.md).

Install the included [showcase skill](../../.agents/skills/showcase-capture/SKILL.md) and Poppler's `pdftoppm`, then run from the repository root:

```sh
node .agents/skills/showcase-capture/dist/cli.js check --config showcase.config.ts
node .agents/skills/showcase-capture/dist/cli.js capture --config showcase.config.ts
```

Capture output stays local. A full capture rewrites the generated README, gallery and manifest; a partial `--only` capture omits motion and rewrites them with only the selected scene. Use a separate output directory for partial recaptures.

The GIF and WebM committed in `84a4a49` were accelerated to 1.7x after capture, to approximately 37 and 36 seconds respectively. The commands above produce real-time motion instead; review its timing and update this note and the release notes when replacing those files.
