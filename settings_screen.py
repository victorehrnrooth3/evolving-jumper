"""Pygame settings form. One function: show_settings().

All CONFIG knobs are editable here with per-field descriptions, inline
validation, a Reset Defaults button, a primary Start Evolution button, and a
Quit button. Start is disabled while any field is invalid.
"""

import pygame

import ui

WINDOW_SIZE = (900, 600)

TITLE_COLOR = (255, 210, 80)
SUBTITLE_COLOR = (180, 200, 255)


# Field spec ----------------------------------------------------------------

def _build_field_specs(best_genome_exists):
    """Return an ordered list of dicts describing each settings field.

    Each dict has: key, label, kind ("int"|"float"|"bool"), default,
    validator, description.
    """
    float_non_neg = ui.non_negative_float_validator
    float_pos = ui.positive_float_validator
    float_any = ui.float_validator
    int_non_neg = ui.non_negative_int_validator
    int_pos = ui.positive_int_validator
    int_any = ui.int_validator

    specs = [
        # GA / runtime params
        dict(
            key="pop_size", label="pop_size", kind="int", default=100,
            validator=int_pos,
            description="Creatures evaluated per generation.",
            column=0,
        ),
        dict(
            key="elite_count", label="elite_count", kind="int", default=10,
            validator=int_pos,
            description="Top performers copied verbatim and used as parents.",
            column=0,
        ),
        dict(
            key="mutation_sigma", label="mutation_sigma", kind="float", default=0.15,
            validator=float_non_neg,
            description="Stddev of Gaussian noise added to each child gene.",
            column=0,
        ),
        dict(
            key="n_generations", label="n_generations", kind="int", default=500,
            validator=int_pos,
            description="How many generations to evolve.",
            column=0,
        ),
        dict(
            key="duration", label="duration", kind="float", default=4.0,
            validator=float_pos,
            description="Seconds of physics per fitness evaluation.",
            column=0,
        ),
        dict(
            key="seed", label="seed", kind="int", default=0,
            validator=int_any,
            description="RNG seed. Negative = random each run.",
            column=0,
        ),
        dict(
            key="use_multiprocessing", label="use_multiprocessing", kind="bool", default=True,
            validator=None,
            description="Parallel fitness eval across CPU cores.",
            column=0,
        ),
        dict(
            key="warm_start_copies", label="warm_start_copies", kind="int", default=5,
            validator=int_non_neg,
            description="Population slots seeded with a saved best.",
            column=0,
        ),

        # Fitness params
        dict(
            key="parsimony_coeff", label="parsimony_coeff", kind="float", default=0.0,
            validator=float_non_neg,
            description="Fitness penalty per extra joint beyond the root.",
            column=1,
        ),
        dict(
            key="airborne_threshold", label="airborne_threshold", kind="float", default=10.0,
            validator=float_pos,
            description="Px clearance at which the lift multiplier saturates.",
            column=1,
        ),
        dict(
            key="lift_weight", label="lift_weight", kind="float", default=1.0,
            validator=float_non_neg,
            description="Weight on peak clearance-weighted CoM lift.",
            column=1,
        ),
        dict(
            key="bootstrap_weight", label="bootstrap_weight", kind="float", default=0.05,
            validator=float_non_neg,
            description="Tiny gradient from raw CoM rise; helps cold-start.",
            column=1,
        ),
        dict(
            key="integrated_bonus", label="integrated_bonus", kind="float", default=0.0,
            validator=float_non_neg,
            description="Weight on time-integrated lift. 0 disables it.",
            column=1,
        ),
        dict(
            key="max_clearance_weight", label="max_clearance_weight", kind="float", default=1.0,
            validator=float_non_neg,
            description="Weight on peak clearance (current primary driver).",
            column=1,
        ),
    ]

    if best_genome_exists:
        specs.append(
            dict(
                key="warm_start", label="warm_start", kind="bool", default=False,
                validator=None,
                description="Continue from the saved best_genome.npy.",
                column=1,
            )
        )

    return specs


def _coerce(kind, value_str):
    if kind == "int":
        return int(value_str)
    if kind == "float":
        return float(value_str)
    raise ValueError(kind)


def _wrap_text(text, font, max_width):
    """Greedy word wrap. Returns a list of lines that each render <= max_width
    pixels in `font`. Preserves single-space separation. Falls back to
    character-splitting very long words."""
    words = text.split()
    if not words:
        return [""]
    lines = []
    current = ""
    for word in words:
        candidate = word if not current else current + " " + word
        if font.size(candidate)[0] <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            # If a single word doesn't fit, hard-split it.
            if font.size(word)[0] > max_width:
                buf = ""
                for ch in word:
                    if font.size(buf + ch)[0] > max_width and buf:
                        lines.append(buf)
                        buf = ch
                    else:
                        buf += ch
                current = buf
            else:
                current = word
    if current:
        lines.append(current)
    return lines


# Main function -------------------------------------------------------------

def show_settings(screen, initial_config, best_genome_exists):
    """Run the settings screen event loop.

    Returns (new_config_dict, action) where action is 'start' or 'quit'.
    """
    clock = pygame.time.Clock()
    font = pygame.font.SysFont("consolas", 15)
    small_font = pygame.font.SysFont("consolas", 12)
    title_font = pygame.font.SysFont("consolas", 28, bold=True)
    subtitle_font = pygame.font.SysFont("consolas", 16)

    width, height = screen.get_size()

    specs = _build_field_specs(best_genome_exists)

    # Resolve starting values: prefer initial_config when present, else default.
    def resolve_initial(spec):
        if initial_config is not None and spec["key"] in initial_config:
            return initial_config[spec["key"]]
        return spec["default"]

    # Build widgets. Layout: two columns; per row, label + input on one line,
    # description wrapped on the line(s) below. Per-row heights are computed
    # from the wrapped description so long strings never overflow.
    left_col_x = 20
    right_col_x = width // 2 + 10
    col_width_left = right_col_x - left_col_x - 10
    col_width_right = width - right_col_x - 20
    form_top = 90

    label_w = 180
    input_w = 110
    input_h = 24
    desc_line_h = 13
    row_pad = 8

    widgets = {}   # key -> widget
    field_rows = []  # (spec, label_pos, input_widget, desc_lines, desc_top, desc_max_w)

    col_ys = [form_top, form_top]
    for spec in specs:
        col = spec["column"]
        x = left_col_x if col == 0 else right_col_x
        col_w = col_width_left if col == 0 else col_width_right
        row_y = col_ys[col]

        label_pos = (x, row_y + 5)
        input_x = x + label_w
        input_y = row_y
        value = resolve_initial(spec)

        if spec["kind"] == "bool":
            cb = ui.Checkbox(
                pygame.Rect(input_x, input_y, col_w - label_w - 6, input_h),
                label="enabled" if value else "disabled",
                checked=bool(value),
            )
            widgets[spec["key"]] = cb
            input_widget = cb
        else:
            ti = ui.TextInput(
                pygame.Rect(input_x, input_y, input_w, input_h),
                initial=str(value),
                validator=spec["validator"],
            )
            widgets[spec["key"]] = ti
            input_widget = ti

        desc_max_w = col_w - 4
        desc_lines = _wrap_text(spec["description"], small_font, desc_max_w)
        desc_top = row_y + input_h + 4
        row_height = input_h + 4 + len(desc_lines) * desc_line_h + row_pad
        col_ys[col] += row_height

        field_rows.append((spec, label_pos, input_widget, desc_lines, desc_top, desc_max_w))

    form_bottom = max(col_ys)

    # Buttons
    btn_h = 36
    btn_y = height - btn_h - 16

    action = {"value": None}

    def click_start():
        action["value"] = "start"

    def click_quit():
        action["value"] = "quit"

    def click_reset():
        for s in specs:
            w = widgets[s["key"]]
            if s["kind"] == "bool":
                w.checked = bool(s["default"])
                w.label = "enabled" if w.checked else "disabled"
            else:
                w.value = str(s["default"])

    start_btn = ui.Button(pygame.Rect(width - 200, btn_y, 180, btn_h),
                          "Start Evolution", click_start, kind="primary")
    reset_btn = ui.Button(pygame.Rect(width - 410, btn_y, 200, btn_h),
                          "Reset to Defaults", click_reset)
    quit_btn = ui.Button(pygame.Rect(20, btn_y, 100, btn_h),
                         "Quit", click_quit, kind="danger")

    buttons = [start_btn, reset_btn, quit_btn]

    def all_valid():
        for s in specs:
            if s["kind"] == "bool":
                continue
            if not widgets[s["key"]].is_valid():
                return False
        return True

    while True:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                return dict(initial_config or {}), "quit"
            for w in widgets.values():
                w.handle_event(event)
            # Keep checkbox label in sync after interaction
            for s in specs:
                if s["kind"] == "bool":
                    w = widgets[s["key"]]
                    w.label = "enabled" if w.checked else "disabled"
            for b in buttons:
                b.handle_event(event)

        start_btn.enabled = all_valid()

        if action["value"] == "start" and all_valid():
            new_config = dict(initial_config or {})
            for s in specs:
                w = widgets[s["key"]]
                if s["kind"] == "bool":
                    new_config[s["key"]] = bool(w.checked)
                else:
                    new_config[s["key"]] = _coerce(s["kind"], w.value)
            if not best_genome_exists:
                new_config.setdefault("warm_start", False)
            return new_config, "start"
        if action["value"] == "quit":
            return dict(initial_config or {}), "quit"

        # --- render ---
        screen.fill(ui.COLOR_BG)

        title_surf = title_font.render("Evolution Simulator", True, TITLE_COLOR)
        screen.blit(title_surf, ((width - title_surf.get_width()) // 2, 20))
        sub = subtitle_font.render(
            "Configure the run, then press Start Evolution",
            True, SUBTITLE_COLOR,
        )
        screen.blit(sub, ((width - sub.get_width()) // 2, 60))

        for spec, label_pos, widget, desc_lines, desc_top, _desc_max_w in field_rows:
            label_surf = font.render(spec["label"], True, ui.COLOR_TEXT)
            screen.blit(label_surf, label_pos)

            widget.draw(screen, font, small_font)

            if spec["kind"] != "bool" and not widget.is_valid():
                desc_color = ui.COLOR_BORDER_ERROR
            else:
                desc_color = ui.COLOR_TEXT_DIM

            line_x = label_pos[0]
            for i, line in enumerate(desc_lines):
                line_surf = small_font.render(line, True, desc_color)
                screen.blit(line_surf, (line_x, desc_top + i * 13))

        for b in buttons:
            b.draw(screen, font, small_font)

        if not start_btn.enabled:
            warn = small_font.render(
                "Some fields are invalid (red border). Fix them to start.",
                True, ui.COLOR_BORDER_ERROR,
            )
            screen.blit(warn, (width // 2 - warn.get_width() // 2, btn_y - 18))

        pygame.display.flip()
        clock.tick(60)
