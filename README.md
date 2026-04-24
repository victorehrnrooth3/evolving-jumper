# evolving-jumper

A simple evolution simulator where a neural-network-controlled creature with a
randomised skeletal morphology learns to jump. Built with `pygame` for
rendering and `pymunk` (Chipmunk2D) for 2D rigid-body physics.

A genetic algorithm evolves both the creature's body plan (which joints and
limbs exist) and its MLP controller together. Every new best-of-run genome is
replayed live in the window while evolution continues on a background thread.

## Features

- Live evolution UI: watch each new generation's best creature replay as soon
  as it is discovered, without stalling the GA.
- Co-evolution of morphology and control: a fixed-length genome (852 floats)
  encodes an acyclic joint tree plus a small MLP that drives every motor.
- Configurable fitness: weighted mix of peak clearance, centre-of-mass lift,
  time-integrated lift, and a bootstrap gradient, all tunable from the in-app
  settings screen.
- Parallel fitness evaluation via `multiprocessing.Pool`.
- Checkpointing of the best genome and full generation history.
- Warm-start option to continue evolving from a previously saved best.

## Requirements

- Python 3.10+ (tested with 3.12)
- Packages listed in `requirements.txt`:
  - `pymunk >= 6.6.0`
  - `pygame >= 2.5.0`
  - `numpy >= 1.26.0`

## Quick start (Windows)

Double-click `run.bat`. On first launch it creates a local virtualenv in
`.venv`, installs dependencies, and launches the simulator. Subsequent
launches reuse the existing environment.

## Quick start (manual, any OS)

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

pip install -r requirements.txt
python main.py
```

## Usage

1. Configure the run from the Settings screen (population size, generations,
   mutation sigma, fitness weights, seed, etc.) and press **Start Evolution**.
2. Watch each new best replay live in the window while evolution continues.
3. When evolution finishes, the winning creature loops in the Winner screen.
   From there you can **Re-run**, open **settings**, or **Quit**.

Pressing `Esc` or closing the window quits cleanly at any time.

## Files

| File                 | Role                                                         |
| -------------------- | ------------------------------------------------------------ |
| `main.py`            | Entry point.                                                 |
| `app.py`             | Top-level state machine (Settings / Live / Winner).          |
| `settings_screen.py` | Pygame-rendered settings form with per-field validation.     |
| `evolution.py`       | Genetic algorithm (truncation + elitism + Gaussian mutation).|
| `simulation.py`      | One-episode physics simulation and fitness bookkeeping.      |
| `creature.py`        | Genome decoding, morphology planning, and MLP controller.    |
| `renderer.py`        | Pygame rendering of the pymunk world and the fitness chart.  |
| `ui.py`              | Minimal widget set (Button, TextInput, Checkbox, etc.).      |
| `run.bat`            | Windows double-click launcher (creates venv, runs main.py).  |
| `best_genome.npy`    | Most recent best-of-run genome (optional checkpoint).        |
| `history.pkl`        | Per-generation stats from the most recent run (optional).    |

## How fitness works

Each episode evaluates

```
raw_fitness = lift_weight          * max_lift_score
            + integrated_bonus     * integrated_lift
            + bootstrap_weight     * max_raw_com_rise
            + max_clearance_weight * max_clearance

fitness     = max(0, raw_fitness - parsimony_coeff * extra_joints)
```

where `max_clearance` is the peak distance the creature's lowest point ever
reached above the ground, and `max_lift_score` is the peak
clearance-weighted centre-of-mass rise. Setting any weight to zero disables
that component, so fitness variants are configuration changes rather than
code changes.
