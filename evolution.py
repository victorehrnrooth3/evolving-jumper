"""Simple genetic algorithm for evolving neural controller genomes."""

from dataclasses import dataclass, field
from multiprocessing import Pool
from typing import Callable, List, Optional

import numpy as np

from simulation import (
    DEFAULT_AIRBORNE_THRESHOLD,
    DEFAULT_BOOTSTRAP_WEIGHT,
    DEFAULT_INTEGRATED_BONUS,
    DEFAULT_LIFT_WEIGHT,
    DEFAULT_MAX_CLEARANCE_WEIGHT,
    DEFAULT_PARSIMONY_COEFF,
    fitness_from_genome,
)


def _worker_evaluate(args):
    """Top-level worker so it is picklable on Windows."""
    (
        genome,
        duration,
        parsimony_coeff,
        airborne_threshold,
        lift_weight,
        bootstrap_weight,
        integrated_bonus,
        max_clearance_weight,
    ) = args
    return fitness_from_genome(
        genome,
        duration=duration,
        parsimony_coeff=parsimony_coeff,
        airborne_threshold=airborne_threshold,
        lift_weight=lift_weight,
        bootstrap_weight=bootstrap_weight,
        integrated_bonus=integrated_bonus,
        max_clearance_weight=max_clearance_weight,
    )


@dataclass
class GenerationStats:
    generation: int
    best_fitness: float
    mean_fitness: float
    median_fitness: float
    best_genome: np.ndarray = field(repr=False)


class GeneticAlgorithm:
    """Truncation selection + elitism + Gaussian mutation + optional crossover."""

    def __init__(
        self,
        genome_size: int,
        pop_size: int = 50,
        elite_count: int = 10,
        mutation_sigma: float = 0.1,
        crossover_prob: float = 0.5,
        seed: Optional[int] = None,
    ):
        self.genome_size = genome_size
        self.pop_size = pop_size
        self.elite_count = max(1, min(elite_count, pop_size - 1))
        self.mutation_sigma = mutation_sigma
        self.crossover_prob = crossover_prob
        self.rng = np.random.default_rng(seed)
        self.population: List[np.ndarray] = []
        self.fitnesses: np.ndarray = np.zeros(pop_size)
        self.generation = 0
        self.history: List[GenerationStats] = []

    def initialize_population(self, init_scale: float = 1.0, seed_genomes: Optional[List[np.ndarray]] = None):
        """Populate from random normals, optionally seeded with provided genomes."""
        self.population = [
            self.rng.standard_normal(self.genome_size) * init_scale
            for _ in range(self.pop_size)
        ]
        if seed_genomes:
            for i, g in enumerate(seed_genomes[: self.pop_size]):
                self.population[i] = np.asarray(g, dtype=np.float64).copy()

    def evaluate(
        self,
        duration: float = 4.0,
        parsimony_coeff: float = DEFAULT_PARSIMONY_COEFF,
        airborne_threshold: float = DEFAULT_AIRBORNE_THRESHOLD,
        lift_weight: float = DEFAULT_LIFT_WEIGHT,
        bootstrap_weight: float = DEFAULT_BOOTSTRAP_WEIGHT,
        integrated_bonus: float = DEFAULT_INTEGRATED_BONUS,
        max_clearance_weight: float = DEFAULT_MAX_CLEARANCE_WEIGHT,
        pool: Optional[Pool] = None,
    ) -> np.ndarray:
        """Compute fitness for every genome in the population."""
        tasks = [
            (
                g,
                duration,
                parsimony_coeff,
                airborne_threshold,
                lift_weight,
                bootstrap_weight,
                integrated_bonus,
                max_clearance_weight,
            )
            for g in self.population
        ]
        if pool is not None:
            results = pool.map(_worker_evaluate, tasks)
        else:
            results = [_worker_evaluate(t) for t in tasks]
        self.fitnesses = np.asarray(results, dtype=np.float64)
        return self.fitnesses

    def evolve(self) -> GenerationStats:
        """Produce the next generation and record stats for this one."""
        order = np.argsort(-self.fitnesses)  # descending
        elites = [self.population[i].copy() for i in order[: self.elite_count]]
        best_genome = elites[0].copy()
        stats = GenerationStats(
            generation=self.generation,
            best_fitness=float(self.fitnesses[order[0]]),
            mean_fitness=float(self.fitnesses.mean()),
            median_fitness=float(np.median(self.fitnesses)),
            best_genome=best_genome,
        )
        self.history.append(stats)

        new_pop: List[np.ndarray] = [g.copy() for g in elites]
        while len(new_pop) < self.pop_size:
            parent_a = elites[self.rng.integers(0, len(elites))]
            if self.rng.random() < self.crossover_prob and len(elites) > 1:
                parent_b = elites[self.rng.integers(0, len(elites))]
                mask = self.rng.random(self.genome_size) < 0.5
                child = np.where(mask, parent_a, parent_b).copy()
            else:
                child = parent_a.copy()
            child = child + self.rng.normal(0, self.mutation_sigma, size=self.genome_size)
            new_pop.append(child)

        self.population = new_pop
        self.generation += 1
        return stats

    @property
    def best_genome(self) -> np.ndarray:
        if not self.history:
            raise RuntimeError("No history yet; call evolve() first.")
        return max(self.history, key=lambda h: h.best_fitness).best_genome

    @property
    def best_fitness_ever(self) -> float:
        if not self.history:
            return 0.0
        return max(h.best_fitness for h in self.history)


def run_evolution(
    genome_size: int,
    n_generations: int = 100,
    pop_size: int = 50,
    elite_count: int = 10,
    mutation_sigma: float = 0.1,
    duration: float = 4.0,
    parsimony_coeff: float = DEFAULT_PARSIMONY_COEFF,
    airborne_threshold: float = DEFAULT_AIRBORNE_THRESHOLD,
    lift_weight: float = DEFAULT_LIFT_WEIGHT,
    bootstrap_weight: float = DEFAULT_BOOTSTRAP_WEIGHT,
    integrated_bonus: float = DEFAULT_INTEGRATED_BONUS,
    max_clearance_weight: float = DEFAULT_MAX_CLEARANCE_WEIGHT,
    use_multiprocessing: bool = True,
    n_workers: Optional[int] = None,
    seed: Optional[int] = None,
    on_generation: Optional[Callable[[GenerationStats], None]] = None,
) -> GeneticAlgorithm:
    """Convenience wrapper that runs the full evolution loop and returns the GA."""
    ga = GeneticAlgorithm(
        genome_size=genome_size,
        pop_size=pop_size,
        elite_count=elite_count,
        mutation_sigma=mutation_sigma,
        seed=seed,
    )
    ga.initialize_population()

    pool = None
    try:
        if use_multiprocessing:
            pool = Pool(processes=n_workers)

        for _ in range(n_generations):
            ga.evaluate(
                duration=duration,
                parsimony_coeff=parsimony_coeff,
                airborne_threshold=airborne_threshold,
                lift_weight=lift_weight,
                bootstrap_weight=bootstrap_weight,
                integrated_bonus=integrated_bonus,
                max_clearance_weight=max_clearance_weight,
                pool=pool,
            )
            stats = ga.evolve()
            if on_generation is not None:
                on_generation(stats)
    finally:
        if pool is not None:
            pool.close()
            pool.join()

    return ga
