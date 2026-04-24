"""Pygame rendering for pymunk shapes.

Pymunk uses y-up coordinates, pygame uses y-down, so we flip y on draw.
"""

import pygame
import pymunk

BG_COLOR = (26, 28, 38)
GROUND_COLOR = (90, 140, 90)
LIMB_COLOR = (220, 200, 110)
JOINT_FILL = (220, 120, 120)
JOINT_EDGE = (255, 180, 180)
TEXT_COLOR = (230, 230, 235)
CHART_BG = (18, 20, 28)
CHART_BORDER = (90, 90, 110)
CHART_BEST_COLOR = (255, 210, 80)
CHART_MEAN_COLOR = (120, 180, 255)
CHART_AXIS_COLOR = (70, 70, 90)


def to_pygame(pos, window_height):
    return int(pos[0]), int(window_height - pos[1])


class Renderer:
    def __init__(self, width=900, height=600, title="Evolution Simulator", screen=None):
        """If a pygame `screen` is supplied, the renderer reuses it; otherwise
        it creates its own display window (legacy CLI behavior)."""
        if screen is None:
            pygame.init()
            self.screen = pygame.display.set_mode((width, height))
            self._owns_display = True
            pygame.display.set_caption(title)
        else:
            self.screen = screen
            self._owns_display = False
        self.width = self.screen.get_width()
        self.height = self.screen.get_height()
        if not pygame.font.get_init():
            pygame.font.init()
        self.font = pygame.font.SysFont("consolas", 16)
        self.small_font = pygame.font.SysFont("consolas", 12)
        self.big_font = pygame.font.SysFont("consolas", 40, bold=True)

    def draw(
        self,
        simulation,
        extra_info=None,
        history=None,
        progress=None,
        banner=None,
        overlay_buttons=None,
    ):
        """Render a frame.

        Optional kwargs (all backwards-compatible):
            progress:   (fraction_0_to_1, label) drawn across the top of the window.
            banner:     text drawn in a centred overlay near the top (e.g. "WINNER!").
            overlay_buttons: list of ui.Button instances drawn last.
        """
        self.screen.fill(BG_COLOR)
        self._draw_world(simulation)

        text_top_offset = 10
        if progress is not None:
            text_top_offset = self._draw_progress(progress) + 10

        if extra_info:
            for i, line in enumerate(extra_info):
                surf = self.font.render(line, True, TEXT_COLOR)
                self.screen.blit(surf, (10, text_top_offset + i * 20))

        if history:
            self._draw_chart(history)

        if banner is not None:
            self._draw_banner(banner)

        if overlay_buttons:
            for btn in overlay_buttons:
                btn.draw(self.screen, self.font, self.small_font)

        pygame.display.flip()

    def _draw_progress(self, progress):
        fraction, label = progress
        fraction = max(0.0, min(1.0, float(fraction)))
        bar_h = 14
        bar_x = 10
        bar_y = 10
        bar_w = self.width - 20 - 290  # leave room for the chart on the right
        pygame.draw.rect(self.screen, (30, 34, 48), (bar_x, bar_y, bar_w, bar_h), border_radius=4)
        pygame.draw.rect(self.screen, CHART_BORDER, (bar_x, bar_y, bar_w, bar_h), 1, border_radius=4)
        fill_w = int((bar_w - 2) * fraction)
        if fill_w > 0:
            pygame.draw.rect(
                self.screen,
                (120, 200, 140),
                (bar_x + 1, bar_y + 1, fill_w, bar_h - 2),
                border_radius=4,
            )
        if label:
            ls = self.small_font.render(label, True, TEXT_COLOR)
            self.screen.blit(ls, (bar_x + 6, bar_y + (bar_h - ls.get_height()) // 2))
        return bar_y + bar_h

    def _draw_banner(self, text):
        surf = self.big_font.render(text, True, CHART_BEST_COLOR)
        pad_x, pad_y = 24, 14
        w = surf.get_width() + pad_x * 2
        h = surf.get_height() + pad_y * 2
        x = (self.width - w) // 2
        y = 80
        bg = pygame.Surface((w, h), pygame.SRCALPHA)
        bg.fill((18, 20, 28, 220))
        self.screen.blit(bg, (x, y))
        pygame.draw.rect(self.screen, CHART_BORDER, (x, y, w, h), 1, border_radius=8)
        self.screen.blit(surf, (x + pad_x, y + pad_y))

    def _draw_world(self, simulation):
        # Pass 1: ground and limb segments.
        for shape in simulation.space.shapes:
            if not isinstance(shape, pymunk.Segment):
                continue
            if shape.body.body_type == pymunk.Body.STATIC:
                a = to_pygame(shape.a, self.height)
                b = to_pygame(shape.b, self.height)
                pygame.draw.line(
                    self.screen,
                    GROUND_COLOR,
                    a,
                    b,
                    max(1, int(shape.radius * 2)),
                )
            else:
                body = shape.body
                a_world = body.local_to_world(shape.a)
                b_world = body.local_to_world(shape.b)
                a_p = to_pygame(a_world, self.height)
                b_p = to_pygame(b_world, self.height)
                pygame.draw.line(
                    self.screen,
                    LIMB_COLOR,
                    a_p,
                    b_p,
                    max(2, int(shape.radius * 2)),
                )

        # Pass 2: joint circles on top, so hinges sit above the limbs.
        for shape in simulation.space.shapes:
            if not isinstance(shape, pymunk.Circle):
                continue
            body = shape.body
            center_world = body.local_to_world(shape.offset)
            center_pg = to_pygame(center_world, self.height)
            r = max(2, int(shape.radius))
            pygame.draw.circle(self.screen, JOINT_FILL, center_pg, r)
            pygame.draw.circle(self.screen, JOINT_EDGE, center_pg, r, 1)

    def _draw_chart(self, history):
        """Draw fitness-over-generations chart in the top-right corner.

        history is a list of GenerationStats.
        """
        if not history:
            return

        cw, ch = 280, 160
        margin = 12
        x0 = self.width - cw - margin
        y0 = margin
        rect = pygame.Rect(x0, y0, cw, ch)
        pygame.draw.rect(self.screen, CHART_BG, rect)
        pygame.draw.rect(self.screen, CHART_BORDER, rect, 1)

        title = self.small_font.render("fitness by generation", True, TEXT_COLOR)
        self.screen.blit(title, (x0 + 6, y0 + 4))

        pad_l, pad_r, pad_t, pad_b = 32, 10, 22, 18
        plot_x = x0 + pad_l
        plot_y = y0 + pad_t
        plot_w = cw - pad_l - pad_r
        plot_h = ch - pad_t - pad_b

        best_vals = [h.best_fitness for h in history]
        mean_vals = [h.mean_fitness for h in history]
        y_max = max(max(best_vals), 1.0)
        y_min = 0.0

        pygame.draw.line(
            self.screen,
            CHART_AXIS_COLOR,
            (plot_x, plot_y + plot_h),
            (plot_x + plot_w, plot_y + plot_h),
        )
        pygame.draw.line(
            self.screen,
            CHART_AXIS_COLOR,
            (plot_x, plot_y),
            (plot_x, plot_y + plot_h),
        )

        n = len(history)

        def points(vals):
            if n == 1:
                return [(plot_x, plot_y + plot_h - (vals[0] / y_max) * plot_h)]
            pts = []
            for i, v in enumerate(vals):
                px = plot_x + (i / (n - 1)) * plot_w
                py = plot_y + plot_h - (v / y_max) * plot_h
                pts.append((px, py))
            return pts

        mean_pts = points(mean_vals)
        best_pts = points(best_vals)
        if len(mean_pts) >= 2:
            pygame.draw.lines(self.screen, CHART_MEAN_COLOR, False, mean_pts, 1)
        if len(best_pts) >= 2:
            pygame.draw.lines(self.screen, CHART_BEST_COLOR, False, best_pts, 2)

        ymax_label = self.small_font.render(f"{y_max:.1f}", True, TEXT_COLOR)
        self.screen.blit(ymax_label, (x0 + 4, plot_y - 4))
        ymin_label = self.small_font.render("0", True, TEXT_COLOR)
        self.screen.blit(ymin_label, (x0 + 4, plot_y + plot_h - 8))
        gen_label = self.small_font.render(f"gen {history[-1].generation}", True, TEXT_COLOR)
        self.screen.blit(gen_label, (plot_x + plot_w - gen_label.get_width(), y0 + ch - pad_b + 2))

        legend_y = y0 + ch - pad_b + 2
        pygame.draw.line(
            self.screen,
            CHART_BEST_COLOR,
            (plot_x, legend_y + 6),
            (plot_x + 14, legend_y + 6),
            2,
        )
        self.screen.blit(self.small_font.render("best", True, TEXT_COLOR), (plot_x + 18, legend_y))
        pygame.draw.line(
            self.screen,
            CHART_MEAN_COLOR,
            (plot_x + 60, legend_y + 6),
            (plot_x + 74, legend_y + 6),
            1,
        )
        self.screen.blit(self.small_font.render("mean", True, TEXT_COLOR), (plot_x + 78, legend_y))

    def close(self):
        if self._owns_display:
            pygame.quit()
