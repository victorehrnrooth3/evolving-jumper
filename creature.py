"""Creature: a tree of circular joints connected by limbs.

Morphology (which optional joints and which terminal limbs exist) is encoded in
the first 46 floats of the genome. The remaining 806 floats are a fixed-size
MLP controller that drives all possible motor slots; inactive slots receive
zero input and their outputs are ignored.

A genome is always valid because:
  * Optional joints are processed in order; each child's parent is an already-
    active joint with a lower index, so the tree is guaranteed acyclic.
  * The degree cap (<= 3 connections per joint) is enforced during decoding.
  * Lengths and angles are clamped to physically reasonable ranges.
"""

import math

import numpy as np
import pymunk


# ---------- physics parameters ----------
JOINT_RADIUS = 8
JOINT_MASS = 0.3
LIMB_THICKNESS = 6
LIMB_MASS_PER_UNIT = 0.01
LIMB_MIN_LENGTH = 20
LIMB_MAX_LENGTH = 80

CREATURE_GROUP = 1

MOTOR_MAX_FORCE = 60_000
MOTOR_KP = 8.0
MOTOR_MAX_RATE = 20.0
MOTOR_SIGN = -1.0  # pymunk SimpleMotor rate convention


# ---------- morphology sizing ----------
J_MAX = 5  # total joints including root
N_OPTIONAL_JOINTS = J_MAX - 1  # joints 1..4
N_TERM_PER_JOINT = 2
N_TERM_TOTAL = J_MAX * N_TERM_PER_JOINT  # 10
MAX_DEGREE = 3

FLOATS_PER_OPTIONAL_JOINT = 4  # active, parent_idx, attach_angle, length
FLOATS_PER_TERMINAL = 3  # active, angle, length
MORPH_SIZE = (
    N_OPTIONAL_JOINTS * FLOATS_PER_OPTIONAL_JOINT
    + N_TERM_TOTAL * FLOATS_PER_TERMINAL
)  # 16 + 30 = 46

# ---------- controller sizing ----------
N_CONNECTING_MOTORS = N_OPTIONAL_JOINTS  # 4
N_TERM_MOTORS = N_TERM_TOTAL  # 10
N_MOTORS = N_CONNECTING_MOTORS + N_TERM_MOTORS  # 14

N_HIDDEN = 24
N_GLOBAL_INPUTS = 4  # vx, vy, sin(t), cos(t)
N_INPUTS = N_GLOBAL_INPUTS + N_MOTORS  # 18
N_OUTPUTS = N_MOTORS  # 14

CTRL_SIZE = (
    N_HIDDEN * N_INPUTS + N_HIDDEN + N_OUTPUTS * N_HIDDEN + N_OUTPUTS
)  # 432 + 24 + 336 + 14 = 806

GENOME_SIZE = MORPH_SIZE + CTRL_SIZE  # 852


def genome_size_for(_n_limbs=None):
    """Back-compat wrapper; the new genome size is fixed."""
    return GENOME_SIZE


# ---------- genome helpers ----------

def _clamp_length(raw):
    """Map a raw float in R to a length in [LIMB_MIN_LENGTH, LIMB_MAX_LENGTH]."""
    u = 0.5 * (math.tanh(float(raw)) + 1.0)
    return LIMB_MIN_LENGTH + u * (LIMB_MAX_LENGTH - LIMB_MIN_LENGTH)


def _pick_parent(raw, n_parents):
    """Map a raw float in R to an integer index in [0, n_parents-1]."""
    if n_parents <= 1:
        return 0
    u = 0.5 * (math.tanh(float(raw)) + 1.0)
    idx = int(u * n_parents)
    return min(idx, n_parents - 1)


def _normalize_angle(a):
    return math.atan2(math.sin(a), math.cos(a))


# ---------- controller ----------

class NeuralController:
    """Two-layer MLP reading the last CTRL_SIZE floats of the genome."""

    def __init__(self, ctrl_genome):
        if len(ctrl_genome) != CTRL_SIZE:
            raise ValueError(f"controller genome size {len(ctrl_genome)} != {CTRL_SIZE}")
        idx = 0
        w1_size = N_HIDDEN * N_INPUTS
        self.W1 = ctrl_genome[idx : idx + w1_size].reshape(N_HIDDEN, N_INPUTS)
        idx += w1_size
        self.b1 = ctrl_genome[idx : idx + N_HIDDEN]
        idx += N_HIDDEN
        w2_size = N_OUTPUTS * N_HIDDEN
        self.W2 = ctrl_genome[idx : idx + w2_size].reshape(N_OUTPUTS, N_HIDDEN)
        idx += w2_size
        self.b2 = ctrl_genome[idx : idx + N_OUTPUTS]

    def forward(self, inputs):
        h = np.tanh(self.W1 @ inputs + self.b1)
        return np.tanh(self.W2 @ h + self.b2)


# ---------- internal structures ----------

class _MotorSlot:
    """A live motor together with its parent body, limb body, and rest angle."""
    __slots__ = ("motor", "parent_body", "limb_body", "rest_angle")

    def __init__(self, motor, parent_body, limb_body, rest_angle):
        self.motor = motor
        self.parent_body = parent_body
        self.limb_body = limb_body
        self.rest_angle = rest_angle


# ---------- creature ----------

class Creature:
    """A tree of joint circles plus limb segments driven by a shared MLP."""

    def __init__(self, space, spawn_x, floor_y, genome):
        self.space = space
        self.genome = np.asarray(genome, dtype=np.float64)
        if len(self.genome) != GENOME_SIZE:
            raise ValueError(
                f"Genome length {len(self.genome)} != expected {GENOME_SIZE}"
            )

        self.bodies = []
        self.shapes = []
        self.constraints = []
        self.joint_bodies = [None] * J_MAX
        self.motor_slots = [None] * N_MOTORS
        self.active_joints_count = 0

        morph = self.genome[:MORPH_SIZE]

        joint_pos, active, connecting, terminal = self._plan(morph, spawn_x)
        self.active_joints_count = sum(active)

        y_shift = self._compute_y_shift(joint_pos, active, terminal, floor_y)
        self._build(joint_pos, active, connecting, terminal, y_shift)

        self.spawn_y = joint_pos[0][1] + y_shift
        self.controller = NeuralController(self.genome[MORPH_SIZE:])

    # ---- planning (no physics yet, just geometry) ----

    def _plan(self, morph, spawn_x):
        joint_pos = [None] * J_MAX
        joint_pos[0] = (float(spawn_x), 0.0)
        active = [False] * J_MAX
        active[0] = True
        degrees = [0] * J_MAX

        connecting = []
        for s in range(N_OPTIONAL_JOINTS):
            j = s + 1
            off = s * FLOATS_PER_OPTIONAL_JOINT
            active_raw, parent_raw, angle_raw, length_raw = morph[off : off + 4]
            if active_raw <= 0:
                continue
            parents_avail = [i for i in range(j) if active[i]]
            if not parents_avail:
                continue
            parent = parents_avail[_pick_parent(parent_raw, len(parents_avail))]
            if degrees[parent] >= MAX_DEGREE:
                continue
            length = _clamp_length(length_raw)
            angle = float(angle_raw)
            px, py = joint_pos[parent]
            cx = px + length * math.cos(angle)
            cy = py + length * math.sin(angle)
            active[j] = True
            joint_pos[j] = (cx, cy)
            degrees[parent] += 1
            degrees[j] += 1
            connecting.append(
                {
                    "parent_idx": parent,
                    "child_idx": j,
                    "length": length,
                    "angle": angle,
                    "motor_slot": s,  # slots 0..3
                }
            )

        terminal = []
        term_base = N_OPTIONAL_JOINTS * FLOATS_PER_OPTIONAL_JOINT
        for j in range(J_MAX):
            if not active[j]:
                continue
            for t in range(N_TERM_PER_JOINT):
                term_idx = j * N_TERM_PER_JOINT + t
                off = term_base + term_idx * FLOATS_PER_TERMINAL
                active_raw, angle_raw, length_raw = morph[off : off + 3]
                if active_raw <= 0:
                    continue
                if degrees[j] >= MAX_DEGREE:
                    continue
                length = _clamp_length(length_raw)
                angle = float(angle_raw)
                jx, jy = joint_pos[j]
                tip = (
                    jx + length * math.cos(angle),
                    jy + length * math.sin(angle),
                )
                degrees[j] += 1
                terminal.append(
                    {
                        "joint_idx": j,
                        "length": length,
                        "angle": angle,
                        "motor_slot": N_CONNECTING_MOTORS + term_idx,  # 4..13
                        "tip_rel": tip,
                    }
                )

        return joint_pos, active, connecting, terminal

    def _compute_y_shift(self, joint_pos, active, terminal, floor_y, buffer=5):
        ys = [joint_pos[i][1] for i in range(J_MAX) if active[i]]
        for term in terminal:
            ys.append(term["tip_rel"][1])
        min_y = min(ys)
        return floor_y + buffer - min_y

    # ---- physics body construction ----

    def _build(self, joint_pos, active, connecting, terminal, y_shift):
        for i in range(J_MAX):
            if not active[i]:
                continue
            x, y = joint_pos[i]
            moment = pymunk.moment_for_circle(JOINT_MASS, 0, JOINT_RADIUS)
            body = pymunk.Body(JOINT_MASS, moment)
            body.position = (x, y + y_shift)
            shape = pymunk.Circle(body, JOINT_RADIUS)
            shape.friction = 0.9
            shape.filter = pymunk.ShapeFilter(group=CREATURE_GROUP)
            self.space.add(body, shape)
            self.joint_bodies[i] = body
            self.bodies.append(body)
            self.shapes.append(shape)

        for info in connecting:
            p_body = self.joint_bodies[info["parent_idx"]]
            c_body = self.joint_bodies[info["child_idx"]]
            limb_body, limb_shape = self._make_limb(
                start_pos=p_body.position,
                length=info["length"],
                angle=info["angle"],
            )
            pivot_p = pymunk.PivotJoint(p_body, limb_body, (0, 0), (0, 0))
            pivot_p.collide_bodies = False
            self.space.add(pivot_p)
            self.constraints.append(pivot_p)

            pivot_c = pymunk.PivotJoint(c_body, limb_body, (0, 0), (info["length"], 0))
            pivot_c.collide_bodies = False
            self.space.add(pivot_c)
            self.constraints.append(pivot_c)

            motor = pymunk.SimpleMotor(p_body, limb_body, 0.0)
            motor.max_force = MOTOR_MAX_FORCE
            self.space.add(motor)
            self.constraints.append(motor)

            self.motor_slots[info["motor_slot"]] = _MotorSlot(
                motor=motor,
                parent_body=p_body,
                limb_body=limb_body,
                rest_angle=info["angle"],
            )

        for info in terminal:
            j_body = self.joint_bodies[info["joint_idx"]]
            limb_body, limb_shape = self._make_limb(
                start_pos=j_body.position,
                length=info["length"],
                angle=info["angle"],
            )
            pivot = pymunk.PivotJoint(j_body, limb_body, (0, 0), (0, 0))
            pivot.collide_bodies = False
            self.space.add(pivot)
            self.constraints.append(pivot)

            motor = pymunk.SimpleMotor(j_body, limb_body, 0.0)
            motor.max_force = MOTOR_MAX_FORCE
            self.space.add(motor)
            self.constraints.append(motor)

            self.motor_slots[info["motor_slot"]] = _MotorSlot(
                motor=motor,
                parent_body=j_body,
                limb_body=limb_body,
                rest_angle=info["angle"],
            )

    def _make_limb(self, start_pos, length, angle):
        mass = max(0.1, LIMB_MASS_PER_UNIT * length)
        moment = pymunk.moment_for_segment(mass, (0, 0), (length, 0), LIMB_THICKNESS)
        body = pymunk.Body(mass, moment)
        body.position = start_pos
        body.angle = angle
        shape = pymunk.Segment(body, (0, 0), (length, 0), LIMB_THICKNESS / 2)
        shape.friction = 0.9
        shape.filter = pymunk.ShapeFilter(group=CREATURE_GROUP)
        self.space.add(body, shape)
        self.bodies.append(body)
        self.shapes.append(shape)
        return body, shape

    # ---- runtime ----

    @property
    def torso_position(self):
        """Back-compat: root joint position."""
        return self.joint_bodies[0].position

    @property
    def center_of_mass_y(self):
        """Mass-weighted average y of active joint bodies.

        Joints anchor the creature's mass; lighter limbs are intentionally
        excluded so that swinging a single free limb does not visibly shift
        the CoM.
        """
        total_mass = 0.0
        total_my = 0.0
        for body in self.joint_bodies:
            if body is None:
                continue
            total_mass += body.mass
            total_my += body.mass * body.position.y
        if total_mass == 0.0:
            return 0.0
        return total_my / total_mass

    @property
    def lowest_point_y(self):
        """Minimum world-space y touched by any creature shape.

        Accounts for shape radius/thickness so that a limb skimming the
        ground still reports a y value at its actual contact height.
        """
        min_y = float("inf")
        for shape in self.shapes:
            if isinstance(shape, pymunk.Circle):
                y = shape.body.position.y - shape.radius
                if y < min_y:
                    min_y = y
            elif isinstance(shape, pymunk.Segment):
                body = shape.body
                ay = body.local_to_world(shape.a).y - shape.radius
                by = body.local_to_world(shape.b).y - shape.radius
                if ay < min_y:
                    min_y = ay
                if by < min_y:
                    min_y = by
        return min_y

    def update(self, t):
        root = self.joint_bodies[0]
        vx, vy = root.velocity
        inputs = np.zeros(N_INPUTS, dtype=np.float64)
        inputs[0] = vx / 500.0
        inputs[1] = vy / 500.0
        inputs[2] = math.sin(t)
        inputs[3] = math.cos(t)

        for i, slot in enumerate(self.motor_slots):
            if slot is None:
                continue
            rel = _normalize_angle(slot.limb_body.angle - slot.parent_body.angle)
            inputs[N_GLOBAL_INPUTS + i] = rel / math.pi

        outputs = self.controller.forward(inputs)

        for i, slot in enumerate(self.motor_slots):
            if slot is None:
                continue
            target = slot.rest_angle + float(outputs[i]) * math.pi
            current = slot.limb_body.angle - slot.parent_body.angle
            error = _normalize_angle(target - current)
            rate = float(np.clip(MOTOR_KP * error, -MOTOR_MAX_RATE, MOTOR_MAX_RATE))
            slot.motor.rate = MOTOR_SIGN * rate
