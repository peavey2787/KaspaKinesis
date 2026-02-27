/**
 * audioPlayback.js - Play decoded PCM in order; jitter buffer to avoid DAG stutter
 * Single responsibility: buffer by queue position + chunk index, jitter delay, then play.
 */

import { Logger, LogModule } from "../../core/logger.js";
import { queuePositionKey } from "../queue/queuePosition.js";
import { decodeOpusToPcm } from "../audio/opusDecoder.js";

const log = Logger.create(LogModule.voice.playback);

/**
 * @param {Object} options
 * @param {number} [options.jitterBufferMs=400] - Delay before starting playback (300-500ms)
 */
export class AudioPlayback {
  constructor(options = {}) {
    this._jitterMs = options.jitterBufferMs ?? 400;
    this._context = null;
    /** @type {Map<string, { chunks: Map<number, Uint8Array>, totalChunks: number|null, jitterTimer: number|null, started: boolean }>} */
    this._streams = new Map();
    this._nextStartTime = 0;
  }

  /**
   * Get or create AudioContext for playback.
   */
  _getContext() {
    if (this._context) return this._context;
    this._context = new (window.AudioContext || window.webkitAudioContext)();
    return this._context;
  }

  /**
   * Push an audio chunk for a given queue position.
   * After jitter delay (or chunk 0 and 1 present), playback starts.
   * @param {{ blueScore: number, txIndexInBlock: number }} queuePosition
   * @param {number} chunkIndex
   * @param {number} totalChunks
   * @param {Uint8Array} opusBytes
   */
  pushChunk(queuePosition, chunkIndex, totalChunks, opusBytes) {
    const key = queuePositionKey(queuePosition);
    let stream = this._streams.get(key);
    if (!stream) {
      stream = {
        chunks: new Map(),
        totalChunks: null,
        jitterTimer: null,
        started: false,
      };
      this._streams.set(key, stream);
    }

    stream.chunks.set(chunkIndex, new Uint8Array(opusBytes));
    if (totalChunks != null) stream.totalChunks = totalChunks;

    const tryStart = () => {
      if (stream.started) return;
      const has0 = stream.chunks.has(0);
      const has1 = stream.chunks.has(1);
      const ready = has0 && (has1 || stream.totalChunks === 1);
      if (ready) {
        stream.started = true;
        if (stream.jitterTimer != null) clearTimeout(stream.jitterTimer);
        this._playStream(key, stream);
      }
    };

    if (!stream.jitterTimer && !stream.started) {
      stream.jitterTimer = setTimeout(() => {
        stream.jitterTimer = null;
        tryStart();
      }, this._jitterMs);
    }
    tryStart();
  }

  /**
   * Decode and schedule all chunks for one stream in order.
   */
  async _playStream(key, stream) {
    const ctx = this._getContext();
    if (ctx.state === "suspended") await ctx.resume();

    const indices = Array.from(stream.chunks.keys()).sort((a, b) => a - b);
    log.info("AudioPlayback: playing stream", { key, chunks: indices.length });
    let currentTime = Math.max(this._nextStartTime, ctx.currentTime);

    for (const idx of indices) {
      const opusBytes = stream.chunks.get(idx);
      if (!opusBytes?.length) continue;

      try {
        const { channelData, sampleRate } = await decodeOpusToPcm(opusBytes, ctx);
        if (!channelData?.length) continue;

        const numChannels = channelData.length;
        const length = channelData[0].length;
        const buffer = ctx.createBuffer(numChannels, length, sampleRate);
        for (let c = 0; c < numChannels; c++) buffer.copyToChannel(channelData[c], c);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(currentTime);
        currentTime += buffer.duration;
      } catch (e) {
        log.warn("audioPlayback decode/play chunk failed", e?.message ?? e);
      }
    }

    this._nextStartTime = currentTime;
    this._streams.delete(key);
  }

  setJitterBufferMs(ms) {
    this._jitterMs = Math.max(300, Math.min(500, ms));
  }

  close() {
    for (const stream of this._streams.values()) {
      if (stream.jitterTimer) clearTimeout(stream.jitterTimer);
    }
    this._streams.clear();
    if (this._context) this._context.close();
    this._context = null;
  }
}
