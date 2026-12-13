#!/usr/bin/env python3
"""Rebuild the standalone A4 printables with Python 3 and Ghostscript (ps2pdf)."""

from pathlib import Path
import ctypes
import importlib.util
import re
import subprocess
import sys
import tempfile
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
    ("Attack Missile", "WEAPON", 4, "Energy 2, Crystal 1 + 10 credits", "Discard 1 Energy to launch for 3 delayed damage. First launch is free; later launches also cost half the recipe, rounded up."),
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
            rgb(context, 1, 1, 1)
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
        with tempfile.TemporaryDirectory() as temp:
            ps = Path(temp) / "print.ps"
            with ps.open("w", encoding="ascii") as file:
                file.write(f"%!PS-Adobe-3.0\n%%Pages: {len(self.pages)}\n%%BoundingBox: 0 0 596 842\n")
                file.write("<< /PageSize [595.2756 841.8898] >> setpagedevice\n")
                for number, page in enumerate(self.pages, 1):
                    file.write(f"%%Page: {number} {number}\n")
                    file.write("\n".join(page))
                    file.write("\ngrestore showpage\n")
                file.write("%%EOF\n")
            subprocess.run(["ps2pdf", "-dAutoRotatePages=/None", str(ps), str(HERE / output)], check=True)


def heading(doc, title, subtitle):
    doc.text(12 * MM, 13 * MM, title, 17, True)
    doc.text(12 * MM, 20 * MM, subtitle, 8.5)
    doc.line(12 * MM, 23 * MM, 198 * MM, 23 * MM)


def card(doc, data, x, y, artwork):
    title, kind, _, price, effect = data
    width, height = 63 * MM, 88 * MM
    border = (0.24, 0.35, 0.40)
    doc.rect(x, y, width, height, fill=(1, 1, 1), stroke=border, line=0.8)
    color = (0.82, 0.91, 0.91) if kind in ("RESOURCE", "POWER", "CREDIT DRAW") else (0.96, 0.88, 0.73)
    doc.rect(x, y, width, 16 * MM, fill=color, stroke=None)
    doc.text(x + 3 * MM, y + 5.2 * MM, kind, 7.3, True)
    doc.text(x + 3 * MM, y + 11.6 * MM, title, 11 if len(title) < 17 else 9.5, True)
    if price:
        doc.text(x + 3 * MM, y + 20 * MM, price, 7.2, True)
    else:
        doc.text(x + 3 * MM, y + 20 * MM, "Draw and play according to the rules", 7.2)
    doc.command(f"gsave {x + 17.5 * MM:.2f} {H - y - 51 * MM:.2f} translate {28 * MM:.2f} {28 * MM:.2f} scale")
    doc.command(f"96 96 8 [96 0 0 -96 0 96] {{<{artwork[title]}>}} false 3 colorimage grestore")
    doc.rect(x + 3 * MM, y + 23 * MM, 57 * MM, 28 * MM, stroke=(0.60, 0.67, 0.69), line=0.45)
    doc.wrapped(x + 3 * MM, y + 56 * MM, effect, 39, size=8, leading=10)
    doc.text(x + 3 * MM, y + 84.5 * MM, "SPACE WARS  /  " + kind, 7, True, color=(0.34, 0.40, 0.43))


def make_cards():
    doc = Document()
    artwork = load_artwork()
    full = [card_data for card_data in CARDS for _ in range(card_data[2])]
    for index, data in enumerate(full):
        slot = index % 9
        if slot == 0:
            doc.page()
            doc.text(10 * MM, 7 * MM, "PLAYING CARDS - cut along the outlines", 8, True)
        x = (10.5 + (slot % 3) * 63) * MM
        y = (10 + (slot // 3) * 88) * MM
        card(doc, data, x, y, artwork)
    doc.save("cards.pdf")


def make_mat(doc, name, color, ability, sites):
    doc.page()
    heading(doc, name.upper(), "PLANET MAT  |  Set life to 3  |  Keep your hand private")
    doc.circle(35 * MM, 48 * MM, 15 * MM, color)
    doc.circle(30 * MM, 43 * MM, 5 * MM, tuple(min(1, c + 0.19) for c in color), stroke=None)
    doc.wrapped(57 * MM, 36 * MM, ability, 42, size=11, leading=15, bold=True)
    doc.text(57 * MM, 55 * MM, "Life:  4  /  3  /  2  /  1  /  0", 11, True)
    doc.text(12 * MM, 76 * MM, "BUILD SITES", 12, True)
    doc.text(12 * MM, 83 * MM, "Place Structures beside the mat; tuck paid Resources underneath.", 9)
    for index in range(sites):
        col, row = index % 2, index // 2
        x, y = (12 + col * 94) * MM, (89 + row * 25) * MM
        doc.rect(x, y, 88 * MM, 20 * MM, fill=PALE)
        doc.text(x + 4 * MM, y + 8 * MM, f"SITE {index + 1}", 10, True)
        doc.text(x + 4 * MM, y + 15 * MM, "Structure: ______________________", 8)
    doc.text(12 * MM, 177 * MM, "CREDITS", 11, True)
    doc.text(12 * MM, 184 * MM, "Write your current balance here or on spare paper:", 9)
    doc.rect(12 * MM, 189 * MM, 86 * MM, 18 * MM)
    doc.text(106 * MM, 177 * MM, "OWN TURN COUNT", 11, True)
    doc.text(106 * MM, 184 * MM, "Hermes: extra draw on even turns.", 8.5)
    doc.rect(106 * MM, 189 * MM, 92 * MM, 18 * MM)
    doc.text(12 * MM, 220 * MM, "STATUS", 11, True)
    doc.text(12 * MM, 228 * MM, "Shield: +1 Defense until your next turn starts.", 9)
    doc.text(12 * MM, 235 * MM, "Overcharge / Breach: next attack this turn only.", 9)
    doc.text(12 * MM, 250 * MM, "Turn: due missiles > remove Shield > draw > Power > main action.", 9, True)
    doc.text(12 * MM, 265 * MM, "SPACE WARS  /  PRINT AT 100% ON A4", 8)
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
    heading(doc, "CHANCE & STATUS TOKENS", "Cut out circles. Mix chance tokens face down before drawing.")
    doc.text(12 * MM, 33 * MM, "CHANCE: 1-4 = Arak succeeds; 1-5 / 6-10 = random direction", 9.5, True)
    for index in range(10):
        token(doc, (24 + (index % 5) * 38) * MM, (48 + (index // 5) * 26) * MM,
              str(index + 1), (0.96, 0.91, 0.75), "CHANCE")
    doc.text(12 * MM, 91 * MM, "STATUS: place on a player's mat while active", 10, True)
    statuses = [("SHIELD", (0.72, 0.86, 0.96)), ("BREACH", (0.95, 0.79, 0.73)),
                ("BOOST", (0.97, 0.90, 0.68)), ("TURN", (0.78, 0.91, 0.79))]
    for row, (label, color) in enumerate(statuses):
        for col in range(4):
            token(doc, (24 + col * 45) * MM, (105 + row * 29) * MM, label, color)
    doc.text(12 * MM, 236 * MM, "BOOST means Overcharge. Shields remain until their owner's next turn.", 9)
    doc.text(12 * MM, 244 * MM, "The turn marker is optional; the seat order never changes.", 9)
    doc.text(12 * MM, 263 * MM, "A pencil, eraser and paper are useful for life, credits and flight notes.", 9)
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)

    doc.page()
    heading(doc, "PAPER PROPS", "Cut rectangles, fold on the middle line and glue backs together; spread the feet.")
    doc.text(12 * MM, 31 * MM, "Use rockets to show pending flights. Explosions are decorative.", 9)
    for row in range(2):
        for col in range(2):
            x, y = (12 + col * 94) * MM, (38 + row * 67) * MM
            doc.rect(x, y, 86 * MM, 58 * MM)
            doc.line(x + 43 * MM, y, x + 43 * MM, y + 58 * MM, color=(0.55, 0.55, 0.55))
            for dx in (21.5, 64.5):
                cx = x + dx * MM
                doc.polygon([(cx, y + 5 * MM), (cx + 7 * MM, y + 15 * MM),
                             (cx + 7 * MM, y + 31 * MM), (cx + 12 * MM, y + 38 * MM),
                             (cx + 5 * MM, y + 36 * MM), (cx, y + 40 * MM),
                             (cx - 5 * MM, y + 36 * MM), (cx - 12 * MM, y + 38 * MM),
                             (cx - 7 * MM, y + 31 * MM), (cx - 7 * MM, y + 15 * MM)],
                            (0.85, 0.91, 0.95))
                doc.circle(cx, y + 22 * MM, 3 * MM, (0.38, 0.63, 0.76))
                doc.text(cx - 8 * MM, y + 45 * MM, "MISSILE", 7, True)
                doc.text(cx - 10 * MM, y + 53 * MM, "FOLD FOOT", 6)
            doc.line(x, y + 47 * MM, x + 86 * MM, y + 47 * MM, color=(0.55, 0.55, 0.55))
    for index in range(4):
        token(doc, (24 + index * 46) * MM, 197 * MM, "IMPACT", (0.98, 0.79, 0.55))
    doc.text(12 * MM, 226 * MM, "The missile's actual target, damage and timing go on the flight log.", 9)
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)

    doc.page()
    heading(doc, "FLIGHT LOG", "One row per missile, in launch order. Cross it out after impact.")
    doc.wrapped(12 * MM, 32 * MM, "Record the launching seat and fixed target, planet or site number, damage including any Overcharge, and whether Breach applies. Resolve at the start of the launcher's next seat slot.", 100, 9, 12)
    columns = [12, 39, 67, 100, 134, 155, 176, 198]
    labels = ["Order", "Launcher", "Target", "Planet/site", "Damage", "Breach?", "Resolved"]
    top = 51 * MM
    doc.rect(columns[0] * MM, top, (columns[-1] - columns[0]) * MM, 200 * MM)
    for pos in columns[1:-1]:
        doc.line(pos * MM, top, pos * MM, top + 200 * MM)
    for i, label in enumerate(labels):
        doc.text((columns[i] + 1) * MM, top + 6 * MM, label, 7, True)
    for row in range(1, 21):
        doc.line(columns[0] * MM, top + row * 10 * MM, columns[-1] * MM, top + row * 10 * MM)
    doc.text(12 * MM, 261 * MM, "Make extra copies of this page if needed.", 9)
    doc.line(12 * MM, 277 * MM, 62 * MM, 277 * MM, width=1.2)
    doc.text(12 * MM, 283 * MM, "Test line: 50 mm", 8)
    doc.save("components.pdf")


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
    make_cards()
    make_components()
    make_rules()
    print("Created cards.pdf, components.pdf and rules.pdf.")
