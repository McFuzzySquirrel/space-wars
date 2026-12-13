# Space Wars showcase

Explore a four-player battle, the Turn guide and worked example, planet-personality chronicle, desktop/mobile stellar maps, and the full-art papercraft print-and-play kit. Printable previews show the actual generated PDFs, not assembled models.

![Space Wars showcase](space-wars.gif)

[Watch or download the WebM tour](space-wars.webm).

<video src="space-wars.webm" controls autoplay loop muted playsinline></video>

The GIF is about 37 seconds and the WebM about 36 seconds. Both play at **1.7x** capture speed to keep the tour brief. Screenshots show the interface at its normal size.

## Browser walkthrough

Follow fictional players through invitations and four-planet selection, then explore the command table, Turn checklist, worked build example, public planet comms and spectator readouts. Private Seat codes and Host controls are excluded.

![walkthrough 01-lobby](screens/01-lobby.png)

![walkthrough 02-crew-ready](screens/02-crew-ready.png)

![walkthrough 02b-player-invitations](screens/02b-player-invitations.png)

![walkthrough 03-mobile-lobby](screens/03-mobile-lobby.png)

![walkthrough 04-planet-selection](screens/04-planet-selection.png)

![walkthrough 05-command-table](screens/05-command-table.png)

![walkthrough 05b-turn-guide](screens/05b-turn-guide.png)

![walkthrough 05c-worked-turn](screens/05c-worked-turn.png)

![walkthrough 05d-mobile-worked-turn](screens/05d-mobile-worked-turn.png)

![walkthrough 06-card-detail](screens/06-card-detail.png)

![walkthrough 07-battlefield](screens/07-battlefield.png)

![walkthrough 08-mobile-command-table](screens/08-mobile-command-table.png)

![walkthrough 09-battle-view](screens/09-battle-view.png)

![walkthrough 09b-planet-inspector](screens/09b-planet-inspector.png)

![walkthrough 09c-battle-chronicle](screens/09c-battle-chronicle.png)

![walkthrough 10-mobile-battle-view](screens/10-mobile-battle-view.png)

![walkthrough 10b-mobile-player-readout](screens/10b-mobile-player-readout.png)

![walkthrough 11-spectator-entry](screens/11-spectator-entry.png)

## Print-and-play

These previews use the actual generated board artwork and PDF pages. They show printable nets, not photographs of assembled models; physical assembly and playtesting remain unverified. Get the [complete kit and assembly instructions](../../tabletop/README.md).

![print-and-play 12-tabletop-board](screens/12-tabletop-board.png)

![print-and-play 13-tabletop-cards-and-mats](screens/13-tabletop-cards-and-mats.png)

![print-and-play 14-papercraft-and-missiles](screens/14-papercraft-and-missiles.png)

## Capture notes

The [capture scenario](../../showcase.config.ts) uses isolated, seeded local Hosts and fictional players. It prepares the recorded Match before the camera starts, then captures a real Main action, Turn advance, public readouts and papercraft preview. The screenshot flow also covers joining and Planet selection.

After installing the included showcase skill and Poppler's `pdftoppm`, run from the repository root:

```sh
node .agents/skills/showcase-capture/dist/cli.js check --config showcase.config.ts
node .agents/skills/showcase-capture/dist/cli.js capture --config showcase.config.ts
```

These commands regenerate real-time motion; the preview files above were subsequently accelerated to 1.7x. Capture output is local and is not uploaded automatically.
