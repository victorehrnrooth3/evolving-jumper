"""Top-level application.

Runs a state machine: SETTINGS -> LIVE_EVOLUTION -> WINNER. Evolution runs on
a daemon thread so the main thread can keep pygame responsive and replay every
historical best-of-run genome exactly once in FIFO order.

Design goals:
  * Every best-of-run is rendered at least once (queue is FIFO, never skipped).
  * No episode is ever cut off mid-playback; the queue is only polled at the
    end of an episode.
  * Quit and Re-run always work, even while evolution is still running.
"""

import math
import os
import pickle
import queue
import threading
import time
from multiprocessing import Pool

import numpy as np
import pygame

import settings_screen
import ui
from creature import genome_size_for
from evolution import GeneticAlgorithm
from renderer import Renderer
from simulation import Simulation


WINDOW_SIZE = (900, 600)

BEST_GENOME_PATH = "best_genome.npy"
HISTORY_PATH = "history.pkl"

DEFAULT_CONFIG = {
    "pop_size": 100,
    "elite_count": 10,
    "mutation_sigma": 0.15,
    "n_generations": 500,
    "duration": 4.0,
    "parsimony_coeff": 0.0,
    "airborne_threshold": 10.0,
    "lift_weight": 1.0,
    "bootstrap_weight": 0.05,
    "integrated_bonus": 0.0,
    "max_clearance_weight": 1.0,
    "seed": 0,
    "use_multiprocessing": True,
    "warm_start_copies": 5,
    "warm_start": False,
}


# ---------------------------------------------------------------------------
# Checkpoint helpers (migrated from main.py)
# ---------------------------------------------------------------------------

def save_checkpoint(ga):
    np.save(BEST_GENOME_PATH, ga.best_genome)
    with open(HISTORY_PATH, "wb") as f:
        pickle.dump(ga.history, f)


def load_saved_genome():
    if not os.path.exists(BEST_GENOME_PATH):
        return None
    try:
        return np.load(BEST_GENOME_PATH)
    except Exception as e:
        print(f"Failed to load {BEST_GENOME_PATH}: {e}")
        return None


def load_history():
    if not os.path.exists(HISTORY_PATH):
        return []
    try:
        with open(HISTORY_PATH, "rb") as f:
            return pickle.load(f)
    except Exception as e:
        print(f"Failed to load {HISTORY_PATH}: {e}")
        return []


# ---------------------------------------------------------------------------
# Evolution worker (runs on a background thread)
# ---------------------------------------------------------------------------

def _evolution_worker(config, warm_genome, new_best_q, done_event, cancel_event, ga_holder):
    """Run the GA and post every new best-of-run to the queue.

    Threading model: pool workers are real OS processes. Python threads can own
    a multiprocessing.Pool without problem as long as we clean it up in the
    finally block.
    """
    try:
        gsize = genome_size_for()
        seed = config["seed"]
        if seed < 0:
            seed = None
        ga = GeneticAlgorithm(
            genome_size=gsize,
            pop_size=config["pop_size"],
            elite_count=config["elite_count"],
            mutation_sigma=config["mutation_sigma"],
            seed=seed,
        )
        seeds = None
        if warm_genome is not None and len(warm_genome) == gsize:
            seeds = [warm_genome.copy() for _ in range(config["warm_start_copies"])]
        ga.initialize_population(seed_genomes=seeds)
        ga_holder["ga"] = ga
        ga_holder["current_gen"] = 0

        pool = None
        if config["use_multiprocessing"]:
            try:
                pool = Pool()
            except Exception as e:
                print(f"Could not start multiprocessing pool ({e}); falling back to single process.")
                pool = None

        best_so_far = -math.inf

        try:
            for _ in range(config["n_generations"]):
                if cancel_event.is_set():
                    break
                ga.evaluate(
                    duration=config["duration"],
                    parsimony_coeff=config["parsimony_coeff"],
                    airborne_threshold=config["airborne_threshold"],
                    lift_weight=config["lift_weight"],
                    bootstrap_weight=config["bootstrap_weight"],
                    integrated_bonus=config["integrated_bonus"],
                    max_clearance_weight=config["max_clearance_weight"],
                    pool=pool,
                )
                stats = ga.evolve()
                save_checkpoint(ga)
                ga_holder["current_gen"] = ga.generation

                if stats.best_fitness > best_so_far:
                    best_so_far = stats.best_fitness
                    new_best_q.put((
                        stats.generation,
                        stats.best_genome.copy(),
                        float(stats.best_fitness),
                    ))
        finally:
            if pool is not None:
                pool.close()
                pool.join()
    except Exception as e:
        print(f"Evolution worker crashed: {e}")
        import traceback
        traceback.print_exc()
    finally:
        done_event.set()


# ---------------------------------------------------------------------------
# Replay helpers
# ---------------------------------------------------------------------------

def _make_simulation(genome, config):
    return Simulation(
        genome=genome,
        parsimony_coeff=config["parsimony_coeff"],
        airborne_threshold=config["airborne_threshold"],
        lift_weight=config["lift_weight"],
        bootstrap_weight=config["bootstrap_weight"],
        integrated_bonus=config["integrated_bonus"],
        max_clearance_weight=config["max_clearance_weight"],
    )


def _replay_info_lines(simulation, config, now_item, gen_done, gen_total, evolving):
    gen_of_creature = now_item[0] if now_item is not None else None
    creature_fit = now_item[2] if now_item is not None else None
    lines = []
    if evolving:
        lines.append(f"Evolving: Gen {gen_done} / {gen_total}")
    else:
        lines.append(f"Evolution finished ({gen_done} / {gen_total} gens)")
    if gen_of_creature is not None:
        lines.append(f"Replaying: Gen {gen_of_creature} best  fitness={creature_fit:6.2f}")
    else:
        lines.append("Waiting for first generation...")
    lines.append(
        f"peak_clr={simulation.max_clearance_reached:5.1f}  "
        f"lift={simulation.lift_score:5.1f}  "
        f"integ={simulation.integrated_lift_score:5.1f}  "
        f"air={simulation.total_airborne_time:4.2f}s"
    )
    lines.append(
        f"Joints: {simulation.creature.active_joints_count}   "
        f"t = {simulation.t:4.2f}s / {config['duration']:.1f}s"
    )
    return lines


# ---------------------------------------------------------------------------
# Live evolution phase
# ---------------------------------------------------------------------------

def _run_live_phase(screen, config, warm_genome):
    """Kick off evolution and replay every best as it arrives.

    Returns a dict:
        {"action": "quit"} if the user closed the window or pressed Quit.
        {"action": "done", "ga": ga, "genome": genome, "history": history}
            if evolution finished (even if it produced no results -- in which
            case genome/history are None and the caller should fall back to
            the settings screen rather than showing a winner).
    """
    renderer = Renderer(screen=screen)
    clock = pygame.time.Clock()
    dt = 1 / 60

    new_best_q = queue.Queue()
    done_event = threading.Event()
    cancel_event = threading.Event()
    ga_holder = {"ga": None, "current_gen": 0}

    worker = threading.Thread(
        target=_evolution_worker,
        args=(config, warm_genome, new_best_q, done_event, cancel_event, ga_holder),
        daemon=True,
    )
    worker.start()

    # Quit button overlay
    quit_clicked = {"value": False}
    def click_quit():
        quit_clicked["value"] = True
    quit_btn = ui.Button(
        pygame.Rect(WINDOW_SIZE[0] - 110, WINDOW_SIZE[1] - 50, 95, 36),
        "Quit", click_quit, kind="danger",
    )

    current_item = None   # (gen, genome, fitness)
    simulation = None
    waiting_since = time.time()

    def _shutdown_and_quit():
        cancel_event.set()
        worker.join(timeout=5.0)
        return {"action": "quit"}

    while True:
        # --- events ---
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                return _shutdown_and_quit()
            if event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE:
                return _shutdown_and_quit()
            quit_btn.handle_event(event)

        if quit_clicked["value"]:
            return _shutdown_and_quit()

        # --- state transitions (only at episode boundaries / while idle) ---
        episode_over = (simulation is None) or (simulation.t >= config["duration"])
        can_advance = episode_over

        if can_advance:
            try:
                next_item = new_best_q.get_nowait()
            except queue.Empty:
                next_item = None

            if next_item is not None:
                current_item = next_item
                simulation = _make_simulation(current_item[1], config)
            elif current_item is not None and episode_over:
                simulation = _make_simulation(current_item[1], config)
            elif current_item is None:
                # Still waiting for the very first best. Keep the simulation None
                # and render a placeholder world.
                pass

        # --- termination check ---
        if done_event.is_set() and new_best_q.empty() and episode_over:
            # Nothing left to queue and we've finished the last episode: exit.
            break

        # --- physics step ---
        if simulation is not None and simulation.t < config["duration"]:
            simulation.step(dt)

        # --- render ---
        ga = ga_holder["ga"]
        gen_done = ga_holder.get("current_gen", 0)
        gen_total = config["n_generations"]
        evolving = not done_event.is_set()
        fraction = min(1.0, gen_done / max(1, gen_total))
        if done_event.is_set() and new_best_q.qsize() > 0:
            progress_label = (
                f"Evolution finished. Draining {new_best_q.qsize()} queued best(s)..."
            )
        elif evolving:
            progress_label = (
                f"Gen {gen_done} / {gen_total}"
                f"   queue: {new_best_q.qsize()}"
                f"   best: {(ga.best_fitness_ever if ga and ga.history else 0.0):5.2f}"
            )
        else:
            progress_label = "Evolution finished."

        history = ga.history if ga is not None else None

        if simulation is not None:
            info = _replay_info_lines(simulation, config, current_item, gen_done, gen_total, evolving)
            renderer.draw(
                simulation,
                extra_info=info,
                history=history,
                progress=(fraction, progress_label),
                overlay_buttons=[quit_btn],
            )
        else:
            # Placeholder: ground only (no creature yet).
            placeholder = _PlaceholderSim()
            waited = time.time() - waiting_since
            info = [
                f"Evolving: Gen {gen_done} / {gen_total}",
                "Waiting for first generation to finish evaluation...",
                f"elapsed {waited:4.1f}s",
            ]
            renderer.draw(
                placeholder,
                extra_info=info,
                history=history,
                progress=(fraction, progress_label),
                overlay_buttons=[quit_btn],
            )

        clock.tick(60)

    # Natural completion: worker is done and queue has been drained.
    worker.join(timeout=2.0)
    ga = ga_holder.get("ga")
    if ga is None or not ga.history:
        return {"action": "done", "ga": None, "genome": None, "history": []}
    return {
        "action": "done",
        "ga": ga,
        "genome": ga.best_genome,
        "history": list(ga.history),
    }


class _PlaceholderSim:
    """A minimal stand-in for a pymunk Simulation used while we wait for the
    first best genome. Renderer only iterates space.shapes, so we expose an
    empty-ish space with just the ground segment.
    """

    def __init__(self):
        import pymunk
        self.space = pymunk.Space()
        self.space.gravity = (0, -900)
        from simulation import GROUND_Y, GROUND_THICKNESS, WORLD_WIDTH
        self.ground = pymunk.Segment(
            self.space.static_body,
            (-WORLD_WIDTH * 2, GROUND_Y),
            (WORLD_WIDTH * 3, GROUND_Y),
            GROUND_THICKNESS,
        )
        self.space.add(self.ground)


# ---------------------------------------------------------------------------
# Winner phase
# ---------------------------------------------------------------------------

def _run_winner_phase(screen, config, final_ga, final_genome, history):
    """Loop the winning genome until the user chooses Re-run / Quit / Settings.

    Returns one of 'rerun', 'settings', 'quit'.
    """
    renderer = Renderer(screen=screen)
    clock = pygame.time.Clock()
    dt = 1 / 60

    simulation = _make_simulation(final_genome, config)

    action = {"value": None}

    def click_rerun():
        action["value"] = "rerun"
    def click_quit():
        action["value"] = "quit"
    def click_settings():
        action["value"] = "settings"

    w, h = screen.get_size()
    rerun_btn = ui.Button(pygame.Rect(w // 2 - 200, h - 60, 170, 44),
                          "Re-run", click_rerun, kind="primary")
    quit_btn = ui.Button(pygame.Rect(w // 2 + 30, h - 60, 170, 44),
                         "Quit", click_quit, kind="danger")
    cog_btn = ui.Button(
        pygame.Rect(w - 125, 10, 115, 34),
        "settings",
        click_settings,
        small=True,
        icon_fn=lambda surf, rect: ui.draw_cog_icon(
            surf,
            center=rect.center,
            radius=rect.height // 2 - 2,
            color=ui.COLOR_TEXT,
            hole_color=ui.COLOR_PANEL,
        ),
    )

    best_gen = 0
    best_fit = 0.0
    if history:
        best_entry = max(history, key=lambda g: g.best_fitness)
        best_gen = best_entry.generation
        best_fit = best_entry.best_fitness

    banner = f"WINNER!  Gen {best_gen}  fitness={best_fit:.2f}"

    while True:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                return "quit"
            if event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE:
                return "quit"
            rerun_btn.handle_event(event)
            quit_btn.handle_event(event)
            cog_btn.handle_event(event)

        if action["value"] is not None:
            return action["value"]

        if simulation.t >= config["duration"]:
            simulation = _make_simulation(final_genome, config)
        simulation.step(dt)

        info = [
            f"FINAL BEST  Gen {best_gen}  fit={best_fit:6.2f}",
            (
                f"peak_clr={simulation.max_clearance_reached:5.1f}  "
                f"lift={simulation.lift_score:5.1f}  "
                f"integ={simulation.integrated_lift_score:5.1f}  "
                f"air={simulation.total_airborne_time:4.2f}s"
            ),
            f"Joints: {simulation.creature.active_joints_count}   t = {simulation.t:4.2f}s / {config['duration']:.1f}s",
        ]

        renderer.draw(
            simulation,
            extra_info=info,
            history=history,
            progress=(1.0, "Evolution complete"),
            banner=banner,
            overlay_buttons=[rerun_btn, quit_btn, cog_btn],
        )
        clock.tick(60)


# ---------------------------------------------------------------------------
# Top-level
# ---------------------------------------------------------------------------

def run():
    pygame.init()
    screen = pygame.display.set_mode(WINDOW_SIZE)
    pygame.display.set_caption("Evolution Simulator")

    config = dict(DEFAULT_CONFIG)

    try:
        while True:
            best_exists = os.path.exists(BEST_GENOME_PATH)
            config, action = settings_screen.show_settings(screen, config, best_exists)
            if action == "quit":
                break

            warm_genome = None
            if config.get("warm_start") and best_exists:
                warm_genome = load_saved_genome()

            result = _run_live_phase(screen, config, warm_genome)
            if result["action"] == "quit":
                break
            if result["genome"] is None:
                # Evolution produced no results (e.g. it crashed); loop back
                # to settings so the user can try again.
                continue

            winner_action = _run_winner_phase(
                screen, config, result["ga"], result["genome"], result["history"]
            )
            if winner_action == "quit":
                break
            # "rerun" and "settings" both return to the settings screen.
    finally:
        pygame.quit()


if __name__ == "__main__":
    run()
