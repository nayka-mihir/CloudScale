/**
 * Manages chaos engineering / failure injection state (e.g. HTTP 503 health check poisoning)
 * and tracks self-healing recovery timeline events for Module 5.
 */

let appHealthFailed = false;
let autoRecoverTimer = null;
const recoveryTimeline = [];

export function recordRecoveryEvent(event) {
  recoveryTimeline.unshift({
    id: `rec-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    scenario: event.scenario || 'Self-Healing',
    stage: event.stage || 'Detected',
    message: event.message,
    status: event.status || 'in_progress', // 'failed' | 'recovering' | 'recovered'
    timestamp: new Date().toISOString()
  });
  if (recoveryTimeline.length > 20) {
    recoveryTimeline.length = 20;
  }
}

export function triggerLocalAppHealthFailure(durationSeconds = 120) {
  appHealthFailed = true;
  if (autoRecoverTimer) clearTimeout(autoRecoverTimer);

  if (durationSeconds > 0) {
    autoRecoverTimer = setTimeout(() => {
      appHealthFailed = false;
      autoRecoverTimer = null;
      recordRecoveryEvent({
        scenario: 'Scenario B (App Failure)',
        stage: 'Auto-Restored',
        message: 'Application health endpoint automatically recovered to HTTP 200 OK',
        status: 'recovered'
      });
    }, durationSeconds * 1000);
    autoRecoverTimer.unref();
  }

  return { appHealthFailed: true, durationSeconds };
}

export function clearLocalAppHealthFailure() {
  appHealthFailed = false;
  if (autoRecoverTimer) {
    clearTimeout(autoRecoverTimer);
    autoRecoverTimer = null;
  }
  return { appHealthFailed: false };
}

export function isAppHealthFailed() {
  return appHealthFailed;
}

export function getRecoveryTimeline() {
  return recoveryTimeline;
}
