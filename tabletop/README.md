# Space Wars: print-and-play

Bring the 2–4-player game to the table. The kit is designed for ages 10 to adult and does not need the browser game or an internet connection to play.

## Print

Print these files **single-sided on A4 paper at 100% / actual size**, in color:

1. [Rules and assembly guide](rules.pdf) — read this first.
2. [Cards](cards.pdf) — pages 1–15 are the complete 128-card deck and Structure supply. Pages 16–17 are optional drawing masters, not additional playing cards.
3. [Planet mats, tokens, props and flight log](components.pdf) — seven pages. The last page can be copied when the log fills up.
4. [Stellar map board](stellar-board.pdf) — four labeled tiles. Cut between the crop marks and join them in a two-by-two grid, taping the backs together. The finished board is approximately 372 × 283 mm. Its dark background uses substantial ink.

Measure the 50 mm line on a component or board sheet before cutting. You will also need scissors, a pencil and eraser; tape, glue, card, envelopes or opaque sleeves are optional. An adult should help younger players with scissors. Hide card faces with matching opaque backs or sleeves.

Put the assembled stellar map in the center and use the planet mats, cards and flight log around it. Place missile props beside their targets on the map. The map shows the four planets but does **not** determine attack range: the original player turn order does.

Every card has a blank illustration space. Draw on the cards directly, or draw once on each master, photocopy or scan and print the artwork, and attach it to the matching cards. Keep each card's name, cost and rules visible. The rules list every card and its required quantity.

## Editable source

The rulebook text is in [`rules.txt`](rules.txt); card text, counts and page layouts are in [`make-printables.py`](make-printables.py). The board artwork is editable as [`stellar-board.svg`](stellar-board.svg). The PDFs are provided ready to print. To rebuild the cards, components and rules after editing, install Python 3 and Ghostscript's `ps2pdf`, then run from the repository root:

```sh
python3 tabletop/make-printables.py
```

To rebuild the board PDF from its SVG, Python 3 and the Cairo, librsvg, GLib and GObject shared libraries are required:

```sh
python3 tabletop/make-board.py
```

The scripts write PDFs into this folder. They are separate from the browser game and do not run as part of the application. The board adapts the existing stellar map's orbit geometry, colors, planet locations, sun and planet artwork for print.

The rules follow the current digital game as closely as practical: pencil balances, shuffled numbered tokens and a flight log replace computer-managed information. A physical print and family playtest have not yet been performed.
