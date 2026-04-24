"""Minimal pygame widget set used by the settings screen and in-game overlays.

Every widget follows the same pattern:
    - constructor stores a pygame.Rect and any config
    - handle_event(event) consumes a single pygame Event and updates internal state
    - draw(surface, font, small_font=None) paints itself onto a surface

Widgets carry no knowledge of layout. The screens that own them are
responsible for placement.
"""

import pygame

COLOR_BG = (26, 28, 38)
COLOR_PANEL = (38, 42, 56)
COLOR_PANEL_ACTIVE = (52, 58, 78)
COLOR_BORDER = (90, 96, 120)
COLOR_BORDER_FOCUS = (180, 200, 255)
COLOR_BORDER_ERROR = (220, 100, 100)
COLOR_TEXT = (230, 232, 240)
COLOR_TEXT_DIM = (150, 155, 170)
COLOR_PRIMARY = (100, 170, 250)
COLOR_PRIMARY_HOVER = (140, 200, 255)
COLOR_PRIMARY_DISABLED = (70, 90, 120)
COLOR_DANGER = (200, 110, 110)
COLOR_DANGER_HOVER = (230, 140, 140)
COLOR_ACCENT = (255, 210, 80)
COLOR_PROGRESS_BG = (30, 34, 48)
COLOR_PROGRESS_FILL = (120, 200, 140)


class Button:
    """Clickable rectangular button with optional disabled state.

    If `icon_fn` is supplied, it is called as `icon_fn(surface, icon_rect)`
    once per draw to paint a small icon on the left side of the button. In
    that case the label is left-aligned next to the icon instead of centered.
    """

    def __init__(
        self, rect, label, on_click, kind="default", enabled=True,
        icon_fn=None, small=False,
    ):
        self.rect = pygame.Rect(rect)
        self.label = label
        self.on_click = on_click
        self.kind = kind  # "default" | "primary" | "danger"
        self.enabled = enabled
        self.icon_fn = icon_fn
        self.small = small  # if True, draw() uses small_font instead of font
        self._hover = False
        self._pressed = False

    def handle_event(self, event):
        if event.type == pygame.MOUSEMOTION:
            self._hover = self.rect.collidepoint(event.pos)
        elif event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
            if self.enabled and self.rect.collidepoint(event.pos):
                self._pressed = True
        elif event.type == pygame.MOUSEBUTTONUP and event.button == 1:
            was_pressed = self._pressed
            self._pressed = False
            if (
                self.enabled
                and was_pressed
                and self.rect.collidepoint(event.pos)
                and self.on_click is not None
            ):
                self.on_click()

    def _colors(self):
        if not self.enabled:
            return COLOR_PRIMARY_DISABLED, COLOR_BORDER, COLOR_TEXT_DIM
        if self.kind == "primary":
            fill = COLOR_PRIMARY_HOVER if self._hover else COLOR_PRIMARY
            return fill, COLOR_BORDER_FOCUS, (15, 20, 30)
        if self.kind == "danger":
            fill = COLOR_DANGER_HOVER if self._hover else COLOR_DANGER
            return fill, COLOR_BORDER, (20, 12, 12)
        fill = COLOR_PANEL_ACTIVE if self._hover else COLOR_PANEL
        return fill, COLOR_BORDER, COLOR_TEXT

    def draw(self, surface, font, small_font=None):
        fill, border, text_col = self._colors()
        pygame.draw.rect(surface, fill, self.rect, border_radius=6)
        pygame.draw.rect(surface, border, self.rect, 1, border_radius=6)

        label_font = small_font if self.small and small_font is not None else font
        label_surf = label_font.render(self.label, True, text_col)

        if self.icon_fn is not None:
            icon_size = min(self.rect.height - 8, 24)
            icon_rect = pygame.Rect(
                self.rect.x + 8,
                self.rect.centery - icon_size // 2,
                icon_size,
                icon_size,
            )
            self.icon_fn(surface, icon_rect)
            lx = icon_rect.right + 6
            ly = self.rect.centery - label_surf.get_height() // 2
        else:
            lx = self.rect.centerx - label_surf.get_width() // 2
            ly = self.rect.centery - label_surf.get_height() // 2
        surface.blit(label_surf, (lx, ly))


class TextInput:
    """Single-line text input with validator.

    `validator(value_str) -> bool`. When invalid, the border reddens and owners
    can disable Start.
    """

    def __init__(self, rect, initial="", validator=None, max_len=24):
        self.rect = pygame.Rect(rect)
        self.value = str(initial)
        self.validator = validator or (lambda _s: True)
        self.max_len = max_len
        self.focused = False
        self._cursor_blink = 0

    def is_valid(self):
        return self.validator(self.value)

    def handle_event(self, event):
        if event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
            self.focused = self.rect.collidepoint(event.pos)
        elif event.type == pygame.KEYDOWN and self.focused:
            if event.key == pygame.K_BACKSPACE:
                self.value = self.value[:-1]
            elif event.key in (pygame.K_RETURN, pygame.K_KP_ENTER, pygame.K_TAB):
                self.focused = False
            elif event.key == pygame.K_ESCAPE:
                self.focused = False
            else:
                ch = event.unicode
                if ch and ch.isprintable() and len(self.value) < self.max_len:
                    self.value += ch

    def draw(self, surface, font, small_font=None):
        self._cursor_blink = (self._cursor_blink + 1) % 60
        if self.focused:
            border = COLOR_BORDER_FOCUS
        elif not self.is_valid():
            border = COLOR_BORDER_ERROR
        else:
            border = COLOR_BORDER
        pygame.draw.rect(surface, COLOR_PANEL, self.rect, border_radius=4)
        pygame.draw.rect(surface, border, self.rect, 1, border_radius=4)

        text_surf = font.render(self.value, True, COLOR_TEXT)
        text_y = self.rect.centery - text_surf.get_height() // 2
        surface.blit(text_surf, (self.rect.x + 6, text_y))
        if self.focused and self._cursor_blink < 30:
            cx = self.rect.x + 6 + text_surf.get_width() + 1
            pygame.draw.line(
                surface,
                COLOR_TEXT,
                (cx, self.rect.y + 4),
                (cx, self.rect.bottom - 4),
                1,
            )


class Checkbox:
    def __init__(self, rect, label, checked=False):
        self.rect = pygame.Rect(rect)
        self.label = label
        self.checked = bool(checked)
        self._hover = False

    def handle_event(self, event):
        if event.type == pygame.MOUSEMOTION:
            self._hover = self.rect.collidepoint(event.pos)
        elif event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
            if self.rect.collidepoint(event.pos):
                self.checked = not self.checked

    def draw(self, surface, font, small_font=None):
        box_size = min(self.rect.height - 4, 22)
        box = pygame.Rect(self.rect.x, self.rect.centery - box_size // 2, box_size, box_size)
        pygame.draw.rect(surface, COLOR_PANEL_ACTIVE if self._hover else COLOR_PANEL, box, border_radius=4)
        pygame.draw.rect(surface, COLOR_BORDER, box, 1, border_radius=4)
        if self.checked:
            pad = 4
            pygame.draw.line(
                surface, COLOR_PRIMARY,
                (box.x + pad, box.centery),
                (box.centerx - 1, box.bottom - pad),
                2,
            )
            pygame.draw.line(
                surface, COLOR_PRIMARY,
                (box.centerx - 1, box.bottom - pad),
                (box.right - pad, box.y + pad),
                2,
            )
        if self.label:
            label_surf = font.render(self.label, True, COLOR_TEXT)
            surface.blit(label_surf, (box.right + 10, self.rect.centery - label_surf.get_height() // 2))


class ProgressBar:
    """Draw-only widget; owner sets .value each frame."""

    def __init__(self, rect, value=0.0, label=None):
        self.rect = pygame.Rect(rect)
        self.value = float(value)
        self.label = label

    def handle_event(self, event):
        pass

    def draw(self, surface, font, small_font=None):
        pygame.draw.rect(surface, COLOR_PROGRESS_BG, self.rect, border_radius=4)
        pygame.draw.rect(surface, COLOR_BORDER, self.rect, 1, border_radius=4)
        v = max(0.0, min(1.0, self.value))
        if v > 0:
            fill_w = int((self.rect.width - 2) * v)
            fill = pygame.Rect(self.rect.x + 1, self.rect.y + 1, fill_w, self.rect.height - 2)
            pygame.draw.rect(surface, COLOR_PROGRESS_FILL, fill, border_radius=4)
        if self.label:
            use_font = small_font or font
            label_surf = use_font.render(self.label, True, COLOR_TEXT)
            lx = self.rect.centerx - label_surf.get_width() // 2
            ly = self.rect.centery - label_surf.get_height() // 2
            surface.blit(label_surf, (lx, ly))


# ---- icons ----

def draw_cog_icon(surface, center, radius, color, hole_color=None):
    """Draw a small gear glyph at `center` with the given outer `radius`.

    Rendered with pygame primitives: a ring of rectangular teeth arranged
    radially, a filled body, and a hollow centre for the axle hole. If
    `hole_color` is None, the hole is omitted.
    """
    import math
    cx, cy = center
    teeth = 8
    tooth_outer_r = radius + max(2, int(radius * 0.30))

    tooth_half_angle = math.pi / teeth * 0.45
    for i in range(teeth):
        angle = (i / teeth) * 2 * math.pi
        a0 = angle - tooth_half_angle
        a1 = angle + tooth_half_angle
        p1 = (cx + math.cos(a0) * radius, cy + math.sin(a0) * radius)
        p2 = (cx + math.cos(a0) * tooth_outer_r, cy + math.sin(a0) * tooth_outer_r)
        p3 = (cx + math.cos(a1) * tooth_outer_r, cy + math.sin(a1) * tooth_outer_r)
        p4 = (cx + math.cos(a1) * radius, cy + math.sin(a1) * radius)
        pygame.draw.polygon(surface, color, [p1, p2, p3, p4])

    pygame.draw.circle(surface, color, (int(cx), int(cy)), int(radius))
    if hole_color is not None:
        hole_r = max(1, int(radius * 0.35))
        pygame.draw.circle(surface, hole_color, (int(cx), int(cy)), hole_r)


# ---- validator helpers (used by settings_screen.py) ----

def positive_int_validator(s):
    try:
        return int(s) > 0
    except ValueError:
        return False


def non_negative_int_validator(s):
    try:
        return int(s) >= 0
    except ValueError:
        return False


def int_validator(s):
    try:
        int(s)
        return True
    except ValueError:
        return False


def float_validator(s):
    try:
        float(s)
        return True
    except ValueError:
        return False


def non_negative_float_validator(s):
    try:
        return float(s) >= 0.0
    except ValueError:
        return False


def positive_float_validator(s):
    try:
        return float(s) > 0.0
    except ValueError:
        return False
