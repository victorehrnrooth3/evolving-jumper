"""Physics simulation: one pymunk space containing ground plus a creature.

Fitness is a weighted combination of four independently-tunable components:

    raw_fitness = lift_weight          * max_lift_score
                + integrated_bonus     * integrated_lift
                + bootstrap_weight     * max_raw_com_rise
                + max_clearance_weight * max_clearance

where:
    instant_lift   = max(0, com_rise * clearance_factor)
    clearance_factor ramps 0..1 over [0, airborne_threshold]
    max_clearance  = max over run of (lowest_point_y - GROUND_Y)

Each weight can be dialled to zero to turn a component off, so fitness
variants (integrated-lift, peak-clearance, hybrid, etc.) are all CONFIG
changes rather than code changes.
"""

import pymunk

from creature import Creature, genome_size_for

WORLD_WIDTH = 800
WORLD_HEIGHT = 600
GROUND_Y = 50
GRAVITY = (0, -900)
GROUND_THICKNESS = 5
DEFAULT_DT = 1.0 / 60.0
# Grace period during which we ignore fitness updates, so the creature's own
# spawn transient does not contaminate the fitness signal.
SETTLE_TIME = 0.2

DEFAULT_PARSIMONY_COEFF = 2.0
DEFAULT_AIRBORNE_THRESHOLD = 10.0
DEFAULT_LIFT_WEIGHT = 1.0
DEFAULT_BOOTSTRAP_WEIGHT = 0.05
# Scaled to zero by default: the integrated lift bonus is preserved in code
# but turned off here because it rewarded sustainable micro-hovers.
DEFAULT_INTEGRATED_BONUS = 0.0
# Primary driver of the current fitness variant: the peak clearance the
# creature's LOWEST point ever reached above the ground.
DEFAULT_MAX_CLEARANCE_WEIGHT = 1.0


class Simulation:
    """One episode of physics with a single creature."""

    def __init__(
        self,
        genome,
        parsimony_coeff=DEFAULT_PARSIMONY_COEFF,
        airborne_threshold=DEFAULT_AIRBORNE_THRESHOLD,
        lift_weight=DEFAULT_LIFT_WEIGHT,
        bootstrap_weight=DEFAULT_BOOTSTRAP_WEIGHT,
        integrated_bonus=DEFAULT_INTEGRATED_BONUS,
        max_clearance_weight=DEFAULT_MAX_CLEARANCE_WEIGHT,
    ):
        self.space = pymunk.Space()
        self.space.gravity = GRAVITY

        static_body = self.space.static_body
        self.ground = pymunk.Segment(
            static_body,
            (-WORLD_WIDTH * 2, GROUND_Y),
            (WORLD_WIDTH * 3, GROUND_Y),
            GROUND_THICKNESS,
        )
        self.ground.friction = 1.0
        self.ground.elasticity = 0.0
        self.space.add(self.ground)

        spawn_x = WORLD_WIDTH / 2
        self.creature = Creature(
            self.space,
            spawn_x=spawn_x,
            floor_y=GROUND_Y,
            genome=genome,
        )

        self.parsimony_coeff = parsimony_coeff
        self.airborne_threshold = airborne_threshold
        self.lift_weight = lift_weight
        self.bootstrap_weight = bootstrap_weight
        self.integrated_bonus = integrated_bonus
        self.max_clearance_weight = max_clearance_weight

        self.t = 0.0
        self.spawn_y = self.creature.spawn_y
        self.spawn_com_y = self.creature.center_of_mass_y
        self.max_lift_score = 0.0
        self.max_raw_com_rise = 0.0
        self.integrated_lift = 0.0
        self.max_clearance = 0.0
        # Purely informational: diagnostic counter for the HUD, not part of fitness.
        self.total_airborne_time = 0.0

    def step(self, dt=DEFAULT_DT):
        self.creature.update(self.t)
        self.space.step(dt)
        self.t += dt
        if self.t < SETTLE_TIME:
            return

        com_rise = self.creature.center_of_mass_y - self.spawn_com_y
        if com_rise > self.max_raw_com_rise:
            self.max_raw_com_rise = com_rise

        clearance = self.creature.lowest_point_y - GROUND_Y
        if clearance > self.max_clearance:
            self.max_clearance = clearance

        if clearance > 0.0:
            clearance_factor = clearance / self.airborne_threshold
            if clearance_factor > 1.0:
                clearance_factor = 1.0
        else:
            clearance_factor = 0.0

        if com_rise > 0.0 and clearance_factor > 0.0:
            instant_lift = com_rise * clearance_factor
            if instant_lift > self.max_lift_score:
                self.max_lift_score = instant_lift
            self.integrated_lift += instant_lift * dt

        # HUD-only; fitness no longer depends on this.
        if clearance > self.airborne_threshold:
            self.total_airborne_time += dt

    @property
    def lift_score(self):
        return self.max_lift_score

    @property
    def raw_com_rise(self):
        return self.max_raw_com_rise

    @property
    def integrated_lift_score(self):
        return self.integrated_lift

    @property
    def max_clearance_reached(self):
        return self.max_clearance

    @property
    def raw_fitness(self):
        return (
            self.lift_weight * self.max_lift_score
            + self.integrated_bonus * self.integrated_lift
            + self.bootstrap_weight * self.max_raw_com_rise
            + self.max_clearance_weight * self.max_clearance
        )

    @property
    def parsimony_penalty(self):
        extra = max(0, self.creature.active_joints_count - 1)
        return self.parsimony_coeff * extra

    @property
    def fitness(self):
        return max(0.0, self.raw_fitness - self.parsimony_penalty)

    def run(self, duration=4.0, dt=DEFAULT_DT):
        n_steps = int(duration / dt)
        for _ in range(n_steps):
            self.step(dt)
        return self.fitness


def fitness_from_genome(
    genome,
    duration=4.0,
    parsimony_coeff=DEFAULT_PARSIMONY_COEFF,
    airborne_threshold=DEFAULT_AIRBORNE_THRESHOLD,
    lift_weight=DEFAULT_LIFT_WEIGHT,
    bootstrap_weight=DEFAULT_BOOTSTRAP_WEIGHT,
    integrated_bonus=DEFAULT_INTEGRATED_BONUS,
    max_clearance_weight=DEFAULT_MAX_CLEARANCE_WEIGHT,
):
    """Evaluate a single genome headlessly and return effective fitness."""
    sim = Simulation(
        genome=genome,
        parsimony_coeff=parsimony_coeff,
        airborne_threshold=airborne_threshold,
        lift_weight=lift_weight,
        bootstrap_weight=bootstrap_weight,
        integrated_bonus=integrated_bonus,
        max_clearance_weight=max_clearance_weight,
    )
    return sim.run(duration=duration)
