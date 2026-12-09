/**
 * Speed test
 * ==========
 * Measures how fast two connected devices can talk, using the data channel.
 *
 * Both devices run the same code. Whoever clicks "Run speed test" is the
 * sender; the other device counts what arrives and reports the result back.
 * The RECEIVER measures the speed, because that is the real, end-to-end number
 * (the sender can only see how fast it handed data to the browser).
 *
 * Messages (JSON strings), plus raw binary chunks for the test data:
 *   ping / pong           latency check
 *   speed-start {bytes}   "I am about to send this many bytes"
 *   speed-end             "that was the last chunk"
 *   speed-result {...}    the receiver's measurement
 */

const CHUNK_BYTES = 16 * 1024; // 16 KiB: the size every browser accepts (bigger can be faster but is not portable)
const HIGH_WATER_BYTES = 4 * 1024 * 1024; // stop sending when this much is queued...
const LOW_WATER_BYTES = 1 * 1024 * 1024; // ...and resume when the queue drains to this
const PING_TIMEOUT_MS = 5_000;
const RESULT_TIMEOUT_MS = 120_000;

const Message = Object.freeze({
  PING: "ping",
  PONG: "pong",
  SPEED_START: "speed-start",
  SPEED_END: "speed-end",
  SPEED_RESULT: "speed-result",
});

const BYTES_PER_MEGABYTE = 1024 * 1024;

export class TestSession extends EventTarget {
  #peer;
  #waiting = new Map(); // message type -> function to call when it arrives
  #incoming = null; // numbers for the transfer currently arriving, if any

  /**
   * @param {import("./peer.js").Peer} peer  An open connection.
   *
   * Dispatches "received" (detail = result) on the device that RECEIVED a test,
   * so both screens can show the same numbers.
   */
  constructor(peer) {
    super();
    this.#peer = peer;
    peer.channel.bufferedAmountLowThreshold = LOW_WATER_BYTES;
    peer.addEventListener("message", (event) => this.#handle(event.detail));
  }

  /**
   * Round-trip time to the other device, in milliseconds.
   * @returns {Promise<{medianMs: number, bestMs: number}>}
   */
  async measureLatency(rounds = 5) {
    const timings = [];
    for (let id = 0; id < rounds; id++) {
      const started = performance.now();
      const reply = this.#expect(Message.PONG, PING_TIMEOUT_MS);
      this.#send({ type: Message.PING, id });
      await reply;
      timings.push(performance.now() - started);
    }
    timings.sort((a, b) => a - b);
    return { medianMs: timings[Math.floor(timings.length / 2)], bestMs: timings[0] };
  }

  /**
   * Send `totalBytes` of random data and return the receiver's measurement.
   *
   * @param {number} totalBytes
   * @param {(fraction: number) => void} [onProgress]  called with 0..1
   * @returns {Promise<{bytes: number, seconds: number, megabytesPerSecond: number, complete: boolean}>}
   */
  async measureThroughput(totalBytes, onProgress = () => {}) {
    const channel = this.#peer.channel;
    const chunk = new Uint8Array(CHUNK_BYTES);
    crypto.getRandomValues(chunk); // same bytes every time is fine: WebRTC does not compress

    this.#send({ type: Message.SPEED_START, bytes: totalBytes });

    let sent = 0;
    while (sent < totalBytes) {
      await waitForRoomToSend(channel);
      const size = Math.min(CHUNK_BYTES, totalBytes - sent);
      this.#peer.send(size === CHUNK_BYTES ? chunk : chunk.subarray(0, size));
      sent += size;
      onProgress(sent / totalBytes);
    }

    // Register for the reply in the same tick as sending "end", so it cannot be missed.
    this.#send({ type: Message.SPEED_END });
    return this.#expect(Message.SPEED_RESULT, RESULT_TIMEOUT_MS);
  }

  // ------------------------------------------------------------ receiving

  #handle(data) {
    if (typeof data !== "string") return this.#countChunk(data.byteLength);

    const message = JSON.parse(data);
    switch (message.type) {
      case Message.PING:
        return this.#send({ type: Message.PONG, id: message.id });
      case Message.SPEED_START:
        return this.#beginReceiving(message.bytes);
      case Message.SPEED_END:
        return this.#finishReceiving();
      case Message.PONG:
      case Message.SPEED_RESULT:
        return this.#waiting.get(message.type)?.(message);
      default:
        throw new Error(`Unknown message type: ${message.type}`);
    }
  }

  #beginReceiving(expectedBytes) {
    this.#incoming = { expectedBytes, totalBytes: 0, bytesAfterFirst: 0, firstAt: null, lastAt: null };
  }

  #countChunk(byteLength) {
    const transfer = this.#incoming;
    if (!transfer) return; // stray data outside a test: ignore
    const now = performance.now();
    transfer.totalBytes += byteLength;
    if (transfer.firstAt === null) {
      transfer.firstAt = now; // the clock starts when the first chunk lands
    } else {
      transfer.bytesAfterFirst += byteLength;
    }
    transfer.lastAt = now;
  }

  #finishReceiving() {
    const transfer = this.#incoming;
    this.#incoming = null;
    if (!transfer || transfer.firstAt === null) return;

    const seconds = Math.max((transfer.lastAt - transfer.firstAt) / 1000, 0.001);
    const result = {
      type: Message.SPEED_RESULT,
      bytes: transfer.totalBytes,
      seconds,
      megabytesPerSecond: transfer.bytesAfterFirst / BYTES_PER_MEGABYTE / seconds,
      complete: transfer.totalBytes === transfer.expectedBytes,
    };
    this.#send(result);
    this.dispatchEvent(new CustomEvent("received", { detail: result }));
  }

  // ------------------------------------------------------------ helpers

  #send(message) {
    this.#peer.send(JSON.stringify(message));
  }

  /** A promise for the next message of this type, with a timeout. */
  #expect(type, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(type);
        reject(new Error(`The other device did not answer ("${type}").`));
      }, timeoutMs);
      this.#waiting.set(type, (message) => {
        clearTimeout(timer);
        this.#waiting.delete(type);
        resolve(message);
      });
    });
  }
}

/**
 * Flow control: if too much data is already queued, wait for it to drain.
 * Without this, a big send would fill the browser's memory.
 */
async function waitForRoomToSend(channel) {
  while (channel.bufferedAmount > HIGH_WATER_BYTES) {
    if (channel.readyState !== "open") {
      throw new Error("The connection closed during the test.");
    }
    await nextEvent(channel, ["bufferedamountlow", "close"]);
  }
}

/** Resolve the first time any of the named events fires on the target. */
function nextEvent(target, names) {
  return new Promise((resolve) => {
    const done = () => {
      for (const name of names) target.removeEventListener(name, done);
      resolve();
    };
    for (const name of names) target.addEventListener(name, done);
  });
}
