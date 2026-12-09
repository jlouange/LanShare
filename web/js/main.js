/**
 * LANShare connection test: page logic
 * ====================================
 * This file only connects the page to the modules that do the real work:
 *
 *   pairing-code.js  code <-> connection details
 *   peer.js          one WebRTC connection
 *   speed-test.js    latency and throughput
 *   diagnostics.js   numbers -> advice
 *   ui.js            small page helpers
 *
 * The flow is a short, flat list of functions, one per user action.
 */

import { Peer, PeerEvent } from "./peer.js";
import { TestSession } from "./speed-test.js";
import { PairingCodeError } from "./pairing-code.js";
import { judgeConnection, explainFailure, formatReport } from "./diagnostics.js";
import { $, show, hide, setText, setList, copyText } from "./ui.js";

const BYTES_PER_MEGABYTE = 1024 * 1024;

// Everything we remember between clicks lives in this one object.
const state = {
  peer: null,
  session: null,
  route: null,
  latencyMs: null,
  megabytesPerSecond: null,
};

// ---------------------------------------------------------------- start

function checkBrowserSupport() {
  const missing = [];
  if (typeof RTCPeerConnection === "undefined") missing.push("WebRTC");
  if (typeof CompressionStream === "undefined") missing.push("data compression");
  if (missing.length === 0) return true;

  setText($("#unsupported"), `Your browser does not support ${missing.join(" and ")}. Please update it, or try Chrome, Edge, Firefox or Safari.`);
  show($("#unsupported"));
  $("#role-host").disabled = true;
  $("#role-join").disabled = true;
  return false;
}

// ---------------------------------------------------------------- choosing a role

function createPeer() {
  const peer = new Peer({ useStun: $("#use-stun").checked });
  peer.addEventListener(PeerEvent.OPEN, () => run(onConnected));
  peer.addEventListener(PeerEvent.FAILED, onFailed);
  peer.addEventListener(PeerEvent.CLOSE, () => setStatus("The connection closed."));
  return peer;
}

async function startAsHost() {
  state.peer = createPeer();
  hide($("#step-role"));
  show($("#step-host"));
  setStatus("Creating your code…");

  const code = await state.peer.createOfferCode();
  $("#host-offer").value = code;
  $("#host-copy").disabled = false;
  setStatus("Send the code to Device B, then paste its reply below.");
}

function startAsJoiner() {
  state.peer = createPeer();
  hide($("#step-role"));
  show($("#step-join"));
  setStatus("Paste the code from Device A.");
}

// ---------------------------------------------------------------- exchanging codes

async function createReply() {
  setStatus("Creating the reply code…");
  const code = await state.peer.acceptOfferCode($("#join-offer").value);
  $("#join-answer").value = code;
  show($("#join-answer-step"));
  setStatus("Send the reply code back to Device A. This page connects by itself afterwards.");
}

async function connectToJoiner() {
  await state.peer.acceptAnswerCode($("#host-answer").value);
  setStatus("Connecting…");
}

// ---------------------------------------------------------------- once connected

async function onConnected() {
  hide($("#step-host"));
  hide($("#step-join"));
  hide($("#error"));
  show($("#step-result"));
  setStatus("Connected. Measuring…");

  state.session = new TestSession(state.peer);
  state.session.addEventListener("received", (event) => showSpeed(event.detail.megabytesPerSecond));

  // Latency first: the speed test would distort it.
  const latency = await state.session.measureLatency();
  state.latencyMs = latency.medianMs;
  setText($("#latency"), `${latency.medianMs.toFixed(1)} ms (best ${latency.bestMs.toFixed(1)} ms)`);

  state.route = await state.peer.describeRoute();
  setText($("#route"), describeRoute(state.route));
  refreshVerdict();
  setStatus("Ready. Run the speed test to see how fast it is.");
}

async function runSpeedTest() {
  const button = $("#run-speed");
  const progress = $("#speed-progress");
  const megabytes = Number($("#test-size").value);

  button.disabled = true;
  show(progress);
  progress.value = 0;
  setStatus(`Sending ${megabytes} MB…`);

  try {
    const result = await state.session.measureThroughput(megabytes * BYTES_PER_MEGABYTE, (fraction) => {
      progress.value = fraction;
    });
    showSpeed(result.megabytesPerSecond);
    setStatus("Done.");
  } finally {
    hide(progress);
    button.disabled = false;
  }
}

function showSpeed(megabytesPerSecond) {
  state.megabytesPerSecond = megabytesPerSecond;
  const megabitsPerSecond = megabytesPerSecond * 8;
  setText($("#speed-result"), `${megabytesPerSecond.toFixed(1)} MB/s (${megabitsPerSecond.toFixed(0)} Mbit/s)`);
  refreshVerdict();
}

function refreshVerdict() {
  const verdict = judgeConnection({ route: state.route, megabytesPerSecond: state.megabytesPerSecond });
  $("#verdict").className = `notice ${verdict.tone}`;
  setText($("#verdict-headline"), verdict.headline);
  setList($("#verdict-advice"), verdict.advice);
}

function describeRoute(route) {
  if (!route) return "unknown";
  return `${route.localType} ↔ ${route.remoteType} over ${route.protocol.toUpperCase()}`;
}

/** Copy a code from a text field and tell the user whether it worked. */
async function copyCode(field) {
  const copied = await copyText(field.value, field);
  setStatus(copied ? "Code copied. Send it to the other device." : "Select the code and copy it by hand.");
}

async function copyReport() {
  const report = formatReport({
    route: state.route,
    latencyMs: state.latencyMs,
    megabytesPerSecond: state.megabytesPerSecond,
    userAgent: navigator.userAgent,
  });
  const copied = await copyText(report);
  setStatus(copied ? "Report copied." : "Could not copy automatically. Select the page text instead.");
}

// ---------------------------------------------------------------- problems

function onFailed() {
  const failure = explainFailure();
  setText($("#error-headline"), failure.headline);
  setList($("#error-tips"), failure.tips);
  show($("#error"));
  setStatus("");
}

/** Show a friendly message for something that went wrong while handling a click. */
function reportError(error) {
  const message = error instanceof PairingCodeError ? error.message : `Something went wrong: ${error.message}`;
  setText($("#error-headline"), message);
  setList($("#error-tips"), []);
  show($("#error"));
  console.error(error); // keep the full details for developers
}

/** Run a click handler; any error is shown to the user instead of being lost. */
async function run(handler) {
  hide($("#error"));
  try {
    await handler();
  } catch (error) {
    reportError(error);
  }
}

function setStatus(text) {
  setText($("#status"), text);
  $("#status").hidden = text === "";
}

// ---------------------------------------------------------------- wiring

function wireUpButtons() {
  $("#role-host").addEventListener("click", () => run(startAsHost));
  $("#role-join").addEventListener("click", () => run(startAsJoiner));
  $("#host-copy").addEventListener("click", () => run(() => copyCode($("#host-offer"))));
  $("#host-connect").addEventListener("click", () => run(connectToJoiner));
  $("#join-reply").addEventListener("click", () => run(createReply));
  $("#join-copy").addEventListener("click", () => run(() => copyCode($("#join-answer"))));
  $("#run-speed").addEventListener("click", () => run(runSpeedTest));
  $("#copy-report").addEventListener("click", () => run(copyReport));
  $("#start-over").addEventListener("click", () => location.reload());
}

if (checkBrowserSupport()) wireUpButtons();
