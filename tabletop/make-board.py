#!/usr/bin/env python3
"""Tile the editable stellar map onto four A4 pages using Cairo and librsvg."""

import ctypes
import ctypes.util
from pathlib import Path

HERE = Path(__file__).resolve().parent
MM = 72 / 25.4
TILE_W = 186 * MM
TILE_H = TILE_W * 760 / 1000
LEFT, TOP = 12 * MM, 38 * MM
PTR = ctypes.c_void_p
DOUBLE = ctypes.c_double


class Rectangle(ctypes.Structure):
    _fields_ = [("x", DOUBLE), ("y", DOUBLE), ("width", DOUBLE), ("height", DOUBLE)]


class GError(ctypes.Structure):
    _fields_ = [("domain", ctypes.c_uint), ("code", ctypes.c_int), ("message", ctypes.c_char_p)]


def library(name):
    path = ctypes.util.find_library(name)
    if not path:
        raise RuntimeError(f"Missing library: {name}")
    return ctypes.CDLL(path)


def bind(lib, name, result, *arguments):
    function = getattr(lib, name)
    function.restype = result
    function.argtypes = arguments
    return function


def main():
    cairo, rsvg, gobject, glib = map(library, ("cairo", "rsvg-2", "gobject-2.0", "glib-2.0"))
    create_surface = bind(cairo, "cairo_pdf_surface_create", PTR, ctypes.c_char_p, DOUBLE, DOUBLE)
    create_context = bind(cairo, "cairo_create", PTR, PTR)
    status = bind(cairo, "cairo_status", ctypes.c_int, PTR)
    status_string = bind(cairo, "cairo_status_to_string", ctypes.c_char_p, ctypes.c_int)
    surface_status = bind(cairo, "cairo_surface_status", ctypes.c_int, PTR)
    surface_finish = bind(cairo, "cairo_surface_finish", None, PTR)
    surface_destroy = bind(cairo, "cairo_surface_destroy", None, PTR)
    destroy_context = bind(cairo, "cairo_destroy", None, PTR)
    rgb = bind(cairo, "cairo_set_source_rgb", None, PTR, DOUBLE, DOUBLE, DOUBLE)
    font = bind(cairo, "cairo_select_font_face", None, PTR, ctypes.c_char_p, ctypes.c_int, ctypes.c_int)
    font_size = bind(cairo, "cairo_set_font_size", None, PTR, DOUBLE)
    move = bind(cairo, "cairo_move_to", None, PTR, DOUBLE, DOUBLE)
    line = bind(cairo, "cairo_line_to", None, PTR, DOUBLE, DOUBLE)
    text = bind(cairo, "cairo_show_text", None, PTR, ctypes.c_char_p)
    rect = bind(cairo, "cairo_rectangle", None, PTR, DOUBLE, DOUBLE, DOUBLE, DOUBLE)
    save = bind(cairo, "cairo_save", None, PTR)
    restore = bind(cairo, "cairo_restore", None, PTR)
    clip = bind(cairo, "cairo_clip", None, PTR)
    translate = bind(cairo, "cairo_translate", None, PTR, DOUBLE, DOUBLE)
    stroke = bind(cairo, "cairo_stroke", None, PTR)
    width = bind(cairo, "cairo_set_line_width", None, PTR, DOUBLE)
    show_page = bind(cairo, "cairo_show_page", None, PTR)
    new_handle = bind(rsvg, "rsvg_handle_new_from_file", PTR, ctypes.c_char_p, ctypes.POINTER(PTR))
    render = bind(rsvg, "rsvg_handle_render_document", ctypes.c_int, PTR, PTR, ctypes.POINTER(Rectangle), ctypes.POINTER(PTR))
    unref = bind(gobject, "g_object_unref", None, PTR)
    error_free = bind(glib, "g_error_free", None, PTR)

    def checked_error(error, fallback):
        if error.value:
            message = ctypes.cast(error, ctypes.POINTER(GError)).contents.message.decode("utf-8", "replace")
            error_free(error)
            raise RuntimeError(message)
        raise RuntimeError(fallback)

    error = PTR()
    handle = new_handle(str(HERE / "stellar-board.svg").encode(), ctypes.byref(error))
    if not handle:
        checked_error(error, "Could not load stellar-board.svg")
    surface = create_surface(str(HERE / "stellar-board.pdf").encode(), 210 * MM, 297 * MM)
    ctx = create_context(surface)
    viewport = Rectangle(0, 0, TILE_W * 2, TILE_H * 2)

    def label(x, y, value, size=10, bold=False):
        rgb(ctx, 0.12, 0.19, 0.25)
        font(ctx, b"sans", 0, int(bold))
        font_size(ctx, size)
        move(ctx, x, y)
        text(ctx, value.encode())

    try:
        for row in range(2):
            for col in range(2):
                tile = ("TOP" if row == 0 else "BOTTOM") + " " + ("LEFT" if col == 0 else "RIGHT")
                label(LEFT, 13 * MM, "SPACE WARS  /  STELLAR MAP BOARD", 16, True)
                label(LEFT, 22 * MM, f"{tile}  -  print at 100% on A4, single-sided", 10, True)
                label(LEFT, 29 * MM, "Cut between the crop marks and join the matching edges.", 9)

                save(ctx)
                rect(ctx, LEFT, TOP, TILE_W, TILE_H)
                clip(ctx)
                translate(ctx, LEFT - col * TILE_W, TOP - row * TILE_H)
                if not render(handle, ctx, ctypes.byref(viewport), ctypes.byref(error)):
                    checked_error(error, "Could not render stellar-board.svg")
                restore(ctx)

                rgb(ctx, 0.12, 0.19, 0.25)
                width(ctx, 0.6)
                right, bottom = LEFT + TILE_W, TOP + TILE_H
                for x in (LEFT, right):
                    for y1, y2 in ((TOP - 4 * MM, TOP - MM), (bottom + MM, bottom + 4 * MM)):
                        move(ctx, x, y1)
                        line(ctx, x, y2)
                for y in (TOP, bottom):
                    for x1, x2 in ((LEFT - 4 * MM, LEFT - MM), (right + MM, right + 4 * MM)):
                        move(ctx, x1, y)
                        line(ctx, x2, y)
                stroke(ctx)
                label(LEFT, 192 * MM, "Arrange the four tiles:", 9, True)
                label(LEFT, 199 * MM, "TOP LEFT  |  TOP RIGHT", 9)
                label(LEFT, 205 * MM, "BOTTOM LEFT  |  BOTTOM RIGHT", 9)
                label(LEFT, 216 * MM, "Place tagged missile arrows between launcher and target.", 9)
                label(LEFT, 223 * MM, "Attack range follows player turn order, not map positions.", 9, True)
                move(ctx, LEFT, 277 * MM)
                line(ctx, LEFT + 50 * MM, 277 * MM)
                stroke(ctx)
                label(LEFT, 283 * MM, "Test line: 50 mm", 8)
                show_page(ctx)
        result = status(ctx)
        if result:
            raise RuntimeError(status_string(result).decode())
        surface_finish(surface)
        result = surface_status(surface)
        if result:
            raise RuntimeError(status_string(result).decode())
    finally:
        destroy_context(ctx)
        surface_destroy(surface)
        unref(handle)
    print("Created stellar-board.pdf.")


if __name__ == "__main__":
    main()
