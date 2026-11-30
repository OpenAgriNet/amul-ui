// --- V3 Telemetry Specification Alignment ---
import FingerprintJS from "@fingerprintjs/fingerprintjs";
import { UAParser } from "ua-parser-js";
import { env } from "@/config/env";
import { authState } from "@/hooks/store/auth";

// FingerprintJS initialization

window.__FINGERPRINT_CONTEXT__ = {
  ready: false,
  data: null,
};
declare global {
  interface Window {
    __FINGERPRINT_CONTEXT__: any;
    __RESPONSE_TIMERS__?: Record<
      string,
      {
        startTime?: number; // Request start (for UI rendering)
        networkStartTime?: number; // When API call starts
        networkEndTime?: number; // When API response completes
        renderStart?: number; // When rendering starts
        paintTime?: number; // When rendering completes
        responseStart?: number; // TTFB
        responseEnd?: number; // Response complete
      }
    >;
  }
}

window.__RESPONSE_TIMERS__ = window.__RESPONSE_TIMERS__ || {};

// telemetry.ts
export const initChatApiPerformanceObserver = () => {
  if (!("PerformanceObserver" in window)) return;

  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.entryType === "resource" && entry.name.includes("/api/chat/")) {
        // Attach timing to the latest unanswered question
        const timers = window.__RESPONSE_TIMERS__;
        if (!timers) return;

        const latestQid = Object.keys(timers)
          .reverse()
          .find((qid) => timers[qid]?.startTime && !timers[qid]?.responseEnd);

        if (!latestQid) return;

        // Cast to PerformanceResourceTiming to access responseStart/responseEnd
        const resourceTiming = entry as PerformanceResourceTiming;

        // Store responseStart (TTFB - Time To First Byte) and responseEnd
        // Store responseStart (TTFB - Time To First Byte) and responseEnd
        if (timers[latestQid]) {
            timers[latestQid].responseStart = resourceTiming.responseStart;
            timers[latestQid].responseEnd = resourceTiming.responseEnd;
        }
        // ← ADD THIS LINE:
        notifyResponseDataReady(latestQid);
      }
    }
  });

  observer.observe({ type: "resource", buffered: true });
};

// Device code helpers
const mapBrowserCode = (name = "") =>
  ({ chrome: "CH", firefox: "FF", safari: "SF", edge: "ED" })[
    name.toLowerCase()
  ] || "OT";

const mapOSCode = (name = "") =>
  ({ windows: "WIN", macos: "MAC", android: "AND", ios: "IOS", linux: "LNX" })[
    name.toLowerCase()
  ] || "OT";

const mapDeviceCode = (type = "") =>
  ({ mobile: "MB", tablet: "TB", desktop: "DT" })[type?.toLowerCase()] || "DT";

// Declare V3 Telemetry methods required for this implementation.
// NOTE: Backend telemetry is sent via authenticated fetch (sendTelemetryToBackend).
// During rollout we ALSO keep the legacy Sunbird telemetry pathway open so the
// existing collector/dashboards don't go dark while the new Langfuse-via-backend
// path is validated. Flip LEGACY_TELEMETRY_ENABLED to false to retire it.
declare let Telemetry: any;
declare let AuthTokenGenerate: any;

const LEGACY_TELEMETRY_ENABLED = true;

const legacyTelemetryAvailable = (): boolean =>
  LEGACY_TELEMETRY_ENABLED && typeof Telemetry !== "undefined";

const sendTelemetryLegacy = (payload: Record<string, unknown>) => {
  try {
    if (legacyTelemetryAvailable() && typeof Telemetry?.response === "function") {
      Telemetry.response(payload);
    }
  } catch {
    // Best-effort: never let the legacy SDK break the new pathway.
  }
};

/**
 * Emit one telemetry event to BOTH pathways (new backend + legacy Sunbird).
 * Each sink is independently fault-isolated.
 */
const emitTelemetry = (payload: Record<string, unknown>) => {
  sendTelemetryToBackend(payload);
  sendTelemetryLegacy(payload);
};

// Function to get the current host URL
const getHostUrl = (): string => {
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return "unknown-host";
};

const getTelemetryEndpoint = () => `${env.telemetryUrl}/action/data/v3/telemetry`;

const getTelemetryHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const { accessToken } = authState();
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (env.apiKey) {
    headers.apikey = env.apiKey;
  }
  return headers;
};

const sendTelemetryToBackend = (payload: Record<string, unknown>) => {
  fetch(getTelemetryEndpoint(), {
    method: "POST",
    headers: getTelemetryHeaders(),
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
};

// inititalize fingerprint and UAparser
const initFingerprintContext = async (sessionStartAt: number) => {
  const cached = localStorage.getItem("fingerprint_context");

  if (cached) {
    window.__FINGERPRINT_CONTEXT__ = JSON.parse(cached);
    window.__FINGERPRINT_CONTEXT__.ready = true;
    return;
  }

  const fp = await FingerprintJS.load();
  const result = await fp.get();
  const ua = new UAParser().getResult();

  const context = {
    ready: true,
    data: {
      device_id: result.visitorId,

      browser: {
        code: mapBrowserCode(ua.browser.name),
        name: ua.browser.name,
        version: ua.browser.version,
      },

      device: {
        code: mapDeviceCode(ua.device.type),
        name: ua.device.type || "Desktop",
        model: ua.device.model || "Unknown",
      },

      os: {
        code: mapOSCode(ua.os.name),
        name: ua.os.name,
        version: ua.os.version,
      },

      session: {
        session_start_at: sessionStartAt,
        session_end_at: null,
      },

      device_lifecycle: {
        first_seen_at: sessionStartAt,
        last_seen_at: sessionStartAt,
      },
    },
  };

  localStorage.setItem("fingerprint_context", JSON.stringify(context));
  window.__FINGERPRINT_CONTEXT__ = context;
};

export const startTelemetry = async (
  sessionId: string,
  userDetailsObj: { preferred_username: string; email: string },
) => {
  const sessionStartAt = Date.now();

  await initFingerprintContext(sessionStartAt);

  initChatApiPerformanceObserver();

  // Legacy Sunbird session start (kept open during rollout).
  try {
    if (legacyTelemetryAvailable() && typeof Telemetry?.start === "function") {
      const key = "gyte5565fdbgbngfnhgmnhmjgm,jm,";
      const secret = "gnjhgjugkk";
      const config = {
        pdata: { id: "AmulAI", ver: "v0.1", pid: "AmulAI" },
        channel: "AmulAI-" + getHostUrl(),
        sid: sessionId,
        uid: userDetailsObj["preferred_username"] || "DEFAULT-USER",
        did: userDetailsObj["email"] || "DEFAULT-USER",
        authtoken: AuthTokenGenerate.generate(key, secret),
        host: "/observability-service",
      };
      Telemetry.start(config, "content_id", "contetn_ver", {}, {});
    }
  } catch {
    // Best-effort: legacy start must never block the new pathway.
  }
};

export const markServerRequestStart = (qid: string) => {
  window.__RESPONSE_TIMERS__![qid] = {
    startTime: performance.now(),
  };
};

export const markAnswerRendered = (qid: string, callback?: () => void) => {
  requestAnimationFrame(() => {
    const timer = window.__RESPONSE_TIMERS__?.[qid];
    if (!timer) return;

    timer.paintTime = performance.now();
    console.log("PAINT RECORDED", qid, timer);

    notifyResponseDataReady(qid); // ← ADD THIS

    // Call callback after paint is recorded
    if (callback) callback();
  });
};

export const logQuestionEvent = (
  questionId: string,
  sessionId: string,
  questionText: string,
) => {
  const questionsDetails: Record<string, unknown> = {
    questionText: questionText,
    sessionId: sessionId,
  };

  const target = {
    id: "default",
    ver: "v0.1",
    type: "Question",
    parent: {
      id: "p1",
      type: "default",
    },
    questionsDetails,
  };

  const questionData = {
    qid: questionId,
    type: "CHOOSE",
    target: target,
    sid: sessionId,
    channel: "AmulAI-" + getHostUrl(),
  };

  emitTelemetry(questionData);
};

export const logResponseEvent = (
  questionId: string,
  sessionId: string,
  questionText: string,
  responseText: string,
) => {
  // Calculate performance metrics
  const timer = window.__RESPONSE_TIMERS__?.[questionId];
  const serverResponseTime =
    timer?.responseEnd && timer?.responseStart
      ? Math.round(timer.responseEnd - timer.responseStart)
      : null;
  const browserRenderTime =
    timer?.paintTime && timer?.responseEnd
      ? Math.round(timer.paintTime - timer.responseEnd)
      : null;

  const questionsDetails: Record<string, unknown> = {
    questionText: questionText,
    answerText: responseText,
    sessionId: sessionId,
  };

  const target = {
    id: "default",
    ver: "v0.1",
    type: "QuestionResponse",
    parent: {
      id: "p1",
      type: "default",
    },
    questionsDetails,
    performance: {
      server_response_time_ms: serverResponseTime,
      browser_render_time_ms: browserRenderTime,
    },
  };

  const responseData = {
    qid: questionId,
    type: "CHOOSE",
    target: target,
    sid: sessionId,
    channel: "AmulAI-" + getHostUrl(),
    values: [],
  };

  emitTelemetry(responseData);
};

export const logErrorEvent = (
  questionId: string,
  sessionId: string,
  error: string,
) => {
  const target = {
    id: "default",
    ver: "v0.1",
    type: "Error",
    parent: {
      id: "p1",
      type: "default",
    },
    errorDetails: {
      errorText: error,
      sessionId: sessionId,
    },
  };

  const errorData = {
    qid: questionId,
    type: "CHOOSE",
    target: target,
    sid: sessionId,
    channel: "AmulAI-" + getHostUrl(),
  };

  emitTelemetry(errorData);
};

/** Optional feedback metadata: service that generated the response, pipeline, and 1–5 rating */
export type FeedbackMeta = {
  /** Label for the service/model generating the response (e.g. "chat-v1", "voice-agent") */
  serviceLabel?: string;
  /** Rating 1–5; must be in range [1, 5] if provided */
  rating?: number;
};

export const logFeedbackEvent = (
  questionId: string,
  sessionId: string,
  feedbackText: string,
  feedbackType: string,
  questionText: string,
  responseText: string,
  meta?: FeedbackMeta,
  traceId?: string,
) => {
  const feedbackDetails: Record<string, unknown> = {
    feedbackText,
    sessionId,
    questionText,
    answerText: responseText,
    feedbackType,
  };
  if (meta?.serviceLabel != null) feedbackDetails.serviceLabel = meta.serviceLabel;
  if (meta?.rating != null) {
    const r = Math.min(5, Math.max(1, Math.round(meta.rating)));
    feedbackDetails.rating = r;
  }

  const target = {
    id: "default",
    ver: "v0.1",
    type: "Feedback",
    parent: {
      id: "p1",
      type: "default",
    },
    feedbackDetails,
  };

  const feedbackData = {
    qid: questionId,
    type: "CHOOSE",
    target: target,
    sid: sessionId,
    // AMUL-127: the answer's turn (its X-Trace-Id), so the rating is scored on that turn.
    ...(traceId && { trace_id: traceId }),
    channel: "AmulAI-" + getHostUrl(),
  };

  emitTelemetry(feedbackData);
};

/**
 * Log when an anonymous token is issued (session started anonymously).
 * Sends OE_ANONYMOUS_TOKEN_ISSUED to the telemetry service.
 */
export const logAnonymousTokenIssued = (
  userId: string,
  sessionId: string,
  deviceId: string,
) => {
  const payload = {
    eid: "OE_ANONYMOUS_TOKEN_ISSUED",
    ver: "2.2",
    mid: `OE_${Math.random().toString(36).substring(2, 15)}`,
    ets: Date.now(),
    channel: "AmulAI-" + getHostUrl(),
    uid: userId,
    sid: sessionId,
    did: deviceId,
    pdata: {
      id: "AmulAI",
      ver: "v0.1",
      pid: "AmulAI",
    },
    edata: {
      eks: {
        type: "ANONYMOUS_TOKEN_ISSUED",
        sid: sessionId,
        uid: userId,
      },
    },
    cdata: [],
    etags: { partner: [] },
  };

  sendTelemetryToBackend(payload);
};

export const endTelemetry = () => {
  // New pathway is per-event (no session to close). Close the legacy session.
  try {
    if (legacyTelemetryAvailable() && typeof Telemetry?.end === "function") {
      Telemetry.end({});
    }
  } catch {
    // Best-effort.
  }
};

// Track when response data is ready for each question
const responseDataReady: Map<string, Promise<void>> = new Map();

// Call this from PerformanceObserver when response data arrives
export const notifyResponseDataReady = (qid: string) => {
  if (!responseDataReady.has(qid)) {
    let resolve: () => void;
    const promise = new Promise<void>((res) => {
      resolve = res;
    });
    responseDataReady.set(qid, promise);
    resolve!();
  } else {
    // If already set, resolve it immediately
    responseDataReady.get(qid);
  }
};

export const endTelemetryWithWait = async (qid: string, timeout = 3000) => {
  const startWait = Date.now();

  // Check if response data is already ready
  const timer = window.__RESPONSE_TIMERS__?.[qid];
  if (timer?.responseEnd && timer?.paintTime) {
    console.log(`Response data already captured for ${qid}`);
    return;
  }

  // Wait for response data notification
  try {
    const readyPromise =
      responseDataReady.get(qid) ||
      new Promise<void>((resolve) => {
        // Create a waiting promise that resolves when data arrives
        const checkInterval = setInterval(() => {
          const t = window.__RESPONSE_TIMERS__?.[qid];
          if (t?.responseEnd && t?.paintTime) {
            clearInterval(checkInterval);
            console.log(`Response data arrived for ${qid}`);
            resolve();
          }
          if (Date.now() - startWait > timeout) {
            clearInterval(checkInterval);
            console.warn(`Timeout waiting for response data for ${qid}`);
            resolve();
          }
        }, 100);
      });

    await Promise.race([
      readyPromise,
      new Promise<void>((resolve) => setTimeout(resolve, timeout)),
    ]);
  } catch (error) {
    console.warn(`Error waiting for response data: ${error}`);
  }

  // Cleanup
  responseDataReady.delete(qid);
};

export const getServerResponseTime = (qid: string): number | null => {
  const timer = window.__RESPONSE_TIMERS__?.[qid];
  if (!timer || !timer.responseStart || !timer.responseEnd) return null;

  // Server response time = time from server starts sending to finishes sending
  return timer.responseEnd - timer.responseStart;
};

export const getBrowserRenderTime = (qid: string): number | null => {
  const timer = window.__RESPONSE_TIMERS__?.[qid];
  if (!timer || !timer.responseEnd || !timer.paintTime) return null;

  // Browser render time = time from response end to paint/render
  return timer.paintTime - timer.responseEnd;
};

export const getTotalResponseTime = (qid: string): number | null => {
  const timer = window.__RESPONSE_TIMERS__?.[qid];
  if (!timer || !timer.startTime || !timer.paintTime) return null;

  // Total time from request start to paint
  return timer.paintTime - timer.startTime;
};

export const getNetworkWaitTime = (qid: string): number | null => {
  const timer = window.__RESPONSE_TIMERS__?.[qid];
  if (!timer || !timer.startTime || !timer.responseStart) return null;

  // Network wait time (TTFB) = from request start to first byte received
  return timer.responseStart - timer.startTime;
};

export const getTimingMetrics = (qid: string) => {
  return {
    serverResponseTime: getServerResponseTime(qid),
    browserRenderTime: getBrowserRenderTime(qid),
    totalResponseTime: getTotalResponseTime(qid),
    networkWaitTime: getNetworkWaitTime(qid),
    rawTimers: window.__RESPONSE_TIMERS__?.[qid],
  };
};
