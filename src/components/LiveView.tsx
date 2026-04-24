/**
 * Live evolution phase. Mirrors _run_live_phase in app.py:
 *  - background GA posts every new best-of-run to a FIFO queue
 *  - we replay each queued best exactly once, in order, at episode
 *    boundaries (never mid-episode)
 *  - a placeholder is shown while the first generation is still evaluating
 *  - Quit always works, even while evolution is still running
 *
 * When the GA exits AND the queue drains AND the current episode completes,
 * we call onDone() with the final best genome and history.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { FitnessChart } from "./FitnessChart";
import { ProgressBar } from "./ProgressBar";
import { SimulationCanvas } from "./SimulationCanvas";
import { useAnimationFrame } from "../hooks/useAnimationFrame";
import { useEvolutionController } from "../hooks/useEvolutionController";
import { DEFAULT_DT } from "../sim/constants";
import { Simulation } from "../sim/simulation";
import type {
  BestEvent,
  Config,
  GenerationStats,
} from "../sim/types";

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

export interface LiveViewProps {
  config: Config;
  warmGenome: Float64Array | null;
  onDone: (result: {
    genome: Float64Array | null;
    history: GenerationStats[];
  }) => void;
  onQuit: () => void;
}

export function LiveView({
  config,
  warmGenome,
  onDone,
  onQuit,
}: LiveViewProps) {
  const { state, shiftQueue, cancel } = useEvolutionController(
    config,
    warmGenome,
    true,
  );

  const [currentItem, setCurrentItem] = useState<BestEvent | null>(null);
  const currentItemRef = useRef<BestEvent | null>(null);
  const simRef = useRef<Simulation | null>(null);
  const [, forceRender] = useState(0);

  const waitingStartRef = useRef(performance.now() / 1000);
  const doneFiredRef = useRef(false);

  // Per-frame physics step + queue draining + completion check.
  // The completion check MUST live here (not in a useEffect) so it runs at
  // the exact moment the current episode ends; useEffects only fire when
  // their declared deps change, and sim.t is a mutable ref not tracked by
  // React.
  useAnimationFrame((_dt) => {
    if (doneFiredRef.current) return;

    const episodeOver =
      simRef.current === null || simRef.current.t >= config.duration;

    if (episodeOver) {
      const next = shiftQueue();
      if (next) {
        currentItemRef.current = next;
        setCurrentItem(next);
        simRef.current = buildSim(next.genome, config);
      } else if (state.done) {
        // GA done + queue drained + episode finished: natural completion.
        doneFiredRef.current = true;
        onDone({
          genome: currentItemRef.current?.genome ?? null,
          history: state.history,
        });
        return;
      } else if (currentItemRef.current) {
        // No new best yet, but we have one to replay: loop it.
        simRef.current = buildSim(currentItemRef.current.genome, config);
      }
    }

    const sim = simRef.current;
    if (sim && sim.t < config.duration) {
      sim.step(DEFAULT_DT);
    }

    forceRender((n) => (n + 1) & 0xffff);
  });

  // Propagate ESC and window close as a Quit.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        handleQuit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleQuit() {
    cancel();
    onQuit();
  }

  const genDone = state.currentGeneration;
  const genTotal = config.n_generations;
  const evolving = !state.done;
  const fraction = Math.min(1, genDone / Math.max(1, genTotal));

  const progressLabel = state.done
    ? state.queue.length > 0
      ? `Evolution finished. Draining ${state.queue.length} queued best(s)...`
      : "Evolution finished."
    : `Gen ${genDone} / ${genTotal}   queue: ${state.queue.length}   best: ${state.bestFitnessEver.toFixed(2)}`;

  const sim = simRef.current;

  const infoLines = useMemo(() => {
    const lines: string[] = [];
    if (evolving) lines.push(`Evolving: Gen ${genDone} / ${genTotal}`);
    else lines.push(`Evolution finished (${genDone} / ${genTotal} gens)`);
    if (sim && currentItem) {
      lines.push(
        `Replaying: Gen ${currentItem.generation} best  fitness=${currentItem.fitness.toFixed(2).padStart(6)}`,
      );
      lines.push(
        `peak_clr=${sim.maxClearanceReached.toFixed(1).padStart(5)}  ` +
          `lift=${sim.liftScore.toFixed(1).padStart(5)}  ` +
          `integ=${sim.integratedLiftScore.toFixed(1).padStart(5)}  ` +
          `air=${sim.totalAirborneTime.toFixed(2).padStart(4)}s`,
      );
      lines.push(
        `Joints: ${sim.creature.activeJointsCount}   t = ${sim.t.toFixed(2).padStart(4)}s / ${config.duration.toFixed(1)}s`,
      );
    } else {
      const waited = performance.now() / 1000 - waitingStartRef.current;
      lines.push("Waiting for first generation to finish evaluation...");
      lines.push(`elapsed ${waited.toFixed(1).padStart(4)}s`);
    }
    return lines;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    evolving,
    genDone,
    genTotal,
    sim,
    sim?.t,
    currentItem,
    config.duration,
  ]);

  return (
    <div className="relative h-full w-full bg-bg text-text">
      <div className="absolute inset-0">
        <SimulationCanvas
          simulation={sim}
          className="h-full w-full"
        />
      </div>

      <div className="pointer-events-none absolute inset-x-4 top-3 flex flex-col gap-2">
        <ProgressBar fraction={fraction} label={progressLabel} />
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

      <div className="pointer-events-none absolute right-4 top-10">
        <div className="pointer-events-auto">
          <FitnessChart history={state.history} />
        </div>
      </div>

      <div className="absolute bottom-4 right-4">
        <button type="button" className="btn-danger" onClick={handleQuit}>
          Quit
        </button>
      </div>

      {state.error ? (
        <div className="absolute bottom-4 left-4 rounded bg-bg/80 p-2 text-sm text-borderError">
          Error: {state.error}
        </div>
      ) : null}
    </div>
  );
}
