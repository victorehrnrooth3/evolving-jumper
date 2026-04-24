/**
 * Web Worker that evaluates genome fitness headlessly. One worker instance
 * handles one genome at a time; the pool on the main thread schedules work.
 *
 * Protocol:
 *   Main -> Worker: { id, genome, duration, weights }
 *   Worker -> Main: { id, fitness }      // success
 *   Worker -> Main: { id, error }        // failure (never expected, but safe)
 *
 * The genome buffer is transferred (zero-copy) when possible. The worker
 * returns only a number so the main thread does not need to free anything.
 */

import { fitnessFromGenome } from "../sim/simulation";
import type { FitnessWeights } from "../sim/types";

export interface FitnessRequest {
  id: number;
  genomeBuffer: ArrayBuffer;
  duration: number;
  weights: FitnessWeights;
}

export interface FitnessResponse {
  id: number;
  fitness?: number;
  error?: string;
}

self.onmessage = (event: MessageEvent<FitnessRequest>) => {
  const { id, genomeBuffer, duration, weights } = event.data;
  try {
    const genome = new Float64Array(genomeBuffer);
    const fitness = fitnessFromGenome(genome, duration, weights);
    const response: FitnessResponse = { id, fitness };
    (self as unknown as Worker).postMessage(response);
  } catch (err) {
    const response: FitnessResponse = {
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(response);
  }
};
