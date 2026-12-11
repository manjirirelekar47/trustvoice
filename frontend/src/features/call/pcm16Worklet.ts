/**
 * Inline AudioWorkletProcessor code that downsamples/resamples live microphone audio
 * to 16 kHz mono PCM16 and emits exact 3,200-byte (100 ms, 1,600 samples) ArrayBuffers.
 */
export const PCM16_WORKLET_CODE = `
class Pcm16ResampleProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._frameSamples = 1600; // 100 ms @ 16 kHz = 3,200 bytes
    this._out = new Int16Array(this._frameSamples);
    this._outIdx = 0;
    this._phase = 0;
    this._prevSample = 0;
    this._stopped = false;
    this.port.onmessage = (event) => {
      if (event.data === 'stop') {
        this._stopped = true;
      }
    };
  }

  process(inputs) {
    if (this._stopped) {
      return false;
    }
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0] || input[0].length === 0) {
      return true;
    }

    const chCount = input.length;
    const len = input[0].length;
    let mono;
    if (chCount === 1) {
      mono = input[0];
    } else {
      mono = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        let sum = 0;
        for (let c = 0; c < chCount; c++) {
          sum += input[c][i] || 0;
        }
        mono[i] = sum / chCount;
      }
    }

    const ratio = sampleRate / this._targetRate;
    let phase = this._phase;

    while (phase < len - 1) {
      let sampleVal;
      if (ratio === 1) {
        sampleVal = mono[phase | 0];
      } else {
        const idx0 = Math.floor(phase);
        const frac = phase - idx0;
        const s0 = idx0 < 0 ? this._prevSample : mono[idx0];
        const s1 = mono[idx0 + 1];
        sampleVal = s0 + frac * (s1 - s0);
      }

      const clamped = sampleVal < -1 ? -1 : sampleVal > 1 ? 1 : sampleVal;
      this._out[this._outIdx++] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this._outIdx >= this._frameSamples) {
        let sumSq = 0;
        for (let j = 0; j < this._frameSamples; j++) {
          const norm = this._out[j] / 32768;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / this._frameSamples);
        const buffer = this._out.buffer;
        this.port.postMessage({ buffer, rms }, [buffer]);
        this._out = new Int16Array(this._frameSamples);
        this._outIdx = 0;
      }

      phase += ratio;
    }

    this._phase = phase - len;
    this._prevSample = mono[len - 1];
    return true;
  }
}

registerProcessor('pcm16-resample-processor', Pcm16ResampleProcessor);
`;
