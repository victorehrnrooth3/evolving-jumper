import { useEffect, useRef, useState } from "react";

import type { EvolutionHandle } from "../sim/evolutionController";
import { startEvolution } from "../sim/evolutionController";
import type {
  BestEvent,
  Config,
  GenerationStats,
} from "../sim/types";

export interface EvolutionRuntimeState {
  currentGeneration: number;
  bestFitnessEver: number;
  history: GenerationStats[];
  done: boolean;
  /** FIFO queue of best-of-run events not yet consumed by replay. */
  queue: BestEvent[];
  /** Overall finished reason; null while running. */
  reason: "cancelled" | "finished" | "error" | null;
  error: string | null;
}

export interface UseEvolutionControllerResult {
  state: EvolutionRuntimeState;
  /** Pop the oldest queued best-event, or null if the queue is empty. */
  shiftQueue(): BestEvent | null;
  /** Ask the underlying loop to stop at the next generation boundary. */
  cancel(): void;
}

/**
 * React wrapper around evolutionController. Exposes a snapshot of runtime
 * state and a `shiftQueue` helper so the replay layer can pull the next
 * best-of-run event exactly once per episode, matching app.py's FIFO flow.
 */
export function useEvolutionController(
  config: Config,
  warmGenome: Float64Array | null,
  active: boolean,
): UseEvolutionControllerResult {
  const handleRef = useRef<EvolutionHandle | null>(null);
  const queueRef = useRef<BestEvent[]>([]);

  const [state, setState] = useState<EvolutionRuntimeState>(() => ({
    currentGeneration: 0,
    bestFitnessEver: 0,
    history: [],
    done: false,
    queue: [],
    reason: null,
    error: null,
  }));

  useEffect(() => {
    if (!active) return;
    queueRef.current = [];
    setState({
      currentGeneration: 0,
      bestFitnessEver: 0,
      history: [],
      done: false,
      queue: [],
      reason: null,
      error: null,
    });

    const handle = startEvolution(config, warmGenome, {
      onProgress: (stats) => {
        setState((prev) => ({
          ...prev,
          currentGeneration: stats.generation + 1,
          bestFitnessEver: Math.max(prev.bestFitnessEver, stats.best_fitness),
          history: [...prev.history, stats],
        }));
      },
      onNewBest: (event) => {
        queueRef.current = [...queueRef.current, event];
        setState((prev) => ({ ...prev, queue: queueRef.current }));
      },
      onDone: (reason, err) => {
        setState((prev) => ({
          ...prev,
          done: true,
          reason,
          error: err?.message ?? null,
        }));
      },
    });

    handleRef.current = handle;

    return () => {
      handle.cancel();
      void handle.finished;
      handleRef.current = null;
    };
    // Start/stop exactly when `active` toggles. Config is a snapshot captured
    // at start; the user must return to Settings to change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  function shiftQueue(): BestEvent | null {
    if (queueRef.current.length === 0) return null;
    const next = queueRef.current[0];
    queueRef.current = queueRef.current.slice(1);
    setState((prev) => ({ ...prev, queue: queueRef.current }));
    return next;
  }

  function cancel() {
    handleRef.current?.cancel();
  }

  return { state, shiftQueue, cancel };
}
