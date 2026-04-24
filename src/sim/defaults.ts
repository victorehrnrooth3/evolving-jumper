import type { Config } from "./types";

export const DEFAULT_CONFIG: Config = {
  pop_size: 100,
  elite_count: 10,
  mutation_sigma: 0.15,
  n_generations: 500,
  duration: 4.0,
  parsimony_coeff: 0.0,
  airborne_threshold: 10.0,
  lift_weight: 1.0,
  bootstrap_weight: 0.05,
  integrated_bonus: 0.0,
  max_clearance_weight: 1.0,
  seed: 0,
  useWorkers: true,
  warm_start_copies: 5,
  warm_start: false,
};
