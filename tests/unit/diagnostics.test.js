// Unit tests for the advice rules.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pickSelectedRoute,
  classifyRoute,
  classifySpeed,
  judgeConnection,
  formatReport,
  formatDuration,
  RouteKind,
  SPEED_FAST_MBPS,
  SPEED_OK_MBPS,
} from "../../web/js/diagnostics.js";

const local = { id: "L", type: "local-candidate", candidateType: "host", protocol: "udp" };
const remote = { id: "R", type: "remote-candidate", candidateType: "host", protocol: "udp" };

test("finds the route the standard way (Chrome style: transport points at the pair)", () => {
  const reports = [
    { id: "T", type: "transport", selectedCandidatePairId: "P" },
    { id: "P", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R" },
    local,
    remote,
  ];
  assert.deepEqual(pickSelectedRoute(reports), { localType: "host", remoteType: "host", protocol: "udp" });
});

test("finds the route by the nominated pair (Firefox style: no pointer on transport)", () => {
  const reports = [
    { id: "T", type: "transport" },
    { id: "P1", type: "candidate-pair", state: "failed", nominated: false, localCandidateId: "L", remoteCandidateId: "R" },
    { id: "P2", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "L", remoteCandidateId: "R" },
    local,
    remote,
  ];
  assert.equal(pickSelectedRoute(reports).localType, "host");
});

test("returns null when no route can be found", () => {
  assert.equal(pickSelectedRoute([]), null);
  assert.equal(pickSelectedRoute([{ id: "T", type: "transport", selectedCandidatePairId: "missing" }]), null);
});

test("classifies routes", () => {
  assert.equal(classifyRoute(null), RouteKind.UNKNOWN);
  assert.equal(classifyRoute({ localType: "host", remoteType: "host" }), RouteKind.LOCAL);
  assert.equal(classifyRoute({ localType: "host", remoteType: "srflx" }), RouteKind.PUBLIC);
  assert.equal(classifyRoute({ localType: "prflx", remoteType: "prflx" }), RouteKind.PUBLIC);
  assert.equal(classifyRoute({ localType: "relay", remoteType: "host" }), RouteKind.RELAY);
});

test("classifies speed at the boundaries", () => {
  assert.equal(classifySpeed(SPEED_FAST_MBPS), "fast");
  assert.equal(classifySpeed(SPEED_FAST_MBPS - 0.1), "ok");
  assert.equal(classifySpeed(SPEED_OK_MBPS), "ok");
  assert.equal(classifySpeed(SPEED_OK_MBPS - 0.1), "slow");
});

test("a fast local connection is good news", () => {
  const verdict = judgeConnection({ route: { localType: "host", remoteType: "host" }, megabytesPerSecond: 25 });
  assert.equal(verdict.tone, "good");
  assert.match(verdict.advice.join(" "), /excellent/);
});

test("a slow local connection is downgraded to a warning", () => {
  const verdict = judgeConnection({ route: { localType: "host", remoteType: "host" }, megabytesPerSecond: 0.5 });
  assert.equal(verdict.tone, "warn");
  assert.match(verdict.advice.join(" "), /slow/);
});

test("a non-local route is never reported as simply good", () => {
  const verdict = judgeConnection({ route: { localType: "srflx", remoteType: "srflx" } });
  assert.equal(verdict.tone, "warn");
});

test("speed is optional: the verdict works before the test is run", () => {
  const verdict = judgeConnection({ route: { localType: "host", remoteType: "host" } });
  assert.equal(verdict.advice.length, 1);
});

test("the report contains what we need to debug a bad network", () => {
  const report = formatReport({
    route: { localType: "host", remoteType: "host", protocol: "udp" },
    latencyMs: 3.25,
    megabytesPerSecond: 18.04,
    userAgent: "TestBrowser/1.0",
  });
  assert.match(report, /host <-> host \(udp\)/);
  assert.match(report, /3\.3 ms|3\.2 ms/);
  assert.match(report, /18\.0 MB\/s/);
  assert.match(report, /TestBrowser/);
});

test("the report says so when things were not measured", () => {
  const report = formatReport({ route: null, latencyMs: null, megabytesPerSecond: null, userAgent: "x" });
  assert.match(report, /unknown/);
  assert.match(report, /not measured/);
});

test("formats durations simply", () => {
  assert.equal(formatDuration(42.4), "42 s");
  assert.equal(formatDuration(95), "1 min 35 s");
});
