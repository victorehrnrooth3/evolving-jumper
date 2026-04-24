/**
 * Main-thread fitness evaluator pool. Spawns up to `size` Web Workers and
 * distributes genomes round-robin, collecting fitness values. When
 * `useWorkers === false`, falls back to inline evaluation on the main
 * thread using the same simulation code path.
 */

import { fitnessFromGenome } from "../sim/simulation";
import type { FitnessWeights } from "../sim/types";
import type { FitnessRequest, FitnessResponse } from "./fitness.worker";

export interface FitnessPool {
  evaluate(
    genomes: Float64Array[],
    duration: number,
    weights: FitnessWeights,
  ): Promise<number[]>;
  dispose(): void;
}

/** Fallback pool that runs everything on the main thread. Used when the user
 *  disables workers or the environment cannot spawn them. */
function createInlinePool(): FitnessPool {
  return {
    async evaluate(genomes, duration, weights) {
      // Yield to the event loop between batches so the UI does not stall
      // completely on huge populations.
      const out = new Array<number>(genomes.length);
      for (let i = 0; i < genomes.length; i++) {
        out[i] = fitnessFromGenome(genomes[i], duration, weights);
        if ((i & 7) === 7) {
          await new Promise<void>((resolve) => {
            queueMicrotask(() => resolve());
          });
        }
      }
      return out;
    },
    dispose() {
      /* no-op */
    },
  };
}

interface PendingTask {
  genomeIdx: number;
  resolve: (fitness: number) => void;
  reject: (err: Error) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  currentTask: PendingTask | null;
}

function createWorker(): Worker {
  return new Worker(new URL("./fitness.worker.ts", import.meta.url), {
    type: "module",
  });
}

/** Worker-backed pool. Each evaluate() call waits for all its genomes to
 *  come back before resolving. Callers may fire multiple evaluate() calls
 *  in parallel; the pool multiplexes them via an internal FIFO queue. */
function createWorkerPool(size: number): FitnessPool {
  const slots: WorkerSlot[] = [];
  const queue: Array<{
    req: Omit<FitnessRequest, "id">;
    resolve: (fitness: number) => void;
    reject: (err: Error) => void;
  }> = [];
  let nextId = 1;

  function scheduleOnto(slot: WorkerSlot) {
    if (slot.busy) return;
    const next = queue.shift();
    if (!next) return;
    const id = nextId++;
    slot.busy = true;
    slot.currentTask = {
      genomeIdx: id,
      resolve: next.resolve,
      reject: next.reject,
    };
    const msg: FitnessRequest = { ...next.req, id };
    try {
      slot.worker.postMessage(msg, [next.req.genomeBuffer]);
    } catch (err) {
      slot.busy = false;
      slot.currentTask = null;
      next.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  function pump() {
    for (const slot of slots) {
      if (!slot.busy) scheduleOnto(slot);
    }
  }

  for (let i = 0; i < size; i++) {
    const worker = createWorker();
    const slot: WorkerSlot = { worker, busy: false, currentTask: null };
    slots.push(slot);
    worker.onmessage = (event: MessageEvent<FitnessResponse>) => {
      const task = slot.currentTask;
      slot.busy = false;
      slot.currentTask = null;
      if (!task) return;
      if (event.data.error !== undefined) {
        task.reject(new Error(event.data.error));
      } else if (event.data.fitness !== undefined) {
        task.resolve(event.data.fitness);
      } else {
        task.reject(new Error("Malformed worker response"));
      }
      scheduleOnto(slot);
    };
    worker.onerror = (err) => {
      const task = slot.currentTask;
      slot.busy = false;
      slot.currentTask = null;
      if (task) task.reject(new Error(err.message || "Worker error"));
    };
  }

  return {
    async evaluate(genomes, duration, weights) {
      const promises = genomes.map((genome) => {
        // Clone into a fresh transferable buffer so the caller still owns
        // its Float64Arrays after we transfer.
        const copy = new Float64Array(genome.length);
        copy.set(genome);
        const buf = copy.buffer;
        return new Promise<number>((resolve, reject) => {
          queue.push({
            req: {
              genomeBuffer: buf,
              duration,
              weights,
            },
            resolve,
            reject,
          });
          pump();
        });
      });
      return Promise.all(promises);
    },
    dispose() {
      for (const slot of slots) {
        try {
          slot.worker.terminate();
        } catch {
          /* ignore */
        }
      }
      slots.length = 0;
    },
  };
}

export function createFitnessPool(
  useWorkers: boolean,
  size?: number,
): FitnessPool {
  if (!useWorkers) return createInlinePool();
  if (typeof Worker === "undefined") return createInlinePool();
  const hw =
    typeof navigator !== "undefined" && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  const resolvedSize = Math.max(1, Math.min(size ?? hw, 16));
  try {
    return createWorkerPool(resolvedSize);
  } catch (e) {
    console.warn("Failed to start worker pool, falling back to inline:", e);
    return createInlinePool();
  }
}
