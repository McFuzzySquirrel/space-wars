#!/usr/bin/env python3
"""Rebuild the standalone A4 printables with Python 3 and Ghostscript (ps2pdf)."""

from pathlib import Path
import ctypes
import importlib.util
import re
import subprocess
import sys
import textwrap

HERE = Path(__file__).resolve().parent
MM = 72 / 25.4
W, H = 210 * MM, 297 * MM
INK = (0.12, 0.19, 0.25)
PALE = (0.90, 0.95, 0.96)
PLANETS = {
    "Hermes": ((0.80, 0.47, 0.32), "Extra Resource/Power draw on your even turns.", 4),
    "Endor": ((0.38, 0.66, 0.49), "Five build sites; Structures cost 130% of printed credits.", 5),
    "Arak": ((0.69, 0.35, 0.42), "40% chance to ignore a Defense; Defense costs 160%.", 4),
    "Gem": ((0.54, 0.49, 0.72), "Structures cost 65%; gain 1 normal credit instead of 2.", 4),
}

# Title, type, copies, price, player-facing effect.
CARDS = [
    ("Metal", "RESOURCE", 20, "", "Pay this Resource when building a Structure."),
    ("Energy", "RESOURCE", 20, "", "Pay this Resource to build or launch a weapon."),
    ("Crystal", "RESOURCE", 20, "", "Pay to build a Structure or use a Greenhouse."),
    ("Supply Cache", "POWER", 4, "", "Draw one additional Resource/Power card."),
    ("Overcharge", "POWER", 4, "", "Your next attack this turn deals 1 extra damage."),
    ("Breach", "POWER", 4, "", "Your next attack this turn ignores 1 Defense."),
    ("Shield", "POWER", 4, "", "Gain 1 Defense until the start of your next turn."),
    ("1 Credit", "CREDIT DRAW", 12, "", "Add 1 to your credit balance, then discard this card."),
    ("5 Credits", "CREDIT DRAW", 12, "", "Add 5 to your credit balance, then discard this card."),
    ("10 Credits", "CREDIT DRAW", 12, "", "Add 10 to your credit balance, then discard this card."),
    ("Pulse Cannon", "WEAPON", 4, "Metal 1 + 3 credits", "Discard 1 Energy to attack an adjacent planet or site for 2 immediate damage."),
    ("Attack Missile", "WEAPON", 4, "Energy 2, Crystal 1 + 10 credits", "Launch for 3 delayed damage. Every launch costs 1 Energy. First launch has no extra recipe cost; later launches add 1 Energy and 1 Crystal."),
    ("Ablative Plating", "DEFENSE", 4, "Energy 1 + 3 credits", "While installed, gain 1 Defense."),
    ("Deflector Array", "DEFENSE", 4, "Metal 1, Crystal 2 + 10 credits", "Destroy this to redirect an incoming planet strike to a random adjacent living player."),
    ("Credit Foundry", "ECONOMY", 4, "Crystal 1, Energy 1 + 15 credits", "Draw one extra credit card at the start of your turn."),
    ("Mine", "ECONOMY", 4, "Metal 1, Energy 1 + 15 credits", "Draw one extra Resource/Power card at the start of your turn."),
    ("Recycling Centre", "UTILITY", 4, "Metal 2, Crystal 1 + 10 credits", "On salvage, recover one extra original Resource, up to the amount paid."),
    ("Survey Array", "UTILITY", 4, "Crystal 1 + 3 credits", "Choose your normal Resource/Power draw from the top two cards, plus one per extra Survey Array. Return unchosen cards in order."),
    ("Greenhouse", "UTILITY", 4, "Metal 2 + 5 credits", "As your Main action, discard 1 Crystal to gain 1 life, up to 4."),
]

def load_artwork():
    """Render the browser's own SVG symbols and card paths onto printable images."""
    spec = importlib.util.spec_from_file_location("board_renderer", HERE / "make-board.py")
    board = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(board)
    cairo, rsvg, gobject, glib = map(board.library, ("cairo", "rsvg-2", "gobject-2.0", "glib-2.0"))
    bind, ptr, rect = board.bind, board.PTR, board.Rectangle
    surface_new = bind(cairo, "cairo_image_surface_create", ptr, ctypes.c_int, ctypes.c_int, ctypes.c_int)
    surface_data = bind(cairo, "cairo_image_surface_get_data", ctypes.POINTER(ctypes.c_ubyte), ptr)
    stride = bind(cairo, "cairo_image_surface_get_stride", ctypes.c_int, ptr)
    flush = bind(cairo, "cairo_surface_flush", None, ptr)
    surface_destroy = bind(cairo, "cairo_surface_destroy", None, ptr)
    create = bind(cairo, "cairo_create", ptr, ptr)
    destroy = bind(cairo, "cairo_destroy", None, ptr)
    rgb = bind(cairo, "cairo_set_source_rgb", None, ptr, ctypes.c_double, ctypes.c_double, ctypes.c_double)
    paint = bind(cairo, "cairo_paint", None, ptr)
    new_handle = bind(rsvg, "rsvg_handle_new_from_data", ptr, ctypes.c_char_p, ctypes.c_size_t, ctypes.POINTER(ptr))
    render = bind(rsvg, "rsvg_handle_render_document", ctypes.c_int, ptr, ptr, ctypes.POINTER(rect), ctypes.POINTER(ptr))
    unref = bind(gobject, "g_object_unref", None, ptr)
    error_free = bind(glib, "g_error_free", None, ptr)
    html = (HERE.parent / "public/index.html").read_text()
    js = (HERE.parent / "public/client.js").read_text()
    path_section = js.split("function cardArtwork(name)", 1)[1].split("const path =", 1)[0]
    paths = {quoted or bare: path for quoted, bare, path in re.findall(
        r"^\s*(?:'([^']+)'|(\w+)): '([^']+)'", path_section, re.MULTILINE)}

    def checked(error, fallback):
        if error.value:
            message = ctypes.cast(error, ctypes.POINTER(board.GError)).contents.message.decode("utf-8", "replace")
            error_free(error)
            raise RuntimeError(message)
        raise RuntimeError(fallback)

    result = {}
    for title, kind, *_ in CARDS:
        if kind in ("RESOURCE", "POWER"):
            body, viewbox = f'<path d="{paths[title]}"/>', "0 0 64 64"
        else:
            symbol = "cost-space-credits" if kind == "CREDIT DRAW" else "structure-" + title.lower().replace(" ", "-")
            found = re.search(r'<symbol id="' + re.escape(symbol) + r'" viewBox="([^"]+)">(.*?)</symbol>', html)
            if not found:
                raise RuntimeError(f"Missing game artwork: {symbol}")
            viewbox, body = found.groups()
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}">'
               '<style>path,circle{fill:#345a52}.structure-detail{fill:#f4dfb4}'
               '.cost-facet{fill:none;stroke:#f4dfb4;stroke-width:1.5}</style>' + body + '</svg>').encode()
        error = ptr()
        handle = new_handle(svg, len(svg), ctypes.byref(error))
        if not handle:
            checked(error, f"Could not load artwork for {title}")
        surface = surface_new(0, 96, 96)
        context = create(surface)
        try:
            rgb(context, 0.79, 0.87, 0.84)
            paint(context)
            viewport = rect(0, 0, 96, 96)
            if not render(handle, context, ctypes.byref(viewport), ctypes.byref(error)):
                checked(error, f"Could not render artwork for {title}")
            flush(surface)
            data = surface_data(surface)
            row_stride = stride(surface)
            pixels = bytearray()
            for y in range(96):
                for x in range(96):
                    offset = y * row_stride + x * 4
                    if sys.byteorder == "little":
                        pixels.extend((data[offset + 2], data[offset + 1], data[offset]))
                    else:
                        pixels.extend((data[offset + 1], data[offset + 2], data[offset + 3]))
            result[title] = pixels.hex()
        finally:
            destroy(context)
            surface_destroy(surface)
            unref(handle)
    return result


def escape(value):
    return str(value).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


class Document:
    def __init__(self):
        self.pages = []
        self.lines = []

    def page(self):
        if self.lines:
            self.pages.append(self.lines)
        self.lines = ["gsave"]

    def command(self, value):
        self.lines.append(value)

    def color(self, rgb):
        self.command("%.3f %.3f %.3f setrgbcolor" % rgb)

    def rect(self, x, y, width, height, fill=None, stroke=INK, line=0.6):
        self.command(f"{line:.2f} setlinewidth")
        if fill:
            self.color(fill)
            self.command(f"newpath {x:.2f} {H-y-height:.2f} {width:.2f} {height:.2f} rectfill")
        if stroke:
            self.color(stroke)
            self.command(f"newpath {x:.2f} {H-y-height:.2f} {width:.2f} {height:.2f} rectstroke")

    def line(self, x1, y1, x2, y2, color=INK, width=0.6):
        self.color(color)
        self.command(f"{width:.2f} setlinewidth newpath {x1:.2f} {H-y1:.2f} moveto {x2:.2f} {H-y2:.2f} lineto stroke")

    def fold(self, x1, y1, x2, y2):
        self.command("[4 3] 0 setdash")
        self.line(x1, y1, x2, y2, width=0.7)
        self.command("[] 0 setdash")

    def circle(self, x, y, radius, fill, stroke=INK):
        self.color(fill)
        self.command(f"newpath {x:.2f} {H-y:.2f} {radius:.2f} 0 360 arc fill")
        if stroke:
            self.color(stroke)
            self.command(f"newpath {x:.2f} {H-y:.2f} {radius:.2f} 0 360 arc stroke")

    def polygon(self, points, fill):
        path = " ".join(
            f"{x:.2f} {H-y:.2f} {'moveto' if index == 0 else 'lineto'}"
            for index, (x, y) in enumerate(points)
        )
        self.color(fill)
        self.command(f"newpath {path} closepath gsave fill grestore")
        self.color(INK)
        self.command("stroke")

    def text(self, x, y, value, size=10, bold=False, color=INK):
        self.color(color)
        font = "Helvetica-Bold" if bold else "Helvetica"
        self.command(f"/{font} findfont {size:.2f} scalefont setfont {x:.2f} {H-y:.2f} moveto ({escape(value)}) show")

    def wrapped(self, x, y, value, width, size=9, leading=12, bold=False):
        lines = textwrap.wrap(value, width=width, break_long_words=False, break_on_hyphens=False)
        for line in lines:
            self.text(x, y, line, size, bold)
            y += leading
        return y

    def save(self, output):
        if self.lines:
            self.pages.append(self.lines)
            self.lines = []
        ps = [f"%!PS-Adobe-3.0\n%%Pages: {len(self.pages)}\n%%BoundingBox: 0 0 596 842\n",
              "<< /PageSize [595.2756 841.8898] >> setpagedevice\n"]
        for number, page in enumerate(self.pages, 1):
            ps.extend((f"%%Page: {number} {number}\n", "\n".join(page), "\ngrestore showpage\n"))
        ps.append("%%EOF\n")
        subprocess.run(["ps2pdf", "-dAutoRotatePages=/None", "-", str(HERE / output)],
                       input="".join(ps).encode("ascii"), check=True)


def heading(doc, title, subtitle):
    doc.text(12 * MM, 13 * MM, title, 17, True)
    doc.text(12 * MM, 20 * MM, subtitle, 8.5)
    doc.line(12 * MM, 23 * MM, 198 * MM, 23 * MM)


def card(doc, data, x, y, artwork):
    title, kind, _, price, effect = data
    width, height = 63 * MM, 88 * MM
    doc.rect(x, y, width, height, fill=(0.12, 0.22, 0.29), stroke=INK, line=0.6)
    doc.rect(x, y + 12 * MM, width, 46 * MM, fill=(0.79, 0.87, 0.84), stroke=None)
    doc.circle(x + 52 * MM, y + 22 * MM, 6 * MM, (0.93, 0.78, 0.54), stroke=None)
    doc.polygon([(x, y + 49 * MM), (x + 13 * MM, y + 43 * MM),
                 (x + 26 * MM, y + 48 * MM), (x + 43 * MM, y + 41 * MM),
                 (x + width, y + 48 * MM), (x + width, y + 58 * MM),
                 (x, y + 58 * MM)], (0.38, 0.58, 0.55))
    for sx, sy in ((5, 17), (12, 26), (56, 35), (7, 37), (47, 15)):
        doc.circle(x + sx * MM, y + sy * MM, 0.5 * MM, (0.99, 0.97, 0.81), stroke=None)
    doc.command(f"gsave {x + 12.5 * MM:.2f} {H - y - 54 * MM:.2f} translate {38 * MM:.2f} {38 * MM:.2f} scale")
    doc.command(f"96 96 8 [96 0 0 -96 0 96] {{<{artwork[title]}>}} false 3 colorimage grestore")
    doc.text(x + 3 * MM, y + 4.3 * MM, kind, 6.5, True, color=(0.74, 0.91, 0.87))
    doc.text(x + 3 * MM, y + 9.4 * MM, title, 10.5 if len(title) < 17 else 9, True, color=(1, 1, 1))
    doc.rect(x + 2 * MM, y + 55 * MM, 59 * MM, 29 * MM, fill=(0.97, 0.97, 0.91), stroke=INK)
    if price:
        doc.text(x + 4 * MM, y + 59 * MM, price, 6.9, True)
    start = 64 if price else 60
    doc.wrapped(x + 4 * MM, y + start * MM, effect, 39, size=7.6, leading=9)
    doc.text(x + 3 * MM, y + 86.8 * MM, "SPACE WARS  /  " + kind, 6, True, color=(0.78, 0.90, 0.87))


def make_cards():
    doc = Document()
    artwork = load_artwork()
    full = [card_data for card_data in CARDS for _ in range(card_data[2])]
    for index, data in enumerate(full):
        slot = index % 9
        if slot == 0:
            doc.page()
            doc.text(10 * MM, 7.5 * MM, "PLAYING CARDS - cut along the outlines", 8, True)
        x = (10.5 + (slot % 3) * 63) * MM
        y = (10 + (slot // 3) * 88) * MM
        card(doc, data, x, y, artwork)
    doc.save("cards.pdf")


def make_mat(doc, name, color, ability, sites):
    doc.page()
    doc.rect(10 * MM, 10 * MM, 190 * MM, 265 * MM, fill=(0.10, 0.19, 0.25), stroke=INK)
    doc.circle(166 * MM, 45 * MM, 28 * MM, color, stroke=None)
    doc.circle(158 * MM, 37 * MM, 12 * MM, tuple(min(1, c + 0.13) for c in color), stroke=None)
    for sx, sy in ((16, 20), (89, 17), (119, 48), (22, 56), (188, 70), (102, 62)):
        doc.circle(sx * MM, sy * MM, 0.7 * MM, (0.9, 0.93, 0.83), stroke=None)
    doc.text(15 * MM, 23 * MM, name.upper(), 19, True, color=(1, 1, 1))
    doc.rect(15 * MM, 30 * MM, 112 * MM, 29 * MM, fill=(0.95, 0.96, 0.89))
    doc.wrapped(19 * MM, 37 * MM, ability, 43, size=9.5, leading=13, bold=True)
    doc.text(19 * MM, 53 * MM, "LIFE:  4    3    2    1    0", 11, True)
    doc.text(15 * MM, 70 * MM, "SITES  /  Place cards alongside; tuck paid Resources underneath.", 9, True, color=(1, 1, 1))
    for index in range(sites):
        col, row = index % 2, index // 2
        x, y = (15 + col * 90) * MM, (76 + row * 22) * MM
        doc.rect(x, y, 85 * MM, 18 * MM, fill=PALE)
        doc.text(x + 3 * MM, y + 7 * MM, f"SITE {index + 1}", 10, True)
        doc.text(x + 3 * MM, y + 14 * MM, "Structure / overlay: __________________", 7.5)
    doc.rect(15 * MM, 146 * MM, 85 * MM, 32 * MM, fill=(0.96, 0.94, 0.85))
    doc.text(19 * MM, 153 * MM, "PRIVATE CREDITS", 10, True)
    doc.text(19 * MM, 161 * MM, "Balance: __________________", 9)
    doc.text(19 * MM, 170 * MM, "Use the removable privacy cover.", 8)
    doc.rect(105 * MM, 146 * MM, 85 * MM, 32 * MM, fill=(0.96, 0.94, 0.85))
    doc.text(109 * MM, 153 * MM, "OWN TURN COUNT", 10, True)
    doc.text(109 * MM, 161 * MM, "Count: ____________________", 9)
    doc.text(109 * MM, 170 * MM, "Hermes draws extra on even turns.", 8)
    doc.rect(15 * MM, 184 * MM, 175 * MM, 52 * MM, fill=(0.91, 0.95, 0.92))
    doc.text(19 * MM, 192 * MM, "STATUS & TURN CHECKLIST", 10, True)
    doc.text(19 * MM, 200 * MM, "1  Resolve due missiles; remove expired Shield.", 9)
    doc.text(19 * MM, 208 * MM, "2  Collect income and draws; optional Power (one).", 9)
    doc.text(19 * MM, 216 * MM, "3  One Main action; optional ordinary trades; end turn.", 9)
    doc.text(19 * MM, 225 * MM, "First launch used? Place its marker here until turn ends.", 8.5, True)
    doc.text(15 * MM, 253 * MM, "PUBLIC: life, sites and statuses  /  PRIVATE: cards and credits", 8.5, True, color=(1, 1, 1))
    doc.text(15 * MM, 265 * MM, "SPACE WARS  /  PLANET MAT", 8, True, color=(0.77, 0.89, 0.86))
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)


def token(doc, x, y, label, color, detail=""):
    doc.circle(x, y, 10 * MM, color)
    doc.text(x - 6.8 * MM, y + 1 * MM, label, 8.5, True)
    if detail:
        doc.text(x - 7 * MM, y + 5 * MM, detail, 6)


def make_components():
    doc = Document()
    for name, (color, ability, sites) in PLANETS.items():
        make_mat(doc, name, color, ability, sites)

    doc.page()
    heading(doc, "CHANCE & STATUS", "Cut on solid outlines; laminate or mount on card if desired.")
    doc.text(12 * MM, 33 * MM, "CHANCE: 1-4 = Arak succeeds; 1-5 / 6-10 = random direction", 9, True)
    for index in range(10):
        token(doc, (24 + (index % 5) * 38) * MM, (48 + (index // 5) * 26) * MM,
              str(index + 1), (0.96, 0.91, 0.75), "CHANCE")
    doc.text(12 * MM, 91 * MM, "STATUS: place on a player's mat while active", 10, True)
    statuses = [("SHIELD", (0.72, 0.86, 0.96)), ("BREACH", (0.95, 0.79, 0.73)),
                ("BOOST", (0.97, 0.90, 0.68)), ("LAUNCH", (0.78, 0.91, 0.79))]
    for row, (label, color) in enumerate(statuses):
        for col in range(4):
            token(doc, (24 + col * 45) * MM, (105 + row * 29) * MM, label, color,
                  "USED" if label == "LAUNCH" else "")
    doc.text(12 * MM, 232 * MM, "BOOST = Overcharge. LAUNCH USED = first launch used this turn.", 9)
    doc.text(12 * MM, 240 * MM, "Keep captured missile tags after clearing turn status.", 9)
    doc.text(12 * MM, 248 * MM, "Back all ten chance counters identically with opaque card.", 9, True)
    doc.text(12 * MM, 256 * MM, "Shake all ten in an opaque bag; tip one out without feeling for it.", 9)
    doc.text(12 * MM, 264 * MM, "Reveal it, then return it and shake again before the next draw.", 9)
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)

    doc.page()
    heading(doc, "CHANCE BACKS & SEAT ORDER", "Glue identical opaque backs to all ten chance faces.")
    for index in range(10):
        token(doc, (24 + (index % 5) * 38) * MM, (44 + (index // 5) * 26) * MM,
              "STAR", (0.66, 0.76, 0.77), "BACK")
    doc.text(12 * MM, 84 * MM, "SEATS: keep original order, including eliminated launchers with strikes.", 9, True)
    for index in range(4):
        token(doc, (24 + index * 45) * MM, 100 * MM, f"SEAT {index + 1}", (0.86, 0.90, 0.75))
    doc.text(12 * MM, 121 * MM, "Assign each seat marker to a planet. Use spare paper for turn counts.", 9)
    doc.text(12 * MM, 133 * MM, "CHANCE BACKING: print on opaque card, or line with opaque material.", 9, True)
    doc.text(12 * MM, 141 * MM, "Check against light; use an opaque bag so cut edges cannot guide draws.", 9)
    doc.text(12 * MM, 156 * MM, "CARD BACKS: use matching opaque sleeves, or glue the same opaque", 9, True)
    doc.text(12 * MM, 164 * MM, "backing to every card in each hidden deck. Check against light.", 9)
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)
    doc.save("components.pdf")


def calibration(doc):
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)


def illustration(doc, x, y, labels, kind):
    """A small, numbered assembly sequence."""
    for i, label in enumerate(labels):
        px = x + i * 58 * MM
        doc.rect(px, y, 52 * MM, 35 * MM, fill=(0.91, 0.95, 0.93))
        doc.circle(px + 7 * MM, y + 7 * MM, 4 * MM, (0.96, 0.80, 0.55))
        doc.text(px + 5.7 * MM, y + 8.3 * MM, str(i + 1), 8, True)
        if kind == "rocket" and i == 0:
            doc.rect(px + 16 * MM, y + 14 * MM, 24 * MM, 13 * MM, fill=(0.8, 0.9, 0.87))
            for dx in (16, 24, 32):
                doc.polygon([(px + dx*MM, y + 14*MM), (px + (dx+4)*MM, y + 7*MM),
                             (px + (dx+8)*MM, y + 14*MM)], (0.8, 0.9, 0.87))
            doc.fold(px+24*MM, y+14*MM, px+24*MM, y+27*MM)
            doc.fold(px+32*MM, y+14*MM, px+32*MM, y+27*MM)
        elif kind == "rocket":
            doc.rect(px + 17 * MM, y + 24 * MM, 21 * MM, 4 * MM, fill=(0.76, 0.84, 0.78))
            doc.rect(px+23*MM, y+15*MM, 8*MM, 9*MM, fill=(0.8, 0.9, 0.87))
            doc.polygon([(px+23*MM,y+15*MM),(px+27*MM,y+7*MM),(px+31*MM,y+15*MM)], (0.86, 0.72, 0.55))
            if i == 2:
                doc.polygon([(px+23*MM,y+19*MM),(px+19*MM,y+24*MM),(px+23*MM,y+24*MM)], (0.86, 0.72, 0.55))
        elif kind == "standee":
            doc.rect(px+16*MM, y+9*MM, 24*MM if i == 0 else 12*MM, 17*MM, fill=(0.8, 0.9, 0.87))
            if i == 0:
                doc.fold(px+28*MM, y+9*MM, px+28*MM, y+26*MM)
                doc.fold(px+16*MM, y+22*MM, px+40*MM, y+22*MM)
            else:
                doc.circle(px+22*MM, y+15*MM, 3*MM, (0.45, 0.68, 0.72))
                if i == 2:
                    doc.line(px+12*MM, y+26*MM, px+32*MM, y+26*MM, width=2)
        else:
            if i == 0:
                for dx, dy in ((0, 0), (8, 0), (16, 0), (8, -8), (8, 8)):
                    doc.rect(px+(17+dx)*MM, y+(15+dy)*MM, 8*MM, 8*MM, fill=(0.8, 0.9, 0.87))
            else:
                doc.rect(px+19*MM, y+13*MM, 18*MM, 13*MM, fill=(0.8, 0.9, 0.87))
                doc.line(px+22*MM, y+10*MM, px+40*MM, y+10*MM)
                doc.line(px+40*MM, y+10*MM, px+37*MM, y+13*MM)
        doc.text(px + 3 * MM, y + 33 * MM, label, 7.5, True)


def instructions(doc):
    doc.page()
    heading(doc, "PAPERCRAFT / START HERE", "Print A4 at 100%; measure the test line. Adult help with scissors.")
    doc.wrapped(12 * MM, 32 * MM, "Solid outlines = cut. Dashed lines = fold. Leave glue tabs attached. Score folds lightly before folding. Use glue or tape; let glue dry. Use card or double paper for strength.", 94, 9, 12)
    doc.text(12 * MM, 51 * MM, "ROCKET  /  make up to 8, or use the 8 flat arrows instead", 10, True)
    illustration(doc, 12 * MM, 57 * MM, ("CUT + SCORE", "FOLD + GLUE", "BASE + FINS"), "rocket")
    doc.wrapped(12 * MM, 99 * MM, "1 Cut one body, three fins and one base, including the two solid slits between feet B. Score dashed lines. 2 Fold the three body panels into a triangular tube; glue tab A under the opposite edge. Fold the nose triangles inward and tape their sloping edges together.", 94, 9, 12)
    doc.wrapped(12 * MM, 123 * MM, "3 Fold feet B out; glue to the marked center of the base. Fold each fin's tab C; glue one fin to each lower body face. Point base arrow toward the target. Clip the five selected tags to the base or keep them immediately beside it.", 94, 9, 12)
    doc.text(12 * MM, 157 * MM, "STANDEES  /  Structures and planets", 10, True)
    illustration(doc, 12 * MM, 163 * MM, ("CUT + SCORE", "GLUE BACKS", "SPREAD FEET"), "standee")
    doc.wrapped(12 * MM, 205 * MM, "Cut the rectangle, fold the center line, glue the picture halves back-to-back, but do not glue the feet. Fold the two feet outward and tape to scrap card for a wider base. Keep site numbers, cards, overlays and tucked payments visible.", 94, 9, 12)
    doc.wrapped(12 * MM, 239 * MM, "Flat play: use arrows and tags without rockets; Structure cards, mats and labeled status counters work without scenery or standees. Back hidden decks and chance counters with opaque material.", 94, 9, 12)
    calibration(doc)

    doc.page()
    heading(doc, "STORAGE & MISSILE KEY", "Keep all tags for each missile together, for example with a paper clip.")
    doc.text(12 * MM, 34 * MM, "TRAYS / decks, separate discards and tokens", 10, True)
    illustration(doc, 12 * MM, 40 * MM, ("CUT + SCORE", "FOLD WALLS", "GLUE TABS"), "tray")
    doc.wrapped(12 * MM, 83 * MM, "1 Cut the outer outline and score dashed lines. 2 Raise all four walls. 3 Fold the four tabs inward and glue to the inside of the adjacent side walls. Reinforce the base with card. Interior is 70 x 95 mm; walls are 20 mm high.", 94, 9, 12)
    doc.wrapped(12 * MM, 108 * MM, "Cards are 63 x 88 mm. Card and sleeve thickness varies: divide a tall deck or enlarge/copy the tray if needed. Keep Resource/Power and credit discards in their separate labeled trays.", 94, 9, 12)
    doc.text(12 * MM, 137 * MM, "PRIVATE CREDIT COVER", 10, True)
    doc.wrapped(12 * MM, 144 * MM, "Cut each rectangle, fold on both dashed lines into a three-sided screen; stand it around your balance. Line with opaque card if light reveals writing. Keep hands and credit balances private.", 94, 9, 12)
    doc.text(12 * MM, 169 * MM, "MISSILE / select FIVE tags for each arrow or rocket", 10, True)
    doc.wrapped(12 * MM, 177 * MM, "FROM planet + TO planet + PLANET or SITE 1-5 + DAMAGE 3 or 4 + BREACH YES or NO. Place between those planets, pointing to TO; tags identify crossed or opposite routes. Captured modifiers stay with the missile.", 94, 9, 12)
    doc.wrapped(12 * MM, 205 * MM, "Resolve at the start of the FROM launcher's next seat slot, even if eliminated. A target's elimination cancels missiles aimed at it. At impact a Deflector may redirect to a random adjacent living player, including the launcher; do not trigger another Deflector. Remove after resolution.", 94, 9, 12)
    doc.wrapped(12 * MM, 242 * MM, "Mark LAUNCH USED on the player's mat after their first launch; clear at turn end. Eight sets cover ordinary one-pending-per-player play plus spares; copy a tag sheet if an unusual situation needs more.", 94, 9, 12)
    calibration(doc)


def rocket(doc, x, y):
    m = MM
    # Three body faces with fold-out feet, a side glue tab and a triangular nose.
    doc.polygon([(x, y + 15*m), (x + 7.5*m, y), (x + 15*m, y + 15*m),
                 (x + 22.5*m, y), (x + 30*m, y + 15*m),
                 (x + 37.5*m, y), (x + 45*m, y + 15*m),
                 (x + 50*m, y + 15*m), (x + 50*m, y + 55*m),
                 (x + 45*m, y + 55*m), (x + 45*m, y + 62*m),
                 (x, y + 62*m)], (0.82, 0.90, 0.88))
    for col in range(3):
        doc.fold(x + col * 15*m, y + 15*m, x + (col + 1) * 15*m, y + 15*m)
        if col:
            doc.fold(x + col*15*m, y + 15*m, x + col*15*m, y + 62*m)
        doc.fold(x + col*15*m, y + 55*m, x + (col+1)*15*m, y + 55*m)
        doc.circle(x + (col*15+7.5)*m, y + 30*m, 3*m, (0.45, 0.68, 0.72))
        doc.text(x + (col*15+5)*m, y + 60*m, "B", 7, True)
    for col in (1, 2):
        doc.line(x + col*15*m, y + 55*m, x + col*15*m, y + 62*m, width=1.1)
    doc.fold(x + 45*m, y + 15*m, x + 45*m, y + 55*m)
    doc.text(x + 46*m, y + 36*m, "A", 7, True)
    doc.text(x + 4*m, y + 50*m, "ROCKET", 7, True)
    # Three separate fins, each with a glue tab.
    for col in range(3):
        fx = x + col*17*m
        fy = y + 67*m
        doc.polygon([(fx, fy), (fx + 4*m, fy), (fx + 15*m, fy + 20*m),
                     (fx, fy + 20*m)], (0.90, 0.70, 0.51))
        doc.fold(fx + 4*m, fy, fx + 4*m, fy + 20*m)
        doc.text(fx + m, fy + 16*m, "C", 6, True)
    bx, by = x + 55*m, y + 20*m
    doc.rect(bx, by, 32*m, 32*m, fill=(0.85, 0.92, 0.89))
    doc.polygon([(bx + 8.5*m, by + 21*m), (bx + 16*m, by + 8*m),
                 (bx + 23.5*m, by + 21*m)], (0.56, 0.74, 0.72))
    doc.text(bx + 4*m, by + 29*m, "POINT TO", 6, True)
    doc.text(bx + 3*m, by + 17*m, "B", 6, True)
    doc.text(bx + 26*m, by + 17*m, "B", 6, True)
    doc.text(bx + 15*m, by + 25*m, "B", 6, True)


def flat_arrow(doc, x, y):
    m = MM
    doc.polygon([(x, y), (x + 61*m, y), (x + 75*m, y + 10*m),
                 (x + 61*m, y + 20*m), (x, y + 20*m)], (0.78, 0.88, 0.87))
    doc.text(x + 3*m, y + 7*m, "FROM  >  TO", 9, True)
    doc.text(x + 3*m, y + 14*m, "KEEP FIVE TAGS BESIDE", 7, True)
    doc.text(x + 3*m, y + 18*m, "Point toward target", 6.5)


def marker(doc, x, y, top, bottom, width):
    doc.rect(x, y, width, 10 * MM, fill=(0.97, 0.95, 0.86), stroke=INK, line=0.5)
    doc.text(x + 1.2 * MM, y + 3.5 * MM, top, 5.8, True)
    doc.text(x + 1.2 * MM, y + 8 * MM, bottom, 7, True)


def marker_sheet(doc, number):
    doc.page()
    heading(doc, f"MISSILE TAG SETS {number * 4 + 1}-{number * 4 + 4}", "One FROM, TO, target, damage and Breach tag per missile.")
    names = list(PLANETS)
    for group in range(4):
        y = (34 + group * 56) * MM
        doc.text(12 * MM, y, f"SET {number * 4 + group + 1}  /  cut apart and keep this set together", 8, True)
        for i, name in enumerate(names):
            marker(doc, (12 + i * 23) * MM, y + 3 * MM, "FROM", name.upper(), 23 * MM)
            marker(doc, (104 + i * 23) * MM, y + 3 * MM, "TO", name.upper(), 23 * MM)
        choices = [("TARGET", "PLANET")] + [("TARGET", f"SITE {i}") for i in range(1, 6)]
        choices += [("DAMAGE", "3"), ("DAMAGE", "4"), ("BREACH", "YES"), ("BREACH", "NO")]
        for i, (top, bottom) in enumerate(choices):
            marker(doc, (12 + i * 18.4) * MM, y + 15 * MM, top, bottom, 18.4 * MM)
    calibration(doc)


def structure_sheet(doc, buildings, artwork, number):
    doc.page()
    heading(doc, f"STRUCTURE STANDEES {number + 1}/4", "Cut rectangles; fold center, glue pictures, spread feet.")
    for i, data in enumerate(buildings):
        title = data[0]
        x, y = (12 + (i % 3) * 62) * MM, (32 + (i // 3) * 76) * MM
        doc.rect(x, y, 58 * MM, 65 * MM, fill=(0.79, 0.87, 0.84))
        doc.fold(x + 29 * MM, y, x + 29 * MM, y + 65 * MM)
        doc.fold(x, y + 56 * MM, x + 58 * MM, y + 56 * MM)
        for side in range(2):
            sx = x + side * 29 * MM
            doc.command(f"gsave {sx + 3 * MM:.2f} {H - y - 34 * MM:.2f} translate {23 * MM:.2f} {23 * MM:.2f} scale")
            doc.command(f"96 96 8 [96 0 0 -96 0 96] {{<{artwork[title]}>}} false 3 colorimage grestore")
            for n, line in enumerate(textwrap.wrap(title, width=17)):
                doc.text(sx + 2 * MM, y + (40 + 4 * n) * MM, line, 6.2, True)
            doc.text(sx + 8 * MM, y + 62 * MM, "FOOT", 6, True)
    calibration(doc)


def tray(doc, label):
    doc.page()
    heading(doc, label.upper() + " TRAY", "Inside 70 x 95 mm; wall height 20 mm. Cut solid; fold dashed.")
    x, y, m = 60 * MM, 65 * MM, MM
    # Side walls and top/bottom walls with four corner glue tabs.
    doc.polygon([(x, y - 20*m), (x + 70*m, y - 20*m),
                 (x + 80*m, y - 20*m), (x + 80*m, y),
                 (x + 90*m, y), (x + 90*m, y + 95*m),
                 (x + 80*m, y + 95*m), (x + 80*m, y + 115*m),
                 (x - 10*m, y + 115*m), (x - 10*m, y + 95*m),
                 (x - 20*m, y + 95*m), (x - 20*m, y),
                 (x - 10*m, y), (x - 10*m, y - 20*m)],
                (0.87, 0.93, 0.89))
    for a, b, c, d in ((0,0,70,0), (0,95,70,95), (0,0,0,95), (70,0,70,95),
                       (0,-20,0,0), (70,-20,70,0), (0,95,0,115), (70,95,70,115)):
        doc.fold(x+a*m, y+b*m, x+c*m, y+d*m)
    for tx, ty in ((-9,-8),(72,-8),(-9,108),(72,108)):
        doc.text(x+tx*m, y+ty*m, "GLUE", 6, True)
    doc.text(x + 5*m, y + 45*m, label.upper(), 9 if len(label) > 18 else 12, True)
    doc.text(x + 5*m, y + 54*m, "70 x 95 mm interior", 9)
    doc.text(12*m, 227*m, "Fold tabs inside the adjacent walls; reinforce the bottom with card.", 9)
    calibration(doc)


def make_props():
    doc = Document()
    instructions(doc)
    for page in range(4):
        doc.page()
        heading(doc, f"ROCKETS & FLAT ARROWS {page + 1}/4", "Each sheet makes two rockets AND two flat alternatives.")
        rocket(doc, 12 * MM, 35 * MM)
        rocket(doc, 107 * MM, 35 * MM)
        flat_arrow(doc, 15 * MM, 151 * MM)
        flat_arrow(doc, 110 * MM, 151 * MM)
        doc.text(12 * MM, 191 * MM, "Body A: side glue tab  /  B: feet to base  /  C: fin glue tabs", 9, True)
        doc.text(12 * MM, 201 * MM, "Tape nose edges together. Put chosen missile tags beside or on base.", 9)
        calibration(doc)
    for page in range(2):
        marker_sheet(doc, page)
    artwork = load_artwork()
    structures = [data for data in CARDS if data[1] in ("WEAPON", "DEFENSE", "ECONOMY", "UTILITY") for _ in range(data[2])]
    for page in range(4):
        structure_sheet(doc, structures[page * 9:(page + 1) * 9], artwork, page)
    doc.page()
    heading(doc, "PLANET SCENERY", "Optional: fold and glue back-to-back, then spread feet.")
    for i, (name, (color, _, _)) in enumerate(PLANETS.items()):
        x, y = (12 + (i % 2) * 94) * MM, (36 + (i // 2) * 94) * MM
        doc.rect(x, y, 86 * MM, 80 * MM, fill=(0.87, 0.93, 0.90))
        doc.fold(x + 43 * MM, y, x + 43 * MM, y + 80 * MM)
        doc.fold(x, y + 70 * MM, x + 86 * MM, y + 70 * MM)
        for side in range(2):
            cx = x + (21.5 + 43 * side) * MM
            doc.circle(cx, y + 32 * MM, 16 * MM, color)
            doc.circle(cx - 5 * MM, y + 26 * MM, 6 * MM, tuple(min(1, c + .16) for c in color), stroke=None)
            doc.text(cx - 11 * MM, y + 57 * MM, name.upper(), 8, True)
            doc.text(cx - 5 * MM, y + 77 * MM, "FOOT", 6, True)
    doc.text(12 * MM, 241 * MM, "Scenery is optional; map position never changes attack range.", 9, True)
    calibration(doc)
    doc.page()
    heading(doc, "GEOMETRIC PLANETS", "Four optional 20 mm cube planets. Cut solid; fold dashed.")
    for i, (name, (color, _, _)) in enumerate(PLANETS.items()):
        x, y, m = (12 + (i % 2) * 94) * MM, (36 + (i // 2) * 91) * MM, MM
        outline = [(20,0),(40,0),(40,20),(85,20),(85,40),(40,40),
                   (40,60),(20,60),(20,40),(0,40),(0,20),(20,20)]
        doc.polygon([(x+a*m, y+b*m) for a,b in outline], color)
        for a,b,c,d in ((20,20,40,20),(20,40,40,40),
                        (20,20,20,40),(40,20,40,40),(60,20,60,40),(80,20,80,40)):
            doc.fold(x+a*m, y+b*m, x+c*m, y+d*m)
        for col in range(4):
            cx = x+(col*20+10)*m
            doc.circle(cx, y+28*m, 5*m, tuple(min(1, c + .18) for c in color), stroke=None)
            doc.text(x+(col*20+1)*m, y+37*m, name.upper(), 5.8, True)
        doc.text(x+81*m, y+31*m, "A", 6, True)
        doc.text(x+22*m, y+12*m, "TOP", 7, True)
        doc.text(x+22*m, y+52*m, "BASE", 7, True)
    doc.wrapped(12 * MM, 237 * MM, "Fold four faces around; glue tab A inside the first face. Fold TOP and BASE inward and tape their free edges shut. Stand on BASE. The flat planet standees are an alternative.", 94, 9, 12)
    calibration(doc)
    doc.page()
    heading(doc, "SHIELDS & EXPLOSIONS", "Labeled shapes remain distinct without color.")
    for i in range(4):
        x, y = (17 + i * 46) * MM, 44 * MM
        doc.polygon([(x, y), (x + 30*MM, y), (x + 30*MM, y + 16*MM),
                     (x + 15*MM, y + 30*MM), (x, y + 16*MM)], (0.69, 0.83, 0.91))
        doc.text(x + 4*MM, y + 14*MM, "SHIELD", 8, True)
        x, y = (17 + i * 46) * MM, 95 * MM
        doc.polygon([(x+15*MM,y), (x+19*MM,y+9*MM), (x+30*MM,y+5*MM),
                     (x+24*MM,y+16*MM), (x+31*MM,y+23*MM), (x+19*MM,y+22*MM),
                     (x+15*MM,y+32*MM), (x+10*MM,y+22*MM), (x,y+25*MM),
                     (x+6*MM,y+16*MM), (x,y+7*MM), (x+11*MM,y+9*MM)], (0.96, 0.78, 0.54))
        doc.text(x + 3*MM, y + 17*MM, "IMPACT", 7, True)
    doc.text(12 * MM, 152 * MM, "SHIELD marks the temporary Power; IMPACT is decorative.", 9)
    doc.text(12 * MM, 161 * MM, "Keep Structure Defense and all card payments visible.", 9)
    calibration(doc)
    for label in ("Resource / Power deck", "Credit deck", "Resource / Power discard", "Credit discard", "Token storage"):
        tray(doc, label)
    doc.page()
    heading(doc, "PRIVATE CREDIT SCREENS", "Four removable three-sided screens; line with opaque card.")
    for i in range(4):
        x, y = 12 * MM, (34 + i * 50) * MM
        doc.rect(x, y, 184 * MM, 40 * MM, fill=(0.79, 0.87, 0.84))
        doc.fold(x + 40 * MM, y, x + 40 * MM, y + 40 * MM)
        doc.fold(x + 144 * MM, y, x + 144 * MM, y + 40 * MM)
        doc.text(x + 60 * MM, y + 17 * MM, "PRIVATE CREDITS", 12, True)
        doc.text(x + 59 * MM, y + 25 * MM, "Fold sides back to stand", 8)
    calibration(doc)
    doc.save("props.pdf")


def make_rules():
    doc = Document()
    source = (HERE / "rules.txt").read_text(encoding="ascii")
    y = 0
    page_number = 0
    paragraphs = source.splitlines()
    for index, paragraph in enumerate(paragraphs):
        is_heading = bool(paragraph) and paragraph == paragraph.upper() and any(c.isalpha() for c in paragraph)
        if not paragraph:
            y += 6
            continue
        lines = textwrap.wrap(paragraph, width=88, break_long_words=False, break_on_hyphens=False)
        needed = len(lines) * 14
        if is_heading and index + 1 < len(paragraphs):
            following = textwrap.wrap(paragraphs[index + 1], width=88, break_long_words=False, break_on_hyphens=False)
            needed += 4 + len(following) * 14
        if y == 0 or y + needed > H - 35 * MM:
            doc.page()
            page_number += 1
            doc.text(15 * MM, 12 * MM, "SPACE WARS  /  TABLETOP RULES", 9, True)
            doc.text(180 * MM, 12 * MM, f"PAGE {page_number}", 8)
            doc.line(15 * MM, 15 * MM, 195 * MM, 15 * MM)
            y = 23 * MM
        for line in lines:
            doc.text(15 * MM, y, line, 10.5, is_heading)
            y += 14
        if is_heading:
            y += 4
    doc.save("rules.pdf")


if __name__ == "__main__":
    if sys.argv[1:] == ["--rules"]:
        make_rules()
        print("Created rules.pdf.")
    elif not sys.argv[1:]:
        make_cards()
        make_components()
        make_props()
        print("Created cards.pdf, components.pdf and props.pdf (use --rules for rules.pdf).")
    else:
        raise SystemExit("Usage: make-printables.py [--rules]")
