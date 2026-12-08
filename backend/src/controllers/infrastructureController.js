import * as awsService from '../services/awsService.js';
import { getSystemTelemetry } from '../services/systemTelemetryService.js';
import { getClusterMetrics } from '../services/scalingService.js';
import { resolveSnsTopicArn, sendTestAlertNotification } from '../services/snsService.js';
import { awsConfig } from '../config/awsConfig.js';

/**
 * GET /api/infrastructure/status
 * Returns current Auto Scaling Group capacity and healthy instance counts
 */
export async function getInfrastructureStatus(req, res, next) {
  try {
    const status = await awsService.getInfrastructureStatus();
    res.status(200).json({
      instances: status.instances,
      healthyInstances: status.healthyInstances,
      desiredCapacity: status.desiredCapacity,
      minCapacity: status.minCapacity,
      maxCapacity: status.maxCapacity,
      source: status.source,
      ...(status.warning ? { warning: status.warning } : {})
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/scaling/increase
 * Scale Up: Desired capacity + 1
 */
export async function scaleIncrease(req, res, next) {
  try {
    const result = await awsService.scaleUp();
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

/**
 * POST /api/scaling/decrease
 * Scale Down: Desired capacity - 1
 */
export async function scaleDecrease(req, res, next) {
  try {
    const result = await awsService.scaleDown();
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

/**
 * GET /api/metrics/cpu
 * Returns CPU utilization telemetry
 */
export async function getCpuMetrics(req, res, next) {
  try {
    const data = await awsService.getCpuMetrics();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/metrics/requests
 * Returns ALB request rate telemetry
 */
export async function getRequestMetrics(req, res, next) {
  try {
    const data = await awsService.getRequestMetrics();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/metrics/instances
 * Returns cluster EC2 instance metadata
 */
export async function getInstancesMetrics(req, res, next) {
  try {
    const data = await awsService.getInstanceMetrics();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/scaling/events
 * Returns recent Auto Scaling activities (scale-out / scale-in events)
 */
export async function getScalingEvents(req, res, next) {
  try {
    const data = await awsService.getScalingEvents();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/metrics/system
 * Returns real-time CPU, Memory, Disk, and Network host metrics
 */
export async function getSystemMetrics(req, res, next) {
  try {
    const data = getSystemTelemetry();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/metrics/network
 * Returns CloudWatch / host network traffic telemetry
 */
export async function getNetworkMetricsController(req, res, next) {
  try {
    const data = await awsService.getNetworkMetrics();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/alerts/test
 * Publishes an immediate test alert to the CloudScale AWS SNS topic
 */
export async function sendTestAlert(req, res, next) {
  try {
    const metrics = getClusterMetrics();
    const result = await sendTestAlertNotification(metrics.summary);
    res.status(200).json({
      success: result.delivered || result.simulated,
      ...result
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/alerts/status
 * Reports SNS alert topic discovery status
 */
export async function getAlertStatus(req, res, next) {
  try {
    const topicArn = await resolveSnsTopicArn();
    res.status(200).json({
      topicName: awsConfig.snsTopicName,
      topicArn: topicArn || null,
      configured: Boolean(topicArn),
      simulateAws: awsConfig.simulateAws
    });
  } catch (err) {
    next(err);
  }
}
