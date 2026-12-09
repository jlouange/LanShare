/**
 * Pairing codes
 * =============
 * Two devices that want to connect must exchange a few lines of text (a WebRTC
 * "session description"). Here we turn that text into a short, copy-friendly
 * code, and back again.
 *
 * Code format:  "LS1." + base64url( deflate( JSON ) )
 *
 * "LS1" is the format version. If we ever change the format we bump the number,
 * so an old code gives a clear error instead of a confusing failure.
 *
 * This module is pure (no DOM, no network), so it is easy to unit test.
 */

const VERSION_PREFIX = "LS1.";
const VALID_TYPES = ["offer", "answer"];

/** A code the user typed or pasted is not usable. The message is safe to show. */
export class PairingCodeError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "PairingCodeError";
  }
}

/**
 * Turn a session description ({ type, sdp }) into a pairing code.
 * @param {{type: string, sdp: string}} description
 * @returns {Promise<string>}
 */
export async function encodePairingCode(description) {
  const { type, sdp } = description;
  const json = JSON.stringify({ type, sdp });
  const packed = await pipeBytes(
    new TextEncoder().encode(json),
    new CompressionStream("deflate-raw"),
  );
  return VERSION_PREFIX + bytesToBase64Url(packed);
}

/**
 * Turn a pairing code back into a session description.
 * Whitespace is ignored, because codes often get line-wrapped when pasted.
 *
 * @param {string} text          What the user pasted.
 * @param {"offer"|"answer"} expectedType  Which half of the handshake we expect.
 * @returns {Promise<{type: string, sdp: string}>}
 * @throws {PairingCodeError} with a message that explains what to fix.
 */
export async function decodePairingCode(text, expectedType) {
  const code = text.replace(/\s+/g, "");

  if (!code.startsWith(VERSION_PREFIX)) {
    throw new PairingCodeError(
      `That doesn't look like a LANShare code. It should start with "${VERSION_PREFIX}".`,
    );
  }

  const description = await unpack(code.slice(VERSION_PREFIX.length));

  if (!isDescription(description)) {
    throw new PairingCodeError("This code is incomplete. Copy the whole code and try again.");
  }
  if (description.type !== expectedType) {
    throw new PairingCodeError(wrongTypeMessage(expectedType));
  }
  return description;
}

// ---------------------------------------------------------------- helpers

/** Decode, decompress and parse the body of a code. */
async function unpack(body) {
  try {
    const packed = base64UrlToBytes(body);
    const json = await pipeBytes(packed, new DecompressionStream("deflate-raw"));
    return JSON.parse(new TextDecoder().decode(json));
  } catch (cause) {
    // Deliberately re-thrown as a friendlier error; the original is kept as `cause`.
    throw new PairingCodeError(
      "This code is damaged or cut short. Copy the whole code and try again.",
      { cause },
    );
  }
}

function isDescription(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    VALID_TYPES.includes(value.type) &&
    typeof value.sdp === "string" &&
    value.sdp.length > 0
  );
}

function wrongTypeMessage(expectedType) {
  return expectedType === "offer"
    ? "That is a reply code. Paste the first code, from the device that started the connection."
    : "That is a starting code. Paste the reply code, from the device that joined.";
}

/** Run bytes through a (de)compression stream and collect the result. */
async function pipeBytes(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(text) {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}
