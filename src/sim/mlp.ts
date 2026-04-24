import {
  CTRL_SIZE,
  N_HIDDEN,
  N_INPUTS,
  N_OUTPUTS,
} from "./constants";

/**
 * Two-layer tanh MLP that reads the controller slice of a genome.
 * Layer 1: W1 (N_HIDDEN x N_INPUTS), b1 (N_HIDDEN)
 * Layer 2: W2 (N_OUTPUTS x N_HIDDEN), b2 (N_OUTPUTS)
 *
 * Weights are stored as flat Float64Arrays in row-major order to avoid
 * allocating inner buffers on every forward pass.
 */
export class NeuralController {
  private readonly W1: Float64Array;
  private readonly b1: Float64Array;
  private readonly W2: Float64Array;
  private readonly b2: Float64Array;
  private readonly hidden: Float64Array;
  private readonly outputs: Float64Array;

  constructor(ctrlGenome: Float64Array) {
    if (ctrlGenome.length !== CTRL_SIZE) {
      throw new Error(
        `controller genome size ${ctrlGenome.length} != ${CTRL_SIZE}`,
      );
    }
    let idx = 0;
    const w1Size = N_HIDDEN * N_INPUTS;
    this.W1 = ctrlGenome.subarray(idx, idx + w1Size);
    idx += w1Size;
    this.b1 = ctrlGenome.subarray(idx, idx + N_HIDDEN);
    idx += N_HIDDEN;
    const w2Size = N_OUTPUTS * N_HIDDEN;
    this.W2 = ctrlGenome.subarray(idx, idx + w2Size);
    idx += w2Size;
    this.b2 = ctrlGenome.subarray(idx, idx + N_OUTPUTS);

    this.hidden = new Float64Array(N_HIDDEN);
    this.outputs = new Float64Array(N_OUTPUTS);
  }

  forward(inputs: Float64Array): Float64Array {
    const { W1, b1, W2, b2, hidden, outputs } = this;

    for (let h = 0; h < N_HIDDEN; h++) {
      let sum = b1[h];
      const rowOff = h * N_INPUTS;
      for (let i = 0; i < N_INPUTS; i++) {
        sum += W1[rowOff + i] * inputs[i];
      }
      hidden[h] = Math.tanh(sum);
    }

    for (let o = 0; o < N_OUTPUTS; o++) {
      let sum = b2[o];
      const rowOff = o * N_HIDDEN;
      for (let h = 0; h < N_HIDDEN; h++) {
        sum += W2[rowOff + h] * hidden[h];
      }
      outputs[o] = Math.tanh(sum);
    }

    return outputs;
  }
}
