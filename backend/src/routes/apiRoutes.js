import { Router } from 'express';
import { getHealth, getInfo, getServerInfo } from '../controllers/healthController.js';
import { 
  getMetrics, 
  resetMetricsTelemetry,
  updateCapacity, 
  startLoadTest, 
  stopLoadTest, 
  handleContact, 
  ping,
  handleInternalStressStart,
  handleInternalStressStop
} from '../controllers/metricsController.js';
import {
  getInfrastructureStatus,
  scaleIncrease,
  scaleDecrease,
  getCpuMetrics,
  getRequestMetrics,
  getInstancesMetrics,
  getScalingEvents,
  getSystemMetrics,
  getNetworkMetricsController,
  sendTestAlert,
  getAlertStatus
} from '../controllers/infrastructureController.js';
import { handleWorkload } from '../controllers/workloadController.js';
import {
  handleInstanceFailure,
  handleAppFailure,
  handleAzFailure,
  handleRestoreHealth,
  handleInternalAppFail,
  handleInternalChaosRestore,
  handleGetRecoveryTimeline
} from '../controllers/chaosController.js';

import {
  loginAdmin,
  verifyAdminSession,
  logoutAdmin
} from '../controllers/authController.js';

const router = Router();

// --- Authentication Endpoints ---
router.post('/auth/login', loginAdmin);
router.get('/auth/verify', verifyAdminSession);
router.post('/auth/logout', logoutAdmin);

// --- Phase 1 Baseline Endpoints ---
router.get('/health', getHealth);
router.get('/info', getInfo);
router.get('/server-info', getServerInfo);
router.get('/ping', ping);
router.post('/contact', handleContact);

// --- Phase 2: AWS Infrastructure Control & Telemetry Endpoints ---
// Infrastructure Status
router.get('/infrastructure/status', getInfrastructureStatus);

// Auto-Scaling Controls & Activity Events
router.post('/scaling/increase', scaleIncrease);
router.post('/scaling/decrease', scaleDecrease);
router.get('/scaling/events', getScalingEvents);

// Realistic Application Workload Operations (Module 3)
router.get('/workloads/normal', handleWorkload('normal'));
router.post('/workloads/normal', handleWorkload('normal'));
router.get('/workloads/moderate', handleWorkload('moderate'));
router.post('/workloads/moderate', handleWorkload('moderate'));
router.get('/workloads/heavy', handleWorkload('heavy'));
router.post('/workloads/heavy', handleWorkload('heavy'));
router.get('/workloads/batch', handleWorkload('batch'));
router.post('/workloads/batch', handleWorkload('batch'));
router.get('/workloads/mixed', handleWorkload('mixed'));
router.post('/workloads/mixed', handleWorkload('mixed'));
router.post('/workloads/run', handleWorkload());

// Dedicated Telemetry Metrics
router.get('/metrics/cpu', getCpuMetrics);
router.get('/metrics/requests', getRequestMetrics);
router.get('/metrics/instances', getInstancesMetrics);
router.get('/metrics/system', getSystemMetrics);
router.get('/metrics/network', getNetworkMetricsController);

// Full Telemetry & Stress Test Suite
router.get('/metrics', getMetrics);
router.post('/metrics/reset', resetMetricsTelemetry);
router.post('/capacity', updateCapacity);
router.post('/load-test/start', startLoadTest);
router.post('/load-test/stop', stopLoadTest);
router.post('/internal/stress/start', handleInternalStressStart);
router.post('/internal/stress/stop', handleInternalStressStop);

// --- Module 5: Self-Healing & Failure Testing Endpoints ---
router.post('/chaos/instance-failure', handleInstanceFailure);
router.post('/chaos/app-failure', handleAppFailure);
router.post('/chaos/az-failure', handleAzFailure);
router.post('/chaos/restore', handleRestoreHealth);
router.get('/chaos/timeline', handleGetRecoveryTimeline);
router.post('/internal/chaos/app-fail', handleInternalAppFail);
router.post('/internal/chaos/restore', handleInternalChaosRestore);

// --- AWS SNS Real-Time Alerting ---
router.post('/alerts/test', sendTestAlert);
router.get('/alerts/status', getAlertStatus);

export default router;
