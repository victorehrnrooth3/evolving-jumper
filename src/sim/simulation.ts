/**
 * Physics simulation: one planck.js world containing ground plus a creature.
 *
 * Fitness is a weighted combination of four independently-tunable components:
 *
 *   raw_fitness = lift_weight          * max_lift_score
 *               + integrated_bonus     * integrated_lift
 *               + bootstrap_weight     * max_raw_com_rise
 *               + max_clearance_weight * max_clearance
 *
 * where:
 *   instant_lift   = max(0, com_rise * clearance_factor)
 *   clearance_factor ramps 0..1 over [0, airborne_threshold]
 *   max_clearance  = max over run of (lowest_point_y - GROUND_Y)
 *
 * Each weight can be dialled to zero to turn a component off, so fitness
 * variants are config changes rather than code changes.
 */

import { Edge, Vec2, World } from "planck";

import {
  DEFAULT_AIRBORNE_THRESHOLD,
  DEFAULT_BOOTSTRAP_WEIGHT,
  DEFAULT_DT,
  DEFAULT_INTEGRATED_BONUS,
  DEFAULT_LIFT_WEIGHT,
  DEFAULT_MAX_CLEARANCE_WEIGHT,
  DEFAULT_PARSIMONY_COEFF,
  GRAVITY_Y,
  GROUND_THICKNESS,
  GROUND_Y,
  SETTLE_TIME,
  WORLD_WIDTH,
} from "./constants";
import { Creature } from "./creature";
import type { FitnessWeights } from "./types";

export interface SimulationOptions extends Partial<FitnessWeights> {}

const VELOCITY_ITERATIONS = 8;
const POSITION_ITERATIONS = 3;

export class Simulation {
  readonly world: World;
  readonly creature: Creature;
  readonly ground: Vec2[] = [];

  readonly parsimonyCoeff: number;
  readonly airborneThreshold: number;
  readonly liftWeight: number;
  readonly bootstrapWeight: number;
  readonly integratedBonus: number;
  readonly maxClearanceWeight: number;

  t = 0;
  spawnY: number;
  spawnComY: number;
  maxLiftScore = 0;
  maxRawComRise = 0;
  integratedLift = 0;
  maxClearance = 0;
  totalAirborneTime = 0;

  constructor(genome: Float64Array, opts: SimulationOptions = {}) {
    this.world = new World(new Vec2(0, GRAVITY_Y));

    // Static ground as a single wide edge; extend well past the visible area
    // so the creature can never fall off the world.
    const groundBody = this.world.createBody({ type: "static" });
    const left = new Vec2(-WORLD_WIDTH * 2, GROUND_Y);
    const right = new Vec2(WORLD_WIDTH * 3, GROUND_Y);
    groundBody.createFixture({
      shape: new Edge(left, right),
      friction: 1.0,
      restitution: 0,
    });
    this.ground.push(left, right);

    const spawnX = WORLD_WIDTH / 2;
    this.creature = new Creature(this.world, spawnX, GROUND_Y, genome);

    this.parsimonyCoeff = opts.parsimony_coeff ?? DEFAULT_PARSIMONY_COEFF;
    this.airborneThreshold =
      opts.airborne_threshold ?? DEFAULT_AIRBORNE_THRESHOLD;
    this.liftWeight = opts.lift_weight ?? DEFAULT_LIFT_WEIGHT;
    this.bootstrapWeight = opts.bootstrap_weight ?? DEFAULT_BOOTSTRAP_WEIGHT;
    this.integratedBonus = opts.integrated_bonus ?? DEFAULT_INTEGRATED_BONUS;
    this.maxClearanceWeight =
      opts.max_clearance_weight ?? DEFAULT_MAX_CLEARANCE_WEIGHT;

    this.spawnY = this.creature.spawnY;
    this.spawnComY = this.creature.centerOfMassY;
  }

  step(dt = DEFAULT_DT) {
    this.creature.update(this.t);
    this.world.step(dt, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    this.t += dt;
    if (this.t < SETTLE_TIME) return;

    const comRise = this.creature.centerOfMassY - this.spawnComY;
    if (comRise > this.maxRawComRise) this.maxRawComRise = comRise;

    const clearance = this.creature.lowestPointY - GROUND_Y;
    if (clearance > this.maxClearance) this.maxClearance = clearance;

    let clearanceFactor = 0;
    if (clearance > 0) {
      clearanceFactor = clearance / this.airborneThreshold;
      if (clearanceFactor > 1) clearanceFactor = 1;
    }

    if (comRise > 0 && clearanceFactor > 0) {
      const instantLift = comRise * clearanceFactor;
      if (instantLift > this.maxLiftScore) this.maxLiftScore = instantLift;
      this.integratedLift += instantLift * dt;
    }

    if (clearance > this.airborneThreshold) {
      this.totalAirborneTime += dt;
    }
  }

  get liftScore(): number {
    return this.maxLiftScore;
  }

  get rawComRise(): number {
    return this.maxRawComRise;
  }

  get integratedLiftScore(): number {
    return this.integratedLift;
  }

  get maxClearanceReached(): number {
    return this.maxClearance;
  }

  get rawFitness(): number {
    return (
      this.liftWeight * this.maxLiftScore +
      this.integratedBonus * this.integratedLift +
      this.bootstrapWeight * this.maxRawComRise +
      this.maxClearanceWeight * this.maxClearance
    );
  }

  get parsimonyPenalty(): number {
    const extra = Math.max(0, this.creature.activeJointsCount - 1);
    return this.parsimonyCoeff * extra;
  }

  get fitness(): number {
    return Math.max(0, this.rawFitness - this.parsimonyPenalty);
  }

  run(duration = 4, dt = DEFAULT_DT): number {
    const nSteps = Math.floor(duration / dt);
    for (let i = 0; i < nSteps; i++) {
      this.step(dt);
    }
    return this.fitness;
  }
}

/** Evaluate a single genome headlessly. Used by the worker pool. */
export function fitnessFromGenome(
  genome: Float64Array,
  duration = 4,
  opts: SimulationOptions = {},
): number {
  const sim = new Simulation(genome, opts);
  return sim.run(duration);
}
