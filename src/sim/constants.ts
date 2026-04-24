/**
 * Numerical constants shared by the simulation, creature, and GA modules.
 * Values mirror the Python source (creature.py, simulation.py) so that
 * the browser port behaves as close to the reference implementation as
 * planck.js (Box2D) allows.
 */

// ---------- physics: joint and limb sizing ----------
export const JOINT_RADIUS = 8;
export const JOINT_MASS = 0.3;
export const LIMB_THICKNESS = 6;
export const LIMB_MASS_PER_UNIT = 0.01;
export const LIMB_MIN_LENGTH = 20;
export const LIMB_MAX_LENGTH = 80;

/** Shared collision-filter group index. Negative values in Box2D mean
 *  "never collide with fixtures sharing this group index", which is the
 *  direct equivalent of pymunk.ShapeFilter(group=1) in the Python code. */
export const CREATURE_GROUP_INDEX = -1;

export const MOTOR_MAX_FORCE = 60_000;
export const MOTOR_KP = 8.0;
export const MOTOR_MAX_RATE = 20.0;
/** Pymunk's SimpleMotor stores rate as (bodyA.omega - bodyB.omega), whereas
 *  Box2D's revolute motor drives (bodyB.omega - bodyA.omega). The Python
 *  code sets MOTOR_SIGN = -1 to compensate for pymunk's convention; for the
 *  Box2D port the equivalent is MOTOR_SIGN = +1, which is the natural case. */
export const MOTOR_SIGN = 1.0;

// ---------- morphology sizing ----------
export const J_MAX = 5;
export const N_OPTIONAL_JOINTS = J_MAX - 1;
export const N_TERM_PER_JOINT = 2;
export const N_TERM_TOTAL = J_MAX * N_TERM_PER_JOINT; // 10
export const MAX_DEGREE = 3;

export const FLOATS_PER_OPTIONAL_JOINT = 4; // active, parent_idx, attach_angle, length
export const FLOATS_PER_TERMINAL = 3; // active, angle, length
export const MORPH_SIZE =
  N_OPTIONAL_JOINTS * FLOATS_PER_OPTIONAL_JOINT +
  N_TERM_TOTAL * FLOATS_PER_TERMINAL; // 16 + 30 = 46

// ---------- controller sizing ----------
export const N_CONNECTING_MOTORS = N_OPTIONAL_JOINTS; // 4
export const N_TERM_MOTORS = N_TERM_TOTAL; // 10
export const N_MOTORS = N_CONNECTING_MOTORS + N_TERM_MOTORS; // 14

export const N_HIDDEN = 24;
export const N_GLOBAL_INPUTS = 4; // vx, vy, sin(t), cos(t)
export const N_INPUTS = N_GLOBAL_INPUTS + N_MOTORS; // 18
export const N_OUTPUTS = N_MOTORS; // 14

export const CTRL_SIZE =
  N_HIDDEN * N_INPUTS + N_HIDDEN + N_OUTPUTS * N_HIDDEN + N_OUTPUTS; // 432 + 24 + 336 + 14 = 806

export const GENOME_SIZE = MORPH_SIZE + CTRL_SIZE; // 852

// ---------- world ----------
export const WORLD_WIDTH = 800;
export const WORLD_HEIGHT = 600;
export const GROUND_Y = 50;
export const GRAVITY_Y = -900;
export const GROUND_THICKNESS = 5;
export const DEFAULT_DT = 1 / 60;
/** Grace period during which fitness updates are ignored, so the spawn
 *  transient does not contaminate the score. */
export const SETTLE_TIME = 0.2;

// ---------- default fitness weights ----------
export const DEFAULT_PARSIMONY_COEFF = 2.0;
export const DEFAULT_AIRBORNE_THRESHOLD = 10.0;
export const DEFAULT_LIFT_WEIGHT = 1.0;
export const DEFAULT_BOOTSTRAP_WEIGHT = 0.05;
export const DEFAULT_INTEGRATED_BONUS = 0.0;
export const DEFAULT_MAX_CLEARANCE_WEIGHT = 1.0;
