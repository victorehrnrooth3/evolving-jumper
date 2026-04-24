/** User-tunable configuration for a single evolution run. */
export interface Config {
  pop_size: number;
  elite_count: number;
  mutation_sigma: number;
  n_generations: number;
  duration: number;
  parsimony_coeff: number;
  airborne_threshold: number;
  lift_weight: number;
  bootstrap_weight: number;
  integrated_bonus: number;
  max_clearance_weight: number;
  seed: number;
  useWorkers: boolean;
  warm_start_copies: number;
  warm_start: boolean;
}

/** Fitness weights consumed by the Simulation. Derived from Config. */
export interface FitnessWeights {
  parsimony_coeff: number;
  airborne_threshold: number;
  lift_weight: number;
  bootstrap_weight: number;
  integrated_bonus: number;
  max_clearance_weight: number;
}

/** Serialisable summary of one generation, mirroring Python's GenerationStats. */
export interface GenerationStats {
  generation: number;
  best_fitness: number;
  mean_fitness: number;
  median_fitness: number;
  best_genome: Float64Array;
}

/** Emitted by evolutionController every time a new best-of-run is found. */
export interface BestEvent {
  generation: number;
  fitness: number;
  genome: Float64Array;
}
