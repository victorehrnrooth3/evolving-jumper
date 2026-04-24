/**
 * Small in-canvas fitness chart. Mirrors renderer.py#_draw_chart.
 * Plots best and mean fitness over generations.
 */

import { useEffect, useRef } from "react";

import type { GenerationStats } from "../sim/types";

const CHART_BG = "#12141c";
const CHART_BORDER = "#5a5a6e";
const CHART_BEST = "#ffd250";
const CHART_MEAN = "#78b4ff";
const CHART_AXIS = "#464658";
const TEXT_COLOR = "#e6e6eb";

export interface FitnessChartProps {
  history: GenerationStats[];
  width?: number;
  height?: number;
  className?: string;
}

export function FitnessChart({
  history,
  width = 280,
  height = 160,
  className,
}: FitnessChartProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    draw(ctx, history, width, height);
  });

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className={className}
      style={{ imageRendering: "crisp-edges" }}
    />
  );
}

function draw(
  ctx: CanvasRenderingContext2D,
  history: GenerationStats[],
  width: number,
  height: number,
) {
  ctx.fillStyle = CHART_BG;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = CHART_BORDER;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  ctx.fillStyle = TEXT_COLOR;
  ctx.font = "12px Consolas, monospace";
  ctx.textBaseline = "top";
  ctx.fillText("fitness by generation", 6, 4);

  if (history.length === 0) return;

  const padL = 32;
  const padR = 10;
  const padT = 22;
  const padB = 18;
  const plotX = padL;
  const plotY = padT;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  let yMax = 1;
  for (const h of history) {
    if (h.best_fitness > yMax) yMax = h.best_fitness;
  }

  ctx.strokeStyle = CHART_AXIS;
  ctx.beginPath();
  ctx.moveTo(plotX, plotY + plotH);
  ctx.lineTo(plotX + plotW, plotY + plotH);
  ctx.moveTo(plotX, plotY);
  ctx.lineTo(plotX, plotY + plotH);
  ctx.stroke();

  const n = history.length;
  const points = (valFn: (h: GenerationStats) => number): [number, number][] => {
    const pts: [number, number][] = [];
    if (n === 1) {
      const v = valFn(history[0]);
      pts.push([plotX, plotY + plotH - (v / yMax) * plotH]);
      return pts;
    }
    for (let i = 0; i < n; i++) {
      const v = valFn(history[i]);
      const px = plotX + (i / (n - 1)) * plotW;
      const py = plotY + plotH - (v / yMax) * plotH;
      pts.push([px, py]);
    }
    return pts;
  };

  const meanPts = points((h) => h.mean_fitness);
  const bestPts = points((h) => h.best_fitness);

  if (meanPts.length >= 2) {
    ctx.strokeStyle = CHART_MEAN;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(meanPts[0][0], meanPts[0][1]);
    for (let i = 1; i < meanPts.length; i++) {
      ctx.lineTo(meanPts[i][0], meanPts[i][1]);
    }
    ctx.stroke();
  }
  if (bestPts.length >= 2) {
    ctx.strokeStyle = CHART_BEST;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bestPts[0][0], bestPts[0][1]);
    for (let i = 1; i < bestPts.length; i++) {
      ctx.lineTo(bestPts[i][0], bestPts[i][1]);
    }
    ctx.stroke();
  }

  ctx.fillStyle = TEXT_COLOR;
  ctx.fillText(yMax.toFixed(1), 4, plotY - 4);
  ctx.fillText("0", 4, plotY + plotH - 12);
  const genLabel = `gen ${history[history.length - 1].generation}`;
  ctx.textAlign = "right";
  ctx.fillText(genLabel, plotX + plotW, height - padB + 2);
  ctx.textAlign = "left";

  const legendY = height - padB + 2;
  ctx.strokeStyle = CHART_BEST;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(plotX, legendY + 6);
  ctx.lineTo(plotX + 14, legendY + 6);
  ctx.stroke();
  ctx.fillText("best", plotX + 18, legendY);
  ctx.strokeStyle = CHART_MEAN;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX + 60, legendY + 6);
  ctx.lineTo(plotX + 74, legendY + 6);
  ctx.stroke();
  ctx.fillText("mean", plotX + 78, legendY);
}
