// Unit tests for pairing codes. Run with:  npm test   (or: node --test tests/unit/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { encodePairingCode, decodePairingCode, PairingCodeError } from "../../web/js/pairing-code.js";

// A realistic-looking session description: long, repetitive lines, like the real thing.
const SAMPLE = {
  type: "offer",
  sdp: [
    "v=0",
    "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    ...Array.from({ length: 6 }, (_, i) => `a=candidate:${i} 1 udp 2113937151 7c1f0e4e-aa${i}.local ${50000 + i} typ host generation 0`),
    "a=fingerprint:sha-256 " + "AB:CD:".repeat(15) + "EF",
  ].join("\r\n"),
};

test("a code survives a round trip unchanged", async () => {
  const code = await encodePairingCode(SAMPLE);
  assert.deepEqual(await decodePairingCode(code, "offer"), SAMPLE);
});

test("codes start with the version tag and use only copy-friendly characters", async () => {
  const code = await encodePairingCode(SAMPLE);
  assert.match(code, /^LS1\.[A-Za-z0-9_-]+$/);
});

test("a code is shorter than the text it carries", async () => {
  const code = await encodePairingCode(SAMPLE);
  assert.ok(code.length < SAMPLE.sdp.length, `${code.length} should be < ${SAMPLE.sdp.length}`);
});

test("whitespace and line wraps from pasting are ignored", async () => {
  const code = await encodePairingCode(SAMPLE);
  const messy = `  ${code.slice(0, 20)}\n${code.slice(20, 60)}\r\n ${code.slice(60)}  `;
  assert.deepEqual(await decodePairingCode(messy, "offer"), SAMPLE);
});

test("text without the version tag is rejected with a helpful message", async () => {
  await assert.rejects(decodePairingCode("hello world", "offer"), (error) => {
    assert.ok(error instanceof PairingCodeError);
    assert.match(error.message, /LS1/);
    return true;
  });
});

test("a cut-off code is rejected, not misread", async () => {
  const code = await encodePairingCode(SAMPLE);
  await assert.rejects(decodePairingCode(code.slice(0, code.length - 25), "offer"), PairingCodeError);
});

test("garbage after the tag is rejected", async () => {
  await assert.rejects(decodePairingCode("LS1.!!!not-base64!!!", "offer"), PairingCodeError);
});

test("pasting the wrong half of the handshake explains which code is needed", async () => {
  const offerCode = await encodePairingCode(SAMPLE);
  await assert.rejects(decodePairingCode(offerCode, "answer"), (error) => {
    assert.match(error.message, /starting code/);
    return true;
  });

  const answerCode = await encodePairingCode({ ...SAMPLE, type: "answer" });
  await assert.rejects(decodePairingCode(answerCode, "offer"), (error) => {
    assert.match(error.message, /reply code/);
    return true;
  });
});
