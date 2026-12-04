import {
  executeNormalWorkload,
  executeModerateWorkload,
  executeHeavyWorkload,
  executeBatchWorkload
} from '../services/workloadService.js';
import { getNodeIdentity, initInstanceMetadata } from '../services/instanceService.js';
import { getClusterMetrics, recordWorkloadLoad } from '../services/scalingService.js';

const WORKLOAD_WEIGHTS = {
  normal: 1.5,
  moderate: 8,
  heavy: 20,
  batch: 28
};

async function runOperation(type, body = {}) {
  switch (type) {
    case 'normal':
      return executeNormalWorkload();
    case 'moderate':
      return executeModerateWorkload(body.intensity);
    case 'heavy':
      return executeHeavyWorkload(body.iterations, body.primeLimit);
    case 'batch':
      return executeBatchWorkload(body.chunks, body.itemsPerChunk);
    default:
      return executeNormalWorkload();
  }
}

export const handleWorkload = (fixedType = null) => async (req, res, next) => {
  try {
    await initInstanceMetadata();

    let opType = fixedType || req.body?.type || req.query?.type || 'normal';
    if (opType === 'mixed') {
      const types = ['normal', 'moderate', 'heavy', 'batch'];
      const weights = [0.3, 0.3, 0.25, 0.15];
      const r = Math.random();
      let acc = 0;
      opType = 'moderate';
      for (let i = 0; i < types.length; i++) {
        acc += weights[i];
        if (r <= acc) {
          opType = types[i];
          break;
        }
      }
    }

    req.workloadType = opType;

    const outcome = await runOperation(opType, req.body || {});
    recordWorkloadLoad(opType, WORKLOAD_WEIGHTS[opType] || 2);

    const cluster = getClusterMetrics();
    const handledBy = getNodeIdentity(cluster.instances);

    res.status(200).json({
      success: true,
      ...outcome,
      handledBy,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }
};
