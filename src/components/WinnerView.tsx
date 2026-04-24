/**
 * Winner phase. Loops the winning genome until the user chooses
 * Re-run / Settings / Quit. Mirrors _run_winner_phase in app.py.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { FitnessChart } from "./FitnessChart";
import { ProgressBar } from "./ProgressBar";
import { SimulationCanvas } from "./SimulationCanvas";
import { useAnimationFrame } from "../hooks/useAnimationFrame";
import { DEFAULT_DT } from "../sim/constants";
import { Simulation } from "../sim/simulation";
import type { Config, GenerationStats } from "../sim/types";

function buildSim(genome: Float64Array, config: Config): Simulation {
  return new Simulation(genome, {
    parsimony_coeff: config.parsimony_coeff,
    airborne_threshold: config.airborne_threshold,
    lift_weight: config.lift_weight,
    bootstrap_weight: config.bootstrap_weight,
    integrated_bonus: config.integrated_bonus,
    max_clearance_weight: config.max_clearance_weight,
  });
}

export interface WinnerViewProps {
  config: Config;
  genome: Float64Array;
  history: GenerationStats[];
  onRerun: () => void;
  onQuit: () => void;
  onSettings: () => void;
}

export function WinnerView({
  config,
  genome,
  history,
  onRerun,
  onQuit,
  onSettings,
}: WinnerViewProps) {
  const simRef = useRef<Simulation>(buildSim(genome, config));
  const [, forceRender] = useState(0);

  useAnimationFrame((_dt) => {
    const sim = simRef.current;
    if (sim.t >= config.duration) {
      simRef.current = buildSim(genome, config);
    }
    simRef.current.step(DEFAULT_DT);
    forceRender((n) => (n + 1) & 0xffff);
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onQuit();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onQuit]);

  const { bestGen, bestFit } = useMemo(() => {
    let bg = 0;
    let bf = 0;
    for (const h of history) {
      if (h.best_fitness > bf) {
        bf = h.best_fitness;
        bg = h.generation;
      }
    }
    return { bestGen: bg, bestFit: bf };
  }, [history]);

  const sim = simRef.current;
  const banner = `WINNER!  Gen ${bestGen}  fitness=${bestFit.toFixed(2)}`;

  const infoLines = [
    `FINAL BEST  Gen ${bestGen}  fit=${bestFit.toFixed(2).padStart(6)}`,
    `peak_clr=${sim.maxClearanceReached.toFixed(1).padStart(5)}  ` +
      `lift=${sim.liftScore.toFixed(1).padStart(5)}  ` +
      `integ=${sim.integratedLiftScore.toFixed(1).padStart(5)}  ` +
      `air=${sim.totalAirborneTime.toFixed(2).padStart(4)}s`,
    `Joints: ${sim.creature.activeJointsCount}   t = ${sim.t.toFixed(2).padStart(4)}s / ${config.duration.toFixed(1)}s`,
  ];

  return (
    <div className="relative h-full w-full bg-bg text-text">
      <div className="absolute inset-0">
        <SimulationCanvas simulation={sim} className="h-full w-full" />
      </div>

      <div className="pointer-events-none absolute inset-x-4 top-3 flex flex-col gap-2">
        <ProgressBar fraction={1} label="Evolution complete" />
        <div className="flex flex-col gap-1 text-sm">
          {infoLines.map((line, i) => (
            <span
              key={i}
              className="inline-block w-fit rounded bg-bg/70 px-2 py-0.5 font-mono"
            >
              {line}
            </span>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center">
        <div className="rounded-lg border border-border bg-bg/80 px-6 py-3 text-center">
          <h2 className="text-2xl font-bold text-accent">{banner}</h2>
        </div>
      </div>

      <div className="pointer-events-none absolute right-4 top-10">
        <div className="pointer-events-auto">
          <FitnessChart history={history} />
        </div>
      </div>

      <div className="absolute right-4 top-4">
        <button type="button" className="btn-default" onClick={onSettings}>
          settings
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-6 flex justify-center gap-4">
        <button
          type="button"
          className="btn-primary min-w-[140px]"
          onClick={onRerun}
        >
          Re-run
        </button>
        <button
          type="button"
          className="btn-danger min-w-[140px]"
          onClick={onQuit}
        >
          Quit
        </button>
      </div>
    </div>
  );
}
