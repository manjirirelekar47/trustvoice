/**
 * AudioWorkletProcessor capturing 16 kHz mono PCM16 in 100 ms (3,200-byte) frames.
 * Resamples from the browser AudioContext sampleRate if it differs from 16,000 Hz.
 */
class Pcm16Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._frameSamples = 1600; // 100 ms at 16 kHz => 3,200 bytes PCM16
    this._buffer = new Int16Array(this._frameSamples);
    this._writeIdx = 0;
    this._phase = 0;
    this._lastSample = 0;
  }

  _pushSample(floatSample) {
    const clamped = Math.max(-1, Math.min(1, floatSample));
    this._buffer[this._writeIdx++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    if (this._writeIdx >= this._frameSamples) {
      const frame = this._buffer;
      this.port.postMessage(frame.buffer, [frame.buffer]);
      this._buffer = new Int16Array(this._frameSamples);
      this._writeIdx = 0;
    }
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) {
      return true;
    }

    if (sampleRate === this._targetRate) {
      for (let i = 0; i < input.length; i += 1) {
        this._pushSample(input[i]);
      }
      return true;
    }

    // Linear resampling from AudioContext sampleRate to 16 kHz
    const step = sampleRate / this._targetRate;
    while (this._phase < input.length) {
      const idx = Math.floor(this._phase);
      const frac = this._phase - idx;
      const s0 = idx === 0 ? this._lastSample : input[idx - 1];
      const s1 = input[idx];
      this._pushSample(s0 + (s1 - s0) * frac);
      this._phase += step;
    }
    this._phase -= input.length;
    this._lastSample = input[input.length - 1];
    return true;
  }
}

registerProcessor('pcm-processor', Pcm16Processor);
