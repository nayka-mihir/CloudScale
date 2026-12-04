/**
 * Tracks live HTTP request throughput (RPS/RPM), concurrency, response latency,
 * HTTP status codes, successful/failed requests, and HTTP network byte rates.
 */

const WINDOW_60S_MS = 60_000;
const WINDOW_RPS_MS = 5_000;
const WINDOW_LATENCY_MS = 15_000;

const telemetryState = {
  activeConcurrentRequests: 0,
  peakConcurrentRequests: 0,
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  bytesIn: 0,
  bytesOut: 0,
  recentEvents: [], // { timestamp, durationMs, statusCode, workloadType, reqBytes, resBytes }
  statusCodeBuckets: {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0
  },
  statusCodes: {}, // e.g. { '200': 142, '404': 2, '500': 1 }
  workloadCounts: {
    normal: 0,
    moderate: 0,
    heavy: 0,
    batch: 0,
    other: 0
  }
};

function pruneOldEvents(now) {
  const cutoff = now - WINDOW_60S_MS;
  while (telemetryState.recentEvents.length > 0 && telemetryState.recentEvents[0].timestamp < cutoff) {
    telemetryState.recentEvents.shift();
  }
}

function shouldIgnoreTelemetryPath(urlPath = '') {
  return (
    urlPath === '/health' ||
    urlPath.startsWith('/api/health') ||
    urlPath.startsWith('/api/metrics') ||
    urlPath.startsWith('/api/infrastructure/status') ||
    urlPath.startsWith('/api/scaling/events') ||
    urlPath.startsWith('/api/auth')
  );
}

/**
 * Express middleware capturing live concurrency, latency, RPS, HTTP status codes, and payload bytes.
 */
export function requestTelemetryMiddleware(req, res, next) {
  const path = req.originalUrl || req.url || '';
  if (!path.startsWith('/api') || shouldIgnoreTelemetryPath(path)) {
    return next();
  }

  const startHr = process.hrtime.bigint();
  let completed = false;
  let resBytes = 0;

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = (chunk, encoding, cb) => {
    if (chunk) {
      resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), encoding || 'utf8');
    }
    return origWrite(chunk, encoding, cb);
  };

  res.end = (chunk, encoding, cb) => {
    if (chunk && typeof chunk !== 'function') {
      resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), encoding || 'utf8');
    }
    return origEnd(chunk, encoding, cb);
  };

  const contentLen = Number(req.headers['content-length'] || 0);
  const reqBytes = (Number.isFinite(contentLen) ? contentLen : 0) + path.length + 140;

  telemetryState.activeConcurrentRequests += 1;
  if (telemetryState.activeConcurrentRequests > telemetryState.peakConcurrentRequests) {
    telemetryState.peakConcurrentRequests = telemetryState.activeConcurrentRequests;
  }

  const finalize = () => {
    if (completed) return;
    completed = true;
    telemetryState.activeConcurrentRequests = Math.max(0, telemetryState.activeConcurrentRequests - 1);

    const endHr = process.hrtime.bigint();
    const durationMs = Number(endHr - startHr) / 1_000_000;
    const now = Date.now();
    const statusCode = res.statusCode || 200;
    const workloadType = req.workloadType || 'other';

    if (resBytes === 0) {
      const headerLen = Number(res.getHeader('content-length') || 0);
      resBytes = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : 120;
    }

    telemetryState.totalRequests += 1;
    telemetryState.bytesIn += reqBytes;
    telemetryState.bytesOut += resBytes;

    if (statusCode >= 400) {
      telemetryState.failedRequests += 1;
    } else {
      telemetryState.successfulRequests += 1;
    }

    const codeKey = String(statusCode);
    telemetryState.statusCodes[codeKey] = (telemetryState.statusCodes[codeKey] || 0) + 1;

    if (statusCode >= 500) telemetryState.statusCodeBuckets['5xx'] += 1;
    else if (statusCode >= 400) telemetryState.statusCodeBuckets['4xx'] += 1;
    else if (statusCode >= 300) telemetryState.statusCodeBuckets['3xx'] += 1;
    else telemetryState.statusCodeBuckets['2xx'] += 1;

    if (Object.hasOwn(telemetryState.workloadCounts, workloadType)) {
      telemetryState.workloadCounts[workloadType] += 1;
    } else {
      telemetryState.workloadCounts.other += 1;
    }

    telemetryState.recentEvents.push({
      timestamp: now,
      durationMs,
      statusCode,
      workloadType,
      reqBytes,
      resBytes
    });

    pruneOldEvents(now);
  };

  res.on('finish', finalize);
  res.on('close', finalize);

  next();
}

export function getRequestTelemetrySnapshot() {
  const now = Date.now();
  pruneOldEvents(now);

  const rpsCutoff = now - WINDOW_RPS_MS;
  const latencyCutoff = now - WINDOW_LATENCY_MS;

  const rpsEvents = telemetryState.recentEvents.filter((e) => e.timestamp >= rpsCutoff);
  const latencyEvents = telemetryState.recentEvents.filter((e) => e.timestamp >= latencyCutoff);

  const windowSec = WINDOW_RPS_MS / 1000;
  const requestsPerSecond = Number((rpsEvents.length / windowSec).toFixed(1));
  const requestsPerMinute = telemetryState.recentEvents.length;

  const inboundBytesRecent = rpsEvents.reduce((acc, e) => acc + (e.reqBytes || 0), 0);
  const outboundBytesRecent = rpsEvents.reduce((acc, e) => acc + (e.resBytes || 0), 0);
  const httpInboundKBps = Number((inboundBytesRecent / 1024 / windowSec).toFixed(2));
  const httpOutboundKBps = Number((outboundBytesRecent / 1024 / windowSec).toFixed(2));

  let avgResponseTimeMs = 0;
  let p95ResponseTimeMs = 0;

  if (latencyEvents.length > 0) {
    const durations = latencyEvents.map((e) => e.durationMs).sort((a, b) => a - b);
    const sum = durations.reduce((acc, v) => acc + v, 0);
    avgResponseTimeMs = Math.round(sum / durations.length);
    const p95Idx = Math.min(durations.length - 1, Math.floor(durations.length * 0.95));
    p95ResponseTimeMs = Math.round(durations[p95Idx]);
  }

  const recentFailures = latencyEvents.filter((e) => e.statusCode >= 400).length;
  const errorRatePercent =
    telemetryState.totalRequests > 0
      ? Number(((telemetryState.failedRequests / telemetryState.totalRequests) * 100).toFixed(2))
      : 0;
  const successRatePercent =
    telemetryState.totalRequests > 0
      ? Number(((telemetryState.successfulRequests / telemetryState.totalRequests) * 100).toFixed(2))
      : 100;

  return {
    concurrentRequests: telemetryState.activeConcurrentRequests,
    peakConcurrentRequests: telemetryState.peakConcurrentRequests,
    requestsPerSecond,
    requestsPerMinute,
    avgResponseTimeMs,
    p95ResponseTimeMs,
    totalRequests: telemetryState.totalRequests,
    successfulRequests: telemetryState.successfulRequests,
    failedRequests: telemetryState.failedRequests,
    successRatePercent,
    recentFailures,
    errorRatePercent,
    statusCodeBuckets: { ...telemetryState.statusCodeBuckets },
    statusCodes: { ...telemetryState.statusCodes },
    httpInboundKBps,
    httpOutboundKBps,
    totalBytesInMb: Number((telemetryState.bytesIn / (1024 * 1024)).toFixed(2)),
    totalBytesOutMb: Number((telemetryState.bytesOut / (1024 * 1024)).toFixed(2)),
    workloadCounts: { ...telemetryState.workloadCounts }
  };
}

export function resetRequestTelemetry() {
  telemetryState.peakConcurrentRequests = telemetryState.activeConcurrentRequests;
  telemetryState.totalRequests = 0;
  telemetryState.successfulRequests = 0;
  telemetryState.failedRequests = 0;
  telemetryState.bytesIn = 0;
  telemetryState.bytesOut = 0;
  telemetryState.recentEvents = [];
  telemetryState.statusCodeBuckets = {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0
  };
  telemetryState.statusCodes = {};
  telemetryState.workloadCounts = {
    normal: 0,
    moderate: 0,
    heavy: 0,
    batch: 0,
    other: 0
  };
}
