# Evolving Jumper - Browser Port

A TypeScript + React + Vite browser rewrite of the original Python
[evolving-jumper](https://github.com/victorehrnrooth3/evolving-jumper)
simulator. A small population of creatures, each a tree of skeletal
joints driven by a tiny neural network, is evolved to jump as high as
possible.

This branch (`typescript-version`) is a pure web project with no Python
dependencies. It is intended to be imported directly into a
[Lovable](https://lovable.dev) project so the simulator can be hosted
and shared in the browser. The original Python version lives on `main`
and is not modified.

## Stack

- Vite 5 + React 18 + TypeScript (strict)
- [planck.js](https://piqnt.com/planck.js) for 2D rigid-body physics (a
  Box2D port that maps closely to the pymunk / Chipmunk2D primitives used
  in the Python version)
- Tailwind CSS for styling
- Web Workers for parallel fitness evaluation, sized to
  `navigator.hardwareConcurrency`
- `localStorage` for warm-start persistence of the best genome

## Prerequisites

- Node.js 18 or later
- npm (comes with Node)

## Quick start (local)

```bash
npm install
npm run dev
```

Then open the URL Vite prints (typically `http://localhost:5173`). The
app opens on a Settings screen; hit Start Evolution to begin.

To build a production bundle:

```bash
npm run build
npm run preview
```

## Importing into Lovable

1. Create a new Lovable project.
2. Choose Import from GitHub.
3. Select this repository and the `typescript-version` branch.
4. Lovable will install dependencies and serve the Vite dev server
   automatically. The Settings screen is the entry point; everything
   else is reached from there.

## Feature parity with the Python version

| Python (main)                           | TypeScript (this branch)                         |
| --------------------------------------- | ------------------------------------------------ |
| `pygame` renderer                       | HTML5 Canvas renderer (`SimulationCanvas`)       |
| `pymunk.Space` + joints                 | planck.js `World` + `RevoluteJoint` motors       |
| `multiprocessing.Pool`                  | Web Worker pool (`fitnessPool.ts`)               |
| `numpy` MLP                             | Hand-written `NeuralController` on `Float64Array`|
| `best_genome.npy`                       | base64-encoded genome in `localStorage`          |
| `history.pkl`                           | per-gen fitness summary in `localStorage`        |
| Settings screen (`settings_screen.py`)  | `SettingsScreen.tsx` with the same fields        |
| Live view with replay queue (`app.py`)  | `LiveView.tsx`                                   |
| Winner view                             | `WinnerView.tsx`                                 |

Genome size (852 floats), MLP topology (18 -> 24 -> 14 tanh), fitness
formula, creature morphology, and all physical constants are numerically
identical to the Python source. Box2D is not bit-exact with Chipmunk2D,
so a genome trained in one version will not replay byte-for-byte in the
other; runs converge to similar behaviour qualitatively.

## Project layout

```
src/
  App.tsx                      state machine: settings -> live -> winner
  main.tsx                     React entry point
  index.css                    Tailwind + small component classes
  components/
    SettingsScreen.tsx         every config field + per-field validation
    LiveView.tsx               live GA run + best-replay queue
    WinnerView.tsx             loops the final best genome
    SimulationCanvas.tsx       2D renderer (ground, limbs, joints)
    FitnessChart.tsx           best/mean-per-generation chart
    ProgressBar.tsx            top-of-screen progress bar
  hooks/
    useAnimationFrame.ts       stable RAF loop
    useEvolutionController.ts  React wrapper around the GA controller
  sim/
    constants.ts               J_MAX, GENOME_SIZE, physics tunings, ...
    defaults.ts                DEFAULT_CONFIG
    types.ts                   Config, GenerationStats, BestEvent
    rng.ts                     seeded xoshiro128** PRNG + standardNormal
    mlp.ts                     tanh MLP (NeuralController)
    creature.ts                genome decode + planck body/joint build
    simulation.ts              world, creature, fitness components
    evolution.ts               truncation + elitism + Gaussian mutation
    evolutionController.ts     runs the GA loop, drives the worker pool
    storage.ts                 best_genome + history persistence
  workers/
    fitness.worker.ts          evaluates one genome headlessly
    fitnessPool.ts             pool manager (workers or inline fallback)
```

## How fitness is computed

For each creature the simulation runs for `config.duration` seconds and
tracks four quantities (see `simulation.ts`):

- `liftScore`, the peak of `com_rise * clearance_factor`, where
  `clearance_factor` ramps 0 to 1 over `[0, airborne_threshold]` pixels
  of clearance above the ground.
- `rawComRise`, the peak raw rise of the centre of mass (used as a
  bootstrap signal for tiny initial populations).
- `integratedLift`, the time-integral of `liftScore`.
- `maxClearance`, the peak clearance between the creature's lowest
  point and the ground.

The raw fitness is a weighted sum of these four, minus a small
parsimony penalty proportional to the number of active joints beyond
the root. All weights are exposed as fields on the Settings screen and
default to the same values as the Python version.

## License

MIT, same as `main`.
