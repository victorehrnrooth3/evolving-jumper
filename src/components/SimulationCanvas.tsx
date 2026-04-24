/**
 * Canvas-based renderer for the planck.js world. Direct port of renderer.py:
 *  - flip y (world is y-up, screen is y-down)
 *  - pass 1 paints static ground + limb segments
 *  - pass 2 paints joint circles on top
 *
 * Works with or without a live Simulation. When sim is null we draw an empty
 * world with just the ground, matching the "waiting for first generation"
 * placeholder in the Python app.
 */

import { useEffect, useRef } from "react";

import type { Simulation } from "../sim/simulation";
import {
  GROUND_THICKNESS,
  GROUND_Y,
  JOINT_RADIUS,
  LIMB_THICKNESS,
  WORLD_WIDTH,
} from "../sim/constants";

const COLOR_BG = "#1a1c26";
const COLOR_GROUND = "#5a8c5a";
const COLOR_LIMB = "#dcc86e";
const COLOR_JOINT_FILL = "#dc7878";
const COLOR_JOINT_EDGE = "#ffb4b4";

export interface SimulationCanvasProps {
  simulation: Simulation | null;
  width?: number;
  height?: number;
  className?: string;
}

export function SimulationCanvas({
  simulation,
  width = 900,
  height = 600,
  className,
}: SimulationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    draw(ctx, simulation, width, height);
  });

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      style={{ imageRendering: "crisp-edges" }}
    />
  );
}

function toScreen(
  x: number,
  y: number,
  height: number,
): [number, number] {
  return [x, height - y];
}

function draw(
  ctx: CanvasRenderingContext2D,
  simulation: Simulation | null,
  width: number,
  height: number,
) {
  ctx.fillStyle = COLOR_BG;
  ctx.fillRect(0, 0, width, height);

  // Ground: draw as a single horizontal band regardless of whether the sim
  // exists, so the placeholder state is not jarring.
  ctx.strokeStyle = COLOR_GROUND;
  ctx.lineWidth = Math.max(1, GROUND_THICKNESS * 2);
  ctx.beginPath();
  const [gx0, gy0] = toScreen(-WORLD_WIDTH * 2, GROUND_Y, height);
  const [gx1, gy1] = toScreen(WORLD_WIDTH * 3, GROUND_Y, height);
  ctx.moveTo(gx0, gy0);
  ctx.lineTo(gx1, gy1);
  ctx.stroke();

  if (!simulation) return;

  // Limbs: iterate every limb body's user-data to get its length.
  ctx.strokeStyle = COLOR_LIMB;
  ctx.lineWidth = Math.max(2, LIMB_THICKNESS);
  ctx.lineCap = "butt";
  for (let i = 0; i < simulation.creature.limbBodies.length; i++) {
    const body = simulation.creature.limbBodies[i];
    const length = simulation.creature.limbLengths[i];
    const aw = body.getWorldPoint({ x: 0, y: 0 });
    const bw = body.getWorldPoint({ x: length, y: 0 });
    const [ax, ay] = toScreen(aw.x, aw.y, height);
    const [bx, by] = toScreen(bw.x, bw.y, height);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  // Joints on top.
  for (const body of simulation.creature.jointBodies) {
    if (!body) continue;
    const pos = body.getPosition();
    const [cx, cy] = toScreen(pos.x, pos.y, height);
    const r = Math.max(2, JOINT_RADIUS);
    ctx.fillStyle = COLOR_JOINT_FILL;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLOR_JOINT_EDGE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
}
