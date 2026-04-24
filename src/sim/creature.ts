/**
 * Creature: a tree of circular joints connected by limbs.
 *
 * Morphology (which optional joints and which terminal limbs exist) is
 * encoded in the first MORPH_SIZE floats of the genome. The remaining
 * CTRL_SIZE floats describe a fixed-size MLP controller.
 *
 * Direct port of creature.py. Physics uses planck.js (Box2D):
 *  - joint circles   -> dynamic body + Circle fixture
 *  - limbs           -> dynamic body + thin Box polygon fixture
 *  - pivots          -> RevoluteJoint with enableMotor
 */

import {
  Body,
  Box,
  Circle,
  RevoluteJoint,
  Vec2,
  World,
} from "planck";

import {
  CREATURE_GROUP_INDEX,
  CTRL_SIZE,
  FLOATS_PER_OPTIONAL_JOINT,
  FLOATS_PER_TERMINAL,
  GENOME_SIZE,
  J_MAX,
  JOINT_MASS,
  JOINT_RADIUS,
  LIMB_MASS_PER_UNIT,
  LIMB_MAX_LENGTH,
  LIMB_MIN_LENGTH,
  LIMB_THICKNESS,
  MAX_DEGREE,
  MORPH_SIZE,
  MOTOR_KP,
  MOTOR_MAX_FORCE,
  MOTOR_MAX_RATE,
  MOTOR_SIGN,
  N_CONNECTING_MOTORS,
  N_GLOBAL_INPUTS,
  N_INPUTS,
  N_MOTORS,
  N_OPTIONAL_JOINTS,
  N_TERM_PER_JOINT,
} from "./constants";
import { NeuralController } from "./mlp";

interface MotorSlot {
  joint: RevoluteJoint;
  parentBody: Body;
  limbBody: Body;
  restAngle: number;
}

interface ConnectingInfo {
  parentIdx: number;
  childIdx: number;
  length: number;
  angle: number;
  motorSlot: number;
}

interface TerminalInfo {
  jointIdx: number;
  length: number;
  angle: number;
  motorSlot: number;
  tipRel: [number, number];
}

function clampLength(raw: number): number {
  const u = 0.5 * (Math.tanh(raw) + 1.0);
  return LIMB_MIN_LENGTH + u * (LIMB_MAX_LENGTH - LIMB_MIN_LENGTH);
}

function pickParent(raw: number, nParents: number): number {
  if (nParents <= 1) return 0;
  const u = 0.5 * (Math.tanh(raw) + 1.0);
  return Math.min(Math.floor(u * nParents), nParents - 1);
}

function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Shape types we tag onto user-data so the renderer can tell joints apart
 *  from limbs without re-deriving the information from fixture geometry. */
export type CreatureShapeKind = "joint" | "limb";

export interface CreatureShapeData {
  kind: CreatureShapeKind;
  /** Limb length in world units (limbs only). */
  length?: number;
}

export class Creature {
  readonly world: World;
  readonly genome: Float64Array;
  readonly bodies: Body[] = [];
  readonly limbBodies: Body[] = [];
  readonly limbLengths: number[] = [];
  readonly jointBodies: (Body | null)[] = Array(J_MAX).fill(null);
  readonly motorSlots: (MotorSlot | null)[] = Array(N_MOTORS).fill(null);
  readonly controller: NeuralController;
  readonly spawnY: number;
  readonly activeJointsCount: number;

  /** Pre-allocated input buffer so update() never allocates per-frame. */
  private readonly inputBuffer: Float64Array = new Float64Array(N_INPUTS);

  constructor(
    world: World,
    spawnX: number,
    floorY: number,
    genome: Float64Array,
  ) {
    if (genome.length !== GENOME_SIZE) {
      throw new Error(
        `Genome length ${genome.length} != expected ${GENOME_SIZE}`,
      );
    }
    this.world = world;
    this.genome = genome;

    const morph = genome.subarray(0, MORPH_SIZE);
    const ctrl = genome.subarray(MORPH_SIZE, MORPH_SIZE + CTRL_SIZE);

    const { jointPos, active, connecting, terminal } = this.plan(morph, spawnX);
    this.activeJointsCount = active.reduce(
      (acc, flag) => acc + (flag ? 1 : 0),
      0,
    );

    const yShift = this.computeYShift(jointPos, active, terminal, floorY);
    this.build(jointPos, active, connecting, terminal, yShift);

    this.spawnY = jointPos[0]![1] + yShift;
    this.controller = new NeuralController(ctrl);
  }

  // ------- planning (no physics yet, just geometry) -------

  private plan(morph: Float64Array, spawnX: number) {
    const jointPos: ([number, number] | null)[] = Array(J_MAX).fill(null);
    jointPos[0] = [spawnX, 0];
    const active: boolean[] = Array(J_MAX).fill(false);
    active[0] = true;
    const degrees: number[] = Array(J_MAX).fill(0);

    const connecting: ConnectingInfo[] = [];
    for (let s = 0; s < N_OPTIONAL_JOINTS; s++) {
      const j = s + 1;
      const off = s * FLOATS_PER_OPTIONAL_JOINT;
      const activeRaw = morph[off];
      const parentRaw = morph[off + 1];
      const angleRaw = morph[off + 2];
      const lengthRaw = morph[off + 3];
      if (activeRaw <= 0) continue;
      const parentsAvail: number[] = [];
      for (let i = 0; i < j; i++) {
        if (active[i]) parentsAvail.push(i);
      }
      if (parentsAvail.length === 0) continue;
      const parent = parentsAvail[pickParent(parentRaw, parentsAvail.length)];
      if (degrees[parent] >= MAX_DEGREE) continue;
      const length = clampLength(lengthRaw);
      const angle = angleRaw;
      const [px, py] = jointPos[parent]!;
      const cx = px + length * Math.cos(angle);
      const cy = py + length * Math.sin(angle);
      active[j] = true;
      jointPos[j] = [cx, cy];
      degrees[parent]++;
      degrees[j]++;
      connecting.push({
        parentIdx: parent,
        childIdx: j,
        length,
        angle,
        motorSlot: s, // 0..3
      });
    }

    const terminal: TerminalInfo[] = [];
    const termBase = N_OPTIONAL_JOINTS * FLOATS_PER_OPTIONAL_JOINT;
    for (let j = 0; j < J_MAX; j++) {
      if (!active[j]) continue;
      for (let t = 0; t < N_TERM_PER_JOINT; t++) {
        const termIdx = j * N_TERM_PER_JOINT + t;
        const off = termBase + termIdx * FLOATS_PER_TERMINAL;
        const activeRaw = morph[off];
        const angleRaw = morph[off + 1];
        const lengthRaw = morph[off + 2];
        if (activeRaw <= 0) continue;
        if (degrees[j] >= MAX_DEGREE) continue;
        const length = clampLength(lengthRaw);
        const angle = angleRaw;
        const [jx, jy] = jointPos[j]!;
        const tip: [number, number] = [
          jx + length * Math.cos(angle),
          jy + length * Math.sin(angle),
        ];
        degrees[j]++;
        terminal.push({
          jointIdx: j,
          length,
          angle,
          motorSlot: N_CONNECTING_MOTORS + termIdx, // 4..13
          tipRel: tip,
        });
      }
    }

    return { jointPos, active, connecting, terminal };
  }

  private computeYShift(
    jointPos: ([number, number] | null)[],
    active: boolean[],
    terminal: TerminalInfo[],
    floorY: number,
    buffer = 5,
  ): number {
    let minY = Infinity;
    for (let i = 0; i < J_MAX; i++) {
      if (active[i]) {
        const y = jointPos[i]![1];
        if (y < minY) minY = y;
      }
    }
    for (const term of terminal) {
      if (term.tipRel[1] < minY) minY = term.tipRel[1];
    }
    return floorY + buffer - minY;
  }

  // ------- physics construction -------

  private build(
    jointPos: ([number, number] | null)[],
    active: boolean[],
    connecting: ConnectingInfo[],
    terminal: TerminalInfo[],
    yShift: number,
  ) {
    for (let i = 0; i < J_MAX; i++) {
      if (!active[i]) continue;
      const [x, y] = jointPos[i]!;
      const body = this.world.createBody({
        type: "dynamic",
        position: new Vec2(x, y + yShift),
      });
      const area = Math.PI * JOINT_RADIUS * JOINT_RADIUS;
      body.createFixture({
        shape: new Circle(JOINT_RADIUS),
        density: JOINT_MASS / area,
        friction: 0.9,
        filterGroupIndex: CREATURE_GROUP_INDEX,
      });
      body.setUserData({ kind: "joint" } satisfies CreatureShapeData);
      this.jointBodies[i] = body;
      this.bodies.push(body);
    }

    for (const info of connecting) {
      const parentBody = this.jointBodies[info.parentIdx]!;
      const childBody = this.jointBodies[info.childIdx]!;
      const limbBody = this.makeLimb(
        parentBody.getPosition(),
        info.length,
        info.angle,
      );

      const parentPivot = new RevoluteJoint(
        {
          bodyA: parentBody,
          bodyB: limbBody,
          localAnchorA: new Vec2(0, 0),
          localAnchorB: new Vec2(0, 0),
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: MOTOR_MAX_FORCE,
          collideConnected: false,
        },
        parentBody,
        limbBody,
      );
      this.world.createJoint(parentPivot);

      const childPivot = new RevoluteJoint(
        {
          bodyA: childBody,
          bodyB: limbBody,
          localAnchorA: new Vec2(0, 0),
          localAnchorB: new Vec2(info.length, 0),
          enableMotor: false,
          collideConnected: false,
        },
        childBody,
        limbBody,
      );
      this.world.createJoint(childPivot);

      this.motorSlots[info.motorSlot] = {
        joint: parentPivot,
        parentBody,
        limbBody,
        restAngle: info.angle,
      };
    }

    for (const info of terminal) {
      const jBody = this.jointBodies[info.jointIdx]!;
      const limbBody = this.makeLimb(
        jBody.getPosition(),
        info.length,
        info.angle,
      );
      const pivot = new RevoluteJoint(
        {
          bodyA: jBody,
          bodyB: limbBody,
          localAnchorA: new Vec2(0, 0),
          localAnchorB: new Vec2(0, 0),
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: MOTOR_MAX_FORCE,
          collideConnected: false,
        },
        jBody,
        limbBody,
      );
      this.world.createJoint(pivot);

      this.motorSlots[info.motorSlot] = {
        joint: pivot,
        parentBody: jBody,
        limbBody,
        restAngle: info.angle,
      };
    }
  }

  private makeLimb(startPos: Vec2, length: number, angle: number): Body {
    const mass = Math.max(0.1, LIMB_MASS_PER_UNIT * length);
    const body = this.world.createBody({
      type: "dynamic",
      position: new Vec2(startPos.x, startPos.y),
      angle,
    });
    // Box2D Box shape vertices are centered at the body origin by default,
    // so we offset it to cover [0, length] along the body's local x axis.
    const halfL = length / 2;
    const halfT = LIMB_THICKNESS / 2;
    const shape = new Box(halfL, halfT, new Vec2(halfL, 0), 0);
    const area = length * LIMB_THICKNESS;
    body.createFixture({
      shape,
      density: mass / area,
      friction: 0.9,
      filterGroupIndex: CREATURE_GROUP_INDEX,
    });
    body.setUserData({
      kind: "limb",
      length,
    } satisfies CreatureShapeData);
    this.bodies.push(body);
    this.limbBodies.push(body);
    this.limbLengths.push(length);
    return body;
  }

  // ------- runtime helpers -------

  get torsoPosition(): Vec2 {
    return this.jointBodies[0]!.getPosition();
  }

  /** Mass-weighted average y of active joint bodies. Matches
   *  creature.py#center_of_mass_y (joints only, limbs excluded). */
  get centerOfMassY(): number {
    let totalMass = 0;
    let totalMy = 0;
    for (const body of this.jointBodies) {
      if (!body) continue;
      const m = body.getMass();
      totalMass += m;
      totalMy += m * body.getPosition().y;
    }
    if (totalMass === 0) return 0;
    return totalMy / totalMass;
  }

  /** Minimum world-space y touched by any creature shape. Accounts for the
   *  circle radius / limb thickness so a skimming limb reports its actual
   *  contact height. Matches creature.py#lowest_point_y. */
  get lowestPointY(): number {
    let minY = Infinity;
    // Joint circles.
    for (let i = 0; i < J_MAX; i++) {
      const body = this.jointBodies[i];
      if (!body) continue;
      const y = body.getPosition().y - JOINT_RADIUS;
      if (y < minY) minY = y;
    }
    // Limb segments: evaluate both endpoints in world space.
    for (let i = 0; i < this.limbBodies.length; i++) {
      const body = this.limbBodies[i];
      const length = this.limbLengths[i];
      const aWorld = body.getWorldPoint(new Vec2(0, 0));
      const bWorld = body.getWorldPoint(new Vec2(length, 0));
      const ay = aWorld.y - LIMB_THICKNESS / 2;
      const by = bWorld.y - LIMB_THICKNESS / 2;
      if (ay < minY) minY = ay;
      if (by < minY) minY = by;
    }
    return minY;
  }

  update(t: number) {
    const root = this.jointBodies[0]!;
    const vel = root.getLinearVelocity();
    const inputs = this.inputBuffer;
    inputs[0] = vel.x / 500;
    inputs[1] = vel.y / 500;
    inputs[2] = Math.sin(t);
    inputs[3] = Math.cos(t);

    for (let i = 0; i < N_MOTORS; i++) {
      const slot = this.motorSlots[i];
      if (!slot) {
        inputs[N_GLOBAL_INPUTS + i] = 0;
        continue;
      }
      const rel = normalizeAngle(
        slot.limbBody.getAngle() - slot.parentBody.getAngle(),
      );
      inputs[N_GLOBAL_INPUTS + i] = rel / Math.PI;
    }

    const outputs = this.controller.forward(inputs);

    for (let i = 0; i < N_MOTORS; i++) {
      const slot = this.motorSlots[i];
      if (!slot) continue;
      const target = slot.restAngle + outputs[i] * Math.PI;
      const current =
        slot.limbBody.getAngle() - slot.parentBody.getAngle();
      const error = normalizeAngle(target - current);
      let rate = MOTOR_KP * error;
      if (rate > MOTOR_MAX_RATE) rate = MOTOR_MAX_RATE;
      else if (rate < -MOTOR_MAX_RATE) rate = -MOTOR_MAX_RATE;
      slot.joint.setMotorSpeed(MOTOR_SIGN * rate);
    }
  }
}

/** Back-compat accessor mirroring creature.py#genome_size_for. */
export function genomeSizeFor(): number {
  return GENOME_SIZE;
}
