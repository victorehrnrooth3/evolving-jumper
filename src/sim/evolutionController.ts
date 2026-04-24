/**
 * Orchestrates a background GA run. Mirrors the _evolution_worker function
 * in the Python app.py: kicks off the genetic algorithm, drives the fitness
 * pool, saves checkpoints after every generation, and emits events:
 *
 *   - onProgress(stats)   after each evolve()
 *   - onNewBest(event)    whenever the best-of-run fitness improves
 *   - onDone()            when n_generations is reached or cancel() is called
 *
 * The controller itself is framework-agnostic so it can be used from React
 * via a thin hook wrapper. It does not manage its own animation frame loop;
 * the caller is responsible for any visualisation side-effects.
 */

import { genomeSizeFor } from "./creature";
import { GeneticAlgorithm } from "./evolution";
import type { FitnessEvaluator } from "./evolution";
import { saveBestGenome, saveHistory } from "./storage";
import type {
  BestEvent,
  Config,
  FitnessWeights,
  GenerationStats,
} from "./types";
import { createFitnessPool } from "../workers/fitnessPool";

export interface EvolutionCallbacks {
  onProgress?: (stats: GenerationStats) => void;
  onNewBest?: (event: BestEvent) => void;
  onDone?: (reason: "cancelled" | "finished" | "error", err?: Error) => void;
}

export interface EvolutionHandle {
  /** Request the loop to stop at the next generation boundary. */
  cancel(): void;
  /** Promise that resolves once the loop fully exits (after onDone). */
  readonly finished: Promise<void>;
  /** Live reference to the GA. Use with care; only read, never mutate. */
  readonly ga: GeneticAlgorithm;
}

function configToWeights(config: Config): FitnessWeights {
  return {
    parsimony_coeff: config.parsimony_coeff,
    airborne_threshold: config.airborne_threshold,
    lift_weight: config.lift_weight,
    bootstrap_weight: config.bootstrap_weight,
    integrated_bonus: config.integrated_bonus,
    max_clearance_weight: config.max_clearance_weight,
  };
}

export function startEvolution(
  config: Config,
  warmGenome: Float64Array | null,
  callbacks: EvolutionCallbacks,
): EvolutionHandle {
  const genomeSize = genomeSizeFor();
  const ga = new GeneticAlgorithm({
    genomeSize,
    popSize: config.pop_size,
    eliteCount: config.elite_count,
    mutationSigma: config.mutation_sigma,
    seed: config.seed < 0 ? null : config.seed,
  });

  const seedGenomes =
    warmGenome && warmGenome.length === genomeSize
      ? Array.from({ length: config.warm_start_copies }, () => {
          const copy = new Float64Array(warmGenome.length);
          copy.set(warmGenome);
          return copy;
        })
      : null;
  ga.initializePopulation(1, seedGenomes);

  const pool = createFitnessPool(config.useWorkers);
  const weights = configToWeights(config);

  const evaluator: FitnessEvaluator = (genomes, duration, w) =>
    pool.evaluate(genomes, duration, w);

  let cancelled = false;
  let finishedResolve: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    finishedResolve = resolve;
  });

  async function run() {
    let bestSoFar = -Infinity;
    try {
      for (let g = 0; g < config.n_generations; g++) {
        if (cancelled) break;
        await ga.evaluate(config.duration, weights, evaluator);
        if (cancelled) break;
        const stats = ga.evolve();

        saveBestGenome(ga.bestGenome);
        saveHistory(ga.history);
        callbacks.onProgress?.(stats);

        if (stats.best_fitness > bestSoFar) {
          bestSoFar = stats.best_fitness;
          const genomeCopy = new Float64Array(stats.best_genome.length);
          genomeCopy.set(stats.best_genome);
          callbacks.onNewBest?.({
            generation: stats.generation,
            fitness: stats.best_fitness,
            genome: genomeCopy,
          });
        }
      }
      callbacks.onDone?.(cancelled ? "cancelled" : "finished");
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      console.error("Evolution loop crashed:", e);
      callbacks.onDone?.("error", e);
    } finally {
      pool.dispose();
      finishedResolve();
    }
  }

  // Kick off without awaiting so the caller gets an immediate handle.
  void run();

  return {
    cancel() {
      cancelled = true;
    },
    finished,
    ga,
  };
}
