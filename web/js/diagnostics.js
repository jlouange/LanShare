/**
 * Diagnostics
 * ===========
 * Turns raw connection numbers into plain-language advice.
 *
 * Everything here is a pure function (numbers in, text out). That keeps the
 * rules in one place and makes them easy to test and to change.
 */

// Speed thresholds in megabytes per second (MB/s). Named so they are easy to tune.
export const SPEED_FAST_MBPS = 10; // a 1 GB file in under ~2 minutes
export const SPEED_OK_MBPS = 2;

export const RouteKind = Object.freeze({
  LOCAL: "local", // both devices used their local-network addresses
  PUBLIC: "public", // at least one side used its public (router) address
  RELAY: "relay", // data goes through a relay server
  UNKNOWN: "unknown",
});

/**
 * Find the network route WebRTC actually chose, from its statistics report.
 * Browsers describe this slightly differently, so we try the standard way
 * first and fall back to looking for the nominated candidate pair.
 *
 * @param {Array<object>} reports  Entries of RTCPeerConnection.getStats().
 * @returns {{localType: string, remoteType: string, protocol: string} | null}
 */
export function pickSelectedRoute(reports) {
  const byId = new Map(reports.map((report) => [report.id, report]));

  const transport = reports.find((r) => r.type === "transport" && r.selectedCandidatePairId);
  const pair = transport
    ? byId.get(transport.selectedCandidatePairId)
    : reports.find((r) => r.type === "candidate-pair" && (r.selected || (r.nominated && r.state === "succeeded")));
  if (!pair) return null;

  const local = byId.get(pair.localCandidateId);
  const remote = byId.get(pair.remoteCandidateId);
  if (!local || !remote) return null;

  return { localType: local.candidateType, remoteType: remote.candidateType, protocol: local.protocol };
}

/** @returns {string} one of RouteKind */
export function classifyRoute(route) {
  if (!route) return RouteKind.UNKNOWN;
  const types = [route.localType, route.remoteType];
  if (types.includes("relay")) return RouteKind.RELAY;
  if (types.every((type) => type === "host")) return RouteKind.LOCAL;
  return RouteKind.PUBLIC;
}

/** @returns {"fast"|"ok"|"slow"} */
export function classifySpeed(megabytesPerSecond) {
  if (megabytesPerSecond >= SPEED_FAST_MBPS) return "fast";
  if (megabytesPerSecond >= SPEED_OK_MBPS) return "ok";
  return "slow";
}

/**
 * Combine route and speed into one verdict for the screen.
 *
 * @param {{route: object|null, megabytesPerSecond?: number|null}} measurements
 * @returns {{tone: "good"|"warn"|"bad", headline: string, advice: string[]}}
 */
export function judgeConnection({ route, megabytesPerSecond = null }) {
  const kind = classifyRoute(route);
  const verdict = routeVerdict(kind);
  const advice = [verdict.advice];

  if (megabytesPerSecond !== null) {
    const speed = classifySpeed(megabytesPerSecond);
    advice.push(speedAdvice(speed, megabytesPerSecond));
    if (speed === "slow" && verdict.tone === "good") verdict.tone = "warn";
  }
  return { tone: verdict.tone, headline: verdict.headline, advice };
}

/**
 * Explain why a connection attempt failed and what to try.
 * @returns {{headline: string, tips: string[]}}
 */
export function explainFailure() {
  return {
    headline: "The two devices could not connect.",
    tips: [
      "Make sure both devices are on the same Wi-Fi network.",
      'Many campus, office and guest networks block devices from talking to each other ("client isolation"). Try again using a phone hotspot. If that works, your Wi-Fi is the cause.',
      "Turn off any VPN on both devices, then try again.",
      "Some privacy browser extensions block WebRTC. Try a private window with extensions off.",
      "Check that you pasted the newest codes. Codes only work once.",
    ],
  };
}

/**
 * A plain-text report people can copy and send us.
 * @param {{route: object|null, latencyMs: number|null, megabytesPerSecond: number|null, userAgent: string}} data
 */
export function formatReport({ route, latencyMs, megabytesPerSecond, userAgent }) {
  const verdict = judgeConnection({ route, megabytesPerSecond });
  const lines = [
    "LANShare connection test",
    `Result:  ${verdict.headline}`,
    `Route:   ${route ? `${route.localType} <-> ${route.remoteType} (${route.protocol})` : "unknown"}`,
    `Latency: ${latencyMs === null ? "not measured" : `${latencyMs.toFixed(1)} ms`}`,
    `Speed:   ${megabytesPerSecond === null ? "not measured" : `${megabytesPerSecond.toFixed(1)} MB/s`}`,
    `Browser: ${userAgent}`,
  ];
  return lines.join("\n");
}

/** "95 seconds" -> "about 1 min 35 s". Kept simple on purpose. */
export function formatDuration(seconds) {
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded} s`;
  return `${Math.floor(rounded / 60)} min ${rounded % 60} s`;
}

// ---------------------------------------------------------------- helpers

function routeVerdict(kind) {
  switch (kind) {
    case RouteKind.LOCAL:
      return {
        tone: "good",
        headline: "Direct connection on your local network.",
        advice: "Files will go straight from device to device and never touch the internet.",
      };
    case RouteKind.PUBLIC:
      return {
        tone: "warn",
        headline: "Connected, but not purely on the local network.",
        advice: "Data still goes device to device, but it went via your router's public address, which can be slower.",
      };
    case RouteKind.RELAY:
      return {
        tone: "warn",
        headline: "Connected through a relay server.",
        advice: "Transfers will work but will be slower and will use internet data.",
      };
    default:
      return {
        tone: "warn",
        headline: "Connected, but the route could not be read.",
        advice: "The browser did not report which route it used. The speed test below still shows how fast it is.",
      };
  }
}

function speedAdvice(speed, megabytesPerSecond) {
  const oneGigabyte = formatDuration(1024 / megabytesPerSecond);
  switch (speed) {
    case "fast":
      return `Speed is excellent. A 1 GB file would take about ${oneGigabyte}.`;
    case "ok":
      return `Speed is good. A 1 GB file would take about ${oneGigabyte}.`;
    default:
      return `Speed is slow (a 1 GB file would take about ${oneGigabyte}). Move closer to the router and close other apps that use the network.`;
  }
}
