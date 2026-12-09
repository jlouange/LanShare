/**
 * Peer
 * ====
 * A small wrapper around one WebRTC connection between two devices.
 *
 * Why it exists: raw WebRTC needs a dozen steps and has many edge cases.
 * The rest of the app only needs: "make a code", "accept a code", "send",
 * "tell me when something happens". This class provides exactly that.
 *
 * Connection steps (no server involved; the users carry the codes):
 *
 *     Device A                                Device B
 *     --------                                --------
 *     createOfferCode()  ---- code 1 ---->    acceptOfferCode(code1)
 *     acceptAnswerCode(code2)  <-- code 2 --  (returns code 2)
 *                  \_____ data channel opens _____/
 *
 * Everything sent over the channel is encrypted by WebRTC (DTLS), end to end.
 *
 * Events (listen with addEventListener):
 *   "open"    the data channel is ready
 *   "close"   the data channel closed
 *   "message" detail = the string or ArrayBuffer that arrived
 *   "failed"  detail = a short reason; the connection will not work
 */

import { encodePairingCode, decodePairingCode } from "./pairing-code.js";
import { pickSelectedRoute } from "./diagnostics.js";

const DATA_CHANNEL_LABEL = "lanshare";

// Without a STUN server only local-network addresses are used. That is what
// we want when testing "same Wi-Fi". Turning STUN on lets us also test
// devices on different networks.
const PUBLIC_STUN_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

const ICE_GATHER_TIMEOUT_MS = 4_000; // give up waiting for more addresses after this
const CONNECT_TIMEOUT_MS = 20_000; // give up connecting after this

export const PeerEvent = Object.freeze({
  OPEN: "open",
  CLOSE: "close",
  MESSAGE: "message",
  FAILED: "failed",
});

export class Peer extends EventTarget {
  #connection;
  #channel = null;
  #connectTimer = null;

  /** @param {{useStun?: boolean}} options */
  constructor({ useStun = false } = {}) {
    super();
    this.#connection = new RTCPeerConnection({
      iceServers: useStun ? PUBLIC_STUN_SERVERS : [],
    });
    this.#connection.addEventListener("connectionstatechange", () => this.#onConnectionStateChange());
    // Device B receives the channel that Device A created.
    this.#connection.addEventListener("datachannel", (event) => this.#adoptChannel(event.channel));
  }

  /** Device A, step 1: returns the first code to give to Device B. */
  async createOfferCode() {
    this.#adoptChannel(this.#connection.createDataChannel(DATA_CHANNEL_LABEL));
    await this.#connection.setLocalDescription(await this.#connection.createOffer());
    return this.#waitForCompleteCode();
  }

  /** Device B: takes Device A's code, returns the reply code. */
  async acceptOfferCode(offerCode) {
    await this.#connection.setRemoteDescription(await decodePairingCode(offerCode, "offer"));
    await this.#connection.setLocalDescription(await this.#connection.createAnswer());
    const answerCode = await this.#waitForCompleteCode();
    this.#startConnectTimer();
    return answerCode;
  }

  /** Device A, step 2: takes Device B's reply code and starts connecting. */
  async acceptAnswerCode(answerCode) {
    await this.#connection.setRemoteDescription(await decodePairingCode(answerCode, "answer"));
    this.#startConnectTimer();
  }

  /** Send a string or binary data to the other device. */
  send(data) {
    if (this.#channel?.readyState !== "open") {
      throw new Error("Not connected to the other device.");
    }
    this.#channel.send(data);
  }

  /** The underlying data channel (needed for flow control when sending big data). */
  get channel() {
    return this.#channel;
  }

  /**
   * Which network route is being used? See diagnostics.pickSelectedRoute().
   * @returns {Promise<{localType: string, remoteType: string, protocol: string} | null>}
   */
  async describeRoute() {
    const stats = await this.#connection.getStats();
    return pickSelectedRoute([...stats.values()]);
  }

  close() {
    clearTimeout(this.#connectTimer);
    this.#channel?.close();
    this.#connection.close();
  }

  // ------------------------------------------------------------ internals

  /** Wait until the browser has found its network addresses, then make the code. */
  async #waitForCompleteCode() {
    await waitForIceGathering(this.#connection, ICE_GATHER_TIMEOUT_MS);
    return encodePairingCode(this.#connection.localDescription);
  }

  #adoptChannel(channel) {
    this.#channel = channel;
    channel.binaryType = "arraybuffer";
    channel.addEventListener("open", () => {
      clearTimeout(this.#connectTimer);
      this.#emit(PeerEvent.OPEN);
    });
    channel.addEventListener("close", () => this.#emit(PeerEvent.CLOSE));
    channel.addEventListener("message", (event) => this.#emit(PeerEvent.MESSAGE, event.data));
  }

  #startConnectTimer() {
    clearTimeout(this.#connectTimer);
    this.#connectTimer = setTimeout(
      () => this.#fail("Timed out while connecting."),
      CONNECT_TIMEOUT_MS,
    );
  }

  #onConnectionStateChange() {
    if (this.#connection.connectionState === "failed") {
      this.#fail("The connection attempt failed.");
    }
  }

  #fail(reason) {
    if (this.#channel?.readyState === "open") return; // already connected: ignore late timers
    clearTimeout(this.#connectTimer);
    this.#emit(PeerEvent.FAILED, reason);
  }

  #emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

/** Resolve when the browser has finished collecting addresses, or after a timeout. */
function waitForIceGathering(connection, timeoutMs) {
  if (connection.iceGatheringState === "complete") return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      connection.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (connection.iceGatheringState === "complete") finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    connection.addEventListener("icegatheringstatechange", onChange);
  });
}
