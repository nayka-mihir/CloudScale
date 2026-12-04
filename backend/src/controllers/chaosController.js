import * as awsService from '../services/awsService.js';
import {
  triggerLocalAppHealthFailure,
  clearLocalAppHealthFailure,
  getRecoveryTimeline
} from '../services/chaosService.js';

export async function handleInstanceFailure(req, res) {
  try {
    const result = await awsService.triggerInstanceFailure(req.body?.instanceId || null);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

export async function handleAppFailure(req, res) {
  try {
    const duration = req.body?.durationSeconds || 90;
    const result = await awsService.triggerAppHealthFailure(req.body?.instanceId || null, duration);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

export async function handleAzFailure(req, res) {
  try {
    const az = req.body?.az || 'ap-southeast-2a';
    const duration = req.body?.durationSeconds || 90;
    const result = await awsService.triggerAzFailure(az, duration);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

export async function handleRestoreHealth(req, res) {
  try {
    const result = await awsService.restoreClusterHealth();
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export function handleInternalAppFail(req, res) {
  const duration = req.body?.durationSeconds || 90;
  const state = triggerLocalAppHealthFailure(duration);
  res.status(200).json({ success: true, ...state });
}

export function handleInternalChaosRestore(req, res) {
  const state = clearLocalAppHealthFailure();
  res.status(200).json({ success: true, ...state });
}

export function handleGetRecoveryTimeline(req, res) {
  res.status(200).json({ timeline: getRecoveryTimeline() });
}
