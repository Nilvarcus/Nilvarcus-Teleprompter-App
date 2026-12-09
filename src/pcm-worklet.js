/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — PCM CAPTURE WORKLET
   Runs on the audio thread, converts incoming
   frames to 16 kHz mono Int16 and posts ~100 ms
   chunks to the renderer, which forwards them to
   the local Vosk recognizer.
   ═══════════════════════════════════════════════ */

'use strict';

class PcmDownsampler extends AudioWorkletProcessor {
  constructor(options) {
    super();

    const opts = (options && options.processorOptions) || {};
    this.targetRate  = opts.targetRate || 16000;
    this.ratio       = sampleRate / this.targetRate; // input samples per output sample
    this.chunkFrames = Math.max(160, Math.round(this.targetRate * 0.1)); // ~100 ms

    this.buffer   = new Int16Array(this.chunkFrames);
    this.bufferAt = 0;

    this.phase = 0;   // fractional read position inside the current block
    this.prev  = 0;   // last input sample of the previous block

    this.port.onmessage = (event) => {
      if (event.data === 'flush') this.flush();
    };
  }

  push(sample) {
    const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    this.buffer[this.bufferAt++] = clamped < 0
      ? Math.round(clamped * 0x8000)
      : Math.round(clamped * 0x7fff);

    if (this.bufferAt >= this.chunkFrames) this.flush();
  }

  flush() {
    if (this.bufferAt === 0) return;
    const chunk = this.buffer.slice(0, this.bufferAt);
    this.bufferAt = 0;
    this.port.postMessage(chunk, [chunk.buffer]);
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const channel = input[0];
    const len = channel.length;
    if (!len) return true;

    // Reading position may be negative when the leftover phase of the
    // previous block points back into it — reuse `prev` for those taps.
    let phase = this.phase;

    if (this.ratio <= 1.0001) {
      // Same-rate (or faster) host: straight pass-through.
      for (let i = 0; i < len; i++) this.push(channel[i]);
      this.phase = 0;
    } else {
      while (phase < len) {
        const i0 = Math.floor(phase);
        const frac = phase - i0;
        const s0 = i0 < 0 ? this.prev : channel[i0];
        const s1 = i0 + 1 >= len ? channel[len - 1] : channel[i0 + 1];
        this.push(s0 + (s1 - s0) * frac);
        phase += this.ratio;
      }
      this.phase = phase - len;
    }

    this.prev = channel[len - 1];
    return true;
  }
}

registerProcessor('pcm-downsampler', PcmDownsampler);