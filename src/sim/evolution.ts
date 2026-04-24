/**
 * Simple genetic algorithm mirroring evolution.py:
 *   truncation selection -> elitism -> crossover (optional) -> Gaussian mutation.
 *
 * Fitness evaluation is delegated to a caller-supplied async function so that
 * the same GA can run with a Web Worker pool (main-thread mode) or inline
 * (fallback / testing).
 */

import type { Rng } from "./rng";
import { createRng } from "./rng";
import type { FitnessWeights, GenerationStats } from "./types";

export type FitnessEvaluator = (
  genomes: Float64Array[],
  duration: number,
  weights: FitnessWeights,
) => Promise<number[]>;

export interface GAOptions {
  genomeSize: number;
  popSize: number;
  eliteCount: number;
  mutationSigma: number;
  crossoverProb?: number;
  seed?: number | null;
}

export class GeneticAlgorithm {
  readonly genomeSize: number;
  readonly popSize: number;
  readonly eliteCount: number;
  readonly mutationSigma: number;
  readonly crossoverProb: number;
  readonly rng: Rng;

  population: Float64Array[] = [];
  fitnesses: Float64Array = new Float64Array(0);
  generation = 0;
  history: GenerationStats[] = [];

  constructor(opts: GAOptions) {
    this.genomeSize = opts.genomeSize;
    this.popSize = opts.popSize;
    this.eliteCount = Math.max(1, Math.min(opts.eliteCount, opts.popSize - 1));
    this.mutationSigma = opts.mutationSigma;
    this.crossoverProb = opts.crossoverProb ?? 0.5;
    this.rng = createRng(opts.seed ?? null);
  }

  initializePopulation(
    initScale = 1,
    seedGenomes: Float64Array[] | null = null,
  ) {
    this.population = [];
    for (let i = 0; i < this.popSize; i++) {
      const g = new Float64Array(this.genomeSize);
      for (let k = 0; k < this.genomeSize; k++) {
        g[k] = this.rng.standardNormal() * initScale;
      }
      this.population.push(g);
    }
    if (seedGenomes) {
      const n = Math.min(seedGenomes.length, this.popSize);
      for (let i = 0; i < n; i++) {
        const src = seedGenomes[i];
        this.population[i] = new Float64Array(src.length);
        this.population[i].set(src);
      }
    }
  }

  async evaluate(
    duration: number,
    weights: FitnessWeights,
    evaluator: FitnessEvaluator,
  ): Promise<Float64Array> {
    const results = await evaluator(this.population, duration, weights);
    this.fitnesses = Float64Array.from(results);
    return this.fitnesses;
  }

  evolve(): GenerationStats {
    const order = [...this.fitnesses.keys()].sort(
      (a, b) => this.fitnesses[b] - this.fitnesses[a],
    );
    const elites: Float64Array[] = [];
    for (let i = 0; i < this.eliteCount; i++) {
      const src = this.population[order[i]];
      const copy = new Float64Array(src.length);
      copy.set(src);
      elites.push(copy);
    }
    const bestGenome = new Float64Array(elites[0].length);
    bestGenome.set(elites[0]);

    let meanFit = 0;
    for (let i = 0; i < this.fitnesses.length; i++) meanFit += this.fitnesses[i];
    meanFit /= Math.max(1, this.fitnesses.length);

    const sortedFits = [...this.fitnesses].sort((a, b) => a - b);
    const medianFit =
      sortedFits.length === 0
        ? 0
        : sortedFits.length % 2 === 1
          ? sortedFits[(sortedFits.length - 1) / 2]
          : 0.5 *
            (sortedFits[sortedFits.length / 2 - 1] +
              sortedFits[sortedFits.length / 2]);

    const stats: GenerationStats = {
      generation: this.generation,
      best_fitness: this.fitnesses[order[0]],
      mean_fitness: meanFit,
      median_fitness: medianFit,
      best_genome: bestGenome,
    };
    this.history.push(stats);

    const newPop: Float64Array[] = elites.map((g) => {
      const copy = new Float64Array(g.length);
      copy.set(g);
      return copy;
    });

    while (newPop.length < this.popSize) {
      const parentA = elites[this.rng.int(elites.length)];
      let child: Float64Array;
      if (this.rng.next() < this.crossoverProb && elites.length > 1) {
        const parentB = elites[this.rng.int(elites.length)];
        child = new Float64Array(this.genomeSize);
        for (let k = 0; k < this.genomeSize; k++) {
          child[k] = this.rng.next() < 0.5 ? parentA[k] : parentB[k];
        }
      } else {
        child = new Float64Array(this.genomeSize);
        child.set(parentA);
      }
      for (let k = 0; k < this.genomeSize; k++) {
        child[k] += this.rng.standardNormal() * this.mutationSigma;
      }
      newPop.push(child);
    }

    this.population = newPop;
    this.generation++;
    return stats;
  }

  get bestGenome(): Float64Array {
    if (this.history.length === 0) {
      throw new Error("No history yet; call evolve() first.");
    }
    let best = this.history[0];
    for (let i = 1; i < this.history.length; i++) {
      if (this.history[i].best_fitness > best.best_fitness) {
        best = this.history[i];
      }
    }
    return best.best_genome;
  }

  get bestFitnessEver(): number {
    if (this.history.length === 0) return 0;
    let best = this.history[0].best_fitness;
    for (let i = 1; i < this.history.length; i++) {
      if (this.history[i].best_fitness > best) best = this.history[i].best_fitness;
    }
    return best;
  }
}
