# Space Wars: print-and-play

Bring the 2–4-player game to the table. The kit is designed for ages 10 to adult and does not need the browser game or an internet connection to play.

## Print

Print these files **single-sided on A4 paper at 100% / actual size**, in color:

1. [Rules and assembly guide](rules.pdf) — read this first.
2. [Cards](cards.pdf) — 17 pages with the complete 148-card deck and Structure supply, illustrated with the game's artwork.
3. [Planet mats and playing markers](components.pdf) — six pages: four full-art mats, chance counters with matching backs, status and original seat-order markers.
4. [Papercraft, missile tags and storage](props.pdf) — 21 pages. Pages 1–2 explain assembly and missile tracking; choose the remaining sheets using the table below.
5. [Stellar map board](stellar-board.pdf) — four labeled tiles. Cut between the crop marks and join them in a two-by-two grid, taping the backs together. The finished board is approximately 372 × 283 mm.

Artwork reaches the edges of the **finished pieces**, with safe text areas, printer-safe sheet margins and marked cuts. You do not need borderless printing. Dark cards, mats and map use substantial ink; print only the optional scenery you want. The cards remain 63 × 88 mm.

Measure the 50 mm line before cutting. You need scissors, a pencil and eraser, plus an opaque bag for chance draws; use tape/glue and preferably light card for 3D parts. An adult should help younger players with scissors. Hide card faces with matching opaque backs or sleeves, use identical opaque chance-token backs, and cover written credit balances. Shake/tip chance tokens gently in the bag before drawing blindly, then return each drawn token and mix again.

## Choose your papercraft sheets

| `props.pdf` pages | Contents |
|---|---|
| 1–2 | Illustrated assembly and missile instructions |
| 3–6 | Eight rocket models and eight flat directional arrows |
| 7–8 | Eight sets of launcher, target, Planet/Site 1–5, damage 3/4 and Breach tags |
| 9–12 | 36 Structure standees: four of each design |
| 13 | Four flat planet stands |
| 14 | Four 20 mm cube planets |
| 15 | Four shields and four explosions |
| 16–20 | Resource/Power and credit deck trays, two separate discard trays and token storage |
| 21 | Four privacy screens |

For flat play, use the mats, cards, map, playing markers and the **arrows/tags on pages 3–8**; leave the rocket nets unassembled. 3D planets, buildings and storage are optional. The kit has 148 cards: 60 Resources, 16 Powers, 36 credit draws and 36 Structures. Components include 10 chance counters, 16 status counters, four seat-order markers and four **LAUNCH USED** markers. Eight missile sets allow four simultaneous ordinary pending missiles plus replacements.

## Assemble

Cut solid lines, score/fold dashed lines and match labeled tabs. Start with one model before making the rest; pages 1–2 show the assemblies.

1. **Rockets:** Glue the three 15 × 40 mm body faces; tape the nose triangles together. Glue three fins and feet to the 32 × 32 mm base. Keep a flat arrow and readable tags beside the rocket if its body hides the base arrow.
2. **Planets and buildings:** Fold/glue standees and spread their feet. Cube planets have glued side tabs and taped top/bottom faces. Use one scenery style per planet if space is limited.
3. **Shields and explosions:** Cut out the flat pieces. Put a shield beside its actual Defense/Shield marker, not over the site number.
4. **Trays:** Fold walls and glue corner tabs. The 70 × 95 mm interiors fit the cards, with 20 mm walls; stack capacity varies with card and sleeve thickness. Keep the two decks and their discards separate.
5. **Privacy:** Fold each 184 × 40 mm screen into three sides and add opaque lining if needed. Cover the credit balance, not public life, sites or statuses.

Structure standees are reminders, not replacement cards: place the card by its numbered site, tuck its paid Resources beneath it, and keep any defensive overlay distinct. Scenery and positions do **not** change attack range, which follows original player order.

## Play without a missile log

Put a missile **between its launcher and target**, pointing toward the target. Give it **FROM**, **TO**, **Planet or Site**, **damage 3/4** and **Breach yes/no** tags. Keep the tags beside that token or use a clip; they must remain identifiable when paths cross or opponents fire at one another. Set the launcher's first-launch-used marker so subsequent costs are remembered.

At the start of the launcher's **next original seat slot**, resolve that missile before ordinary draws, income or Shield removal, then remove its token/tags. Building an Attack Missile weapon does not launch it. Keep an eliminated launcher's slot while their missile is pending; remove missiles aimed at an eliminated target. A Deflector can redirect a Planet strike at impact, possibly back to the attacker, but does not trigger another Deflector.

Follow the [rulebook](rules.pdf) for the full procedure and a four-round **Ada/Hermes, Bo/Endor, Cy/Gem** walkthrough. It lists exact tutorial hands/draws, payments, end-of-turn balances, an overlay hit and a missile impact. Use normal shuffling after the tutorial. The [browser player guide](../docs/user-guide.md#play-by-play-a-three-player-battle) follows the same battle with browser controls.

## Editable source

The rulebook text is in [`rules.txt`](rules.txt); card text, counts, nets and page layouts are in [`make-printables.py`](make-printables.py), and illustrations reuse the game's artwork alongside original vector framing. The board artwork is editable as [`stellar-board.svg`](stellar-board.svg). The PDFs are ready to print. To rebuild, install Python 3, Ghostscript's `ps2pdf`, and the Cairo, librsvg, GLib and GObject shared libraries, then run from the repository root:

```sh
python3 tabletop/make-printables.py
python3 tabletop/make-printables.py --rules
```

To rebuild the board PDF from its SVG, Python 3 and the Cairo, librsvg, GLib and GObject shared libraries are required:

```sh
python3 tabletop/make-board.py
```

The scripts write PDFs into this folder. They are separate from the browser game and do not run as part of the application. The board adapts the existing stellar map's orbit geometry, colors, planet locations, sun and planet artwork for print.

The rules follow the current digital game as closely as practical: pencil balances, shuffled numbered chance tokens and tagged missiles replace computer-managed information. PDF geometry and digital renders have been checked; small-tag readability, paper opacity, model stability and tray capacity still need a physical print/assembly check. A family playtest has not yet been performed.
