import { getRequestTelemetrySnapshot } from './requestTelemetryService.js';
import { getSystemTelemetry } from './systemTelemetryService.js';
import {
  getRecoveryTimeline,
  isAppHealthFailed,
  recordRecoveryEvent,
  clearLocalAppHealthFailure
} from './chaosService.js';

// In-memory cluster state machine (used in local simulation and as fallback)
const clusterState = {
  minCapacity: 2,
  desiredCapacity: 2,
  maxCapacity: 6,
  loadTestActive: false,
  stressTimeout: null,
  lastScaleTime: 0,
  scaleCooldownMs: 20000,
  currentCpu: 18,
  currentRequests: 0,
  workloadPressure: 0,
  realCloudWatchCpu: null,
  realNetwork: null,
  instances: [
    {
      id: 'i-07fc1d8338766d3b5',
      hostname: 'ip-192-168-0-135',
      az: 'ap-southeast-2a',
      state: 'running',
      health: 'healthy',
      cpu: 18,
      memoryPercent: 32,
      diskPercent: 24,
      launchTime: new Date(Date.now() - 3600000 * 5).toISOString()
    },
    {
      id: 'i-0ebf45aadfd8cc5b6',
      hostname: 'ip-192-168-0-205',
      az: 'ap-southeast-2b',
      state: 'running',
      health: 'healthy',
      cpu: 20,
      memoryPercent: 34,
      diskPercent: 24,
      launchTime: new Date(Date.now() - 3600000 * 4.2).toISOString()
    }
  ],
  history: [],
  scalingEvents: [
    {
      id: 'evt-init',
      type: 'steady',
      description: 'Cluster initialized with 2 healthy Multi-AZ EC2 nodes (Min: 2, Max: 6)',
      cause: 'Initial Auto Scaling Group baseline',
      statusCode: 'Successful',
      timestamp: new Date(Date.now() - 3600000).toISOString()
    }
  ]
};

// Seed past 10 minutes history
const now = Date.now();
for (let i = 10; i >= 0; i--) {
  const t = new Date(now - i * 60000);
  const timeStr = t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  clusterState.history.push({
    timestamp: timeStr,
    cpu: Math.floor(14 + Math.random() * 8),
    memory: Math.floor(30 + Math.random() * 6),
    disk: 24,
    networkKBps: Number((2.5 + Math.random() * 4).toFixed(1)),
    requests: Math.floor(10 + Math.random() * 15),
    rps: Number((0.2 + Math.random() * 0.4).toFixed(1)),
    responseTimeMs: Math.floor(12 + Math.random() * 8),
    healthyHosts: 2
  });
}

function getCpuStatusLabel(cpuPercent) {
  if (cpuPercent >= 85) return 'CRITICAL';
  if (cpuPercent >= 70) return 'HIGH';
  if (cpuPercent >= 45) return 'ELEVATED';
  return 'NORMAL';
}

function resolveNetworkSnapshot(sys, telemetry) {
  if (clusterState.realNetwork) {
    return clusterState.realNetwork;
  }
  const inboundKBps = sys.network.available
    ? Math.max(sys.network.rxKBps, telemetry.httpInboundKBps)
    : telemetry.httpInboundKBps;
  const outboundKBps = sys.network.available
    ? Math.max(sys.network.txKBps, telemetry.httpOutboundKBps)
    : telemetry.httpOutboundKBps;
  return {
    inboundKBps,
    outboundKBps,
    totalTrafficKBps: Number((inboundKBps + outboundKBps).toFixed(2)),
    source: sys.network.available ? 'Host NIC + HTTP' : 'HTTP Telemetry'
  };
}

export function recordScalingEvent(event) {
  clusterState.scalingEvents.unshift({
    id: event.id || `evt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    type: event.type || 'scale-out',
    description: event.description,
    cause: event.cause || 'CloudWatch Target Tracking CPU Policy',
    statusCode: event.statusCode || 'Successful',
    timestamp: event.timestamp || new Date().toISOString()
  });
  if (clusterState.scalingEvents.length > 25) {
    clusterState.scalingEvents.length = 25;
  }
}

export function recordWorkloadLoad(workloadType, weight = 5) {
  const divisor = Math.max(1, clusterState.instances.length);
  clusterState.workloadPressure = Math.min(180, clusterState.workloadPressure + weight / (divisor * 0.45));
  clusterState.currentRequests += 1;
}

// Background ticker updating simulated CPU/scaling & telemetry history
setInterval(() => {
  const currentTime = Date.now();
  const timeSinceLastScale = currentTime - clusterState.lastScaleTime;
  const telemetry = getRequestTelemetrySnapshot();
  const sys = getSystemTelemetry();

  clusterState.workloadPressure = Math.max(0, clusterState.workloadPressure * 0.72);

  if (clusterState.realCloudWatchCpu === null) {
    if (clusterState.loadTestActive) {
      const baseLoad = 22;
      const dynamicLoad = Math.floor(115 / clusterState.instances.length);
      clusterState.currentCpu = Math.min(95, baseLoad + dynamicLoad + Math.floor(Math.random() * 4));
    } else if (clusterState.workloadPressure > 2) {
      const baseIdle = 14;
      const pressureLoad = Math.min(82, clusterState.workloadPressure);
      clusterState.currentCpu = Math.min(96, Math.round(baseIdle + pressureLoad));
    } else {
      const target = 14 + Math.floor(Math.random() * 6);
      clusterState.currentCpu = Math.max(8, Math.floor(clusterState.currentCpu * 0.75 + target * 0.25));
    }

    if (
      clusterState.currentCpu > 70 &&
      timeSinceLastScale > clusterState.scaleCooldownMs &&
      clusterState.instances.length < clusterState.maxCapacity
    ) {
      const azList = ['ap-southeast-2a', 'ap-southeast-2b'];
      const nextAz = azList[clusterState.instances.length % 2];
      const octet = Math.floor(130 + clusterState.instances.length * 18);
      const hex = Math.random().toString(16).substring(2, 12);
      const newInst = {
        id: `i-${hex}`,
        hostname: `ip-192-168-0-${octet}`,
        az: nextAz,
        state: 'running',
        health: 'healthy',
        cpu: Math.floor(clusterState.currentCpu * 0.75),
        memoryPercent: sys.memory.usedPercent,
        diskPercent: sys.disk.usedPercent,
        launchTime: new Date().toISOString()
      };
      clusterState.instances.push(newInst);
      clusterState.desiredCapacity = clusterState.instances.length;
      clusterState.lastScaleTime = currentTime;
      clusterState.workloadPressure = clusterState.workloadPressure * 0.68;

      recordScalingEvent({
        type: 'scale-out',
        description: `Launching a new EC2 instance: ${newInst.id} (${nextAz})`,
        cause: `Average cluster CPU (${clusterState.currentCpu}%) exceeded 70% threshold`,
        statusCode: 'Successful'
      });
    } else if (
      !clusterState.loadTestActive &&
      clusterState.workloadPressure < 3 &&
      timeSinceLastScale > clusterState.scaleCooldownMs &&
      clusterState.currentCpu < 35 &&
      clusterState.instances.length > (clusterState.manualDesired || clusterState.minCapacity)
    ) {
      const removed = clusterState.instances.pop();
      clusterState.desiredCapacity = clusterState.instances.length;
      clusterState.lastScaleTime = currentTime;

      recordScalingEvent({
        type: 'scale-in',
        description: `Terminating EC2 instance: ${removed.id} (${removed.az})`,
        cause: `Average cluster CPU (${clusterState.currentCpu}%) remained below scale-in threshold`,
        statusCode: 'Successful'
      });
    }

    clusterState.instances.forEach((inst, idx) => {
      inst.cpu = Math.max(
        5,
        Math.min(100, Math.floor(clusterState.currentCpu + (idx % 2 === 0 ? 2 : -2) + (Math.random() * 4 - 2)))
      );
      inst.memoryPercent = sys.memory.usedPercent;
      inst.diskPercent = sys.disk.usedPercent;
    });
  }

  const effectiveRpm = telemetry.requestsPerMinute || clusterState.currentRequests;
  clusterState.currentRequests = effectiveRpm;
  const netSnap = resolveNetworkSnapshot(sys, telemetry);

  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (clusterState.history.length > 24) clusterState.history.shift();
  clusterState.history.push({
    timestamp: timeStr,
    cpu: clusterState.currentCpu,
    memory: sys.memory.usedPercent,
    disk: sys.disk.usedPercent,
    networkKBps: netSnap.totalTrafficKBps,
    requests: effectiveRpm,
    rps: telemetry.requestsPerSecond,
    responseTimeMs: telemetry.avgResponseTimeMs,
    healthyHosts: clusterState.instances.length
  });
}, 3000).unref();

export function getClusterMetrics(externalScalingEvents = null) {
  const telemetry = getRequestTelemetrySnapshot();
  const sys = getSystemTelemetry();
  const netSnap = resolveNetworkSnapshot(sys, telemetry);

  const eventsList =
    Array.isArray(externalScalingEvents) && externalScalingEvents.length > 0
      ? externalScalingEvents
      : clusterState.scalingEvents;

  const healthyCount = clusterState.instances.filter((i) => i.health === 'healthy').length;
  const totalCount = clusterState.instances.length;
  const availabilityPercent = totalCount > 0 ? Math.round((healthyCount / totalCount) * 100) : 0;
  const availabilityStatus = healthyCount === totalCount && healthyCount > 0 ? 'Healthy' : healthyCount > 0 ? 'Degraded' : 'Down';

  const scaleOutEventsCount = eventsList.filter((e) => e.type === 'scale-out').length;
  const scaleInEventsCount = eventsList.filter((e) => e.type === 'scale-in').length;

  // Per-AZ resilience summary (Scenario C)
  const azSummary = {
    'ap-southeast-2a': { total: 0, healthy: 0, unhealthy: 0 },
    'ap-southeast-2b': { total: 0, healthy: 0, unhealthy: 0 }
  };
  for (const inst of clusterState.instances) {
    const azKey = inst.az || 'unknown';
    if (!azSummary[azKey]) {
      azSummary[azKey] = { total: 0, healthy: 0, unhealthy: 0 };
    }
    azSummary[azKey].total += 1;
    if (inst.health === 'healthy' && inst.state === 'running') {
      azSummary[azKey].healthy += 1;
    } else {
      azSummary[azKey].unhealthy += 1;
    }
  }

  return {
    summary: {
      // Infrastructure
      totalInstances: totalCount,
      currentCapacity: totalCount,
      healthyInstances: healthyCount,
      unhealthyInstances: Math.max(0, totalCount - healthyCount),
      availabilityStatus,
      availabilityPercent,
      azSummary,
      appHealthFailed: isAppHealthFailed(),
      avgCpuPercent: clusterState.currentCpu,
      cpuStatus: getCpuStatusLabel(clusterState.currentCpu),
      memory: sys.memory,
      disk: sys.disk,
      network: netSnap,

      // Application
      requestsPerMinute: telemetry.requestsPerMinute,
      requestsPerSecond: telemetry.requestsPerSecond,
      concurrentRequests: telemetry.concurrentRequests,
      peakConcurrentRequests: telemetry.peakConcurrentRequests,
      avgResponseTimeMs: telemetry.avgResponseTimeMs,
      p95ResponseTimeMs: telemetry.p95ResponseTimeMs,
      totalRequests: telemetry.totalRequests,
      successfulRequests: telemetry.successfulRequests,
      failedRequests: telemetry.failedRequests,
      successRatePercent: telemetry.successRatePercent,
      errorRatePercent: telemetry.errorRatePercent,
      statusCodeBuckets: telemetry.statusCodeBuckets,
      statusCodes: telemetry.statusCodes,
      workloadCounts: telemetry.workloadCounts,

      // Auto Scaling
      minCapacity: clusterState.minCapacity,
      desiredCapacity: clusterState.desiredCapacity,
      maxCapacity: clusterState.maxCapacity,
      totalScalingEvents: eventsList.length,
      scaleOutEventsCount,
      scaleInEventsCount,
      loadTestActive: clusterState.loadTestActive
    },
    instances: clusterState.instances,
    history: clusterState.history,
    scalingEvents: eventsList,
    recoveryTimeline: getRecoveryTimeline()
  };
}

export function getScalingEventsLocal() {
  return clusterState.scalingEvents;
}

export function adjustCapacity(action) {
  const sys = getSystemTelemetry();
  if (action === 'increase') {
    if (clusterState.desiredCapacity < clusterState.maxCapacity) {
      clusterState.desiredCapacity += 1;
      clusterState.manualDesired = clusterState.desiredCapacity;
      clusterState.lastScaleTime = Date.now();
      const az = clusterState.instances.length % 2 === 0 ? 'ap-southeast-2a' : 'ap-southeast-2b';
      const hex = Math.random().toString(16).substring(2, 12);
      const octet = Math.floor(130 + clusterState.instances.length * 18);
      const inst = {
        id: `i-${hex}`,
        hostname: `ip-192-168-0-${octet}`,
        az,
        state: 'running',
        health: 'healthy',
        cpu: 30,
        memoryPercent: sys.memory.usedPercent,
        diskPercent: sys.disk.usedPercent,
        launchTime: new Date().toISOString()
      };
      clusterState.instances.push(inst);
      recordScalingEvent({
        type: 'scale-out',
        description: `Manual scale-out launched ${inst.id} (${az})`,
        cause: 'Operator clicked Increase Capacity in Admin Cockpit',
        statusCode: 'Successful'
      });
      return { success: true, desiredCapacity: clusterState.desiredCapacity, message: `Capacity increased to ${clusterState.desiredCapacity}` };
    }
    throw new Error(`Cannot exceed max capacity of ${clusterState.maxCapacity}`);
  }

  if (action === 'decrease') {
    if (clusterState.desiredCapacity > clusterState.minCapacity) {
      clusterState.desiredCapacity -= 1;
      clusterState.manualDesired = clusterState.desiredCapacity;
      clusterState.lastScaleTime = Date.now();
      let removedId = 'node';
      if (clusterState.instances.length > clusterState.minCapacity) {
        const removed = clusterState.instances.pop();
        removedId = removed.id;
      }
      recordScalingEvent({
        type: 'scale-in',
        description: `Manual scale-in terminated ${removedId}`,
        cause: 'Operator clicked Decrease Capacity in Admin Cockpit',
        statusCode: 'Successful'
      });
      return { success: true, desiredCapacity: clusterState.desiredCapacity, message: `Capacity decreased to ${clusterState.desiredCapacity}` };
    }
    throw new Error(`Cannot decrease below min capacity of ${clusterState.minCapacity}`);
  }

  throw new Error('Invalid capacity adjustment action');
}

export function syncRealAwsCluster(realStatus, realInstances, realCpuPercent = null, realNetwork = null) {
  if (realStatus) {
    if (typeof realStatus.desiredCapacity === 'number') {
      clusterState.desiredCapacity = realStatus.desiredCapacity;
    }
    if (typeof realStatus.minCapacity === 'number') {
      clusterState.minCapacity = realStatus.minCapacity;
    }
    if (typeof realStatus.maxCapacity === 'number') {
      clusterState.maxCapacity = realStatus.maxCapacity;
    }
  }
  if (Array.isArray(realInstances) && realInstances.length > 0) {
    clusterState.instances = realInstances;
  }
  if (typeof realCpuPercent === 'number' && !Number.isNaN(realCpuPercent)) {
    clusterState.realCloudWatchCpu = realCpuPercent;
    clusterState.currentCpu = realCpuPercent;
  }
  if (realNetwork && typeof realNetwork.totalTrafficKBps === 'number') {
    clusterState.realNetwork = realNetwork;
  }
}

export function startStressTest(durationSeconds = 300) {
  if (clusterState.loadTestActive) return { success: true, message: 'Load test already active' };

  clusterState.loadTestActive = true;
  clusterState.currentCpu = 88;
  clusterState.currentRequests = 580;

  if (clusterState.stressTimeout) clearTimeout(clusterState.stressTimeout);
  clusterState.stressTimeout = setTimeout(() => {
    stopStressTest();
  }, (durationSeconds || 300) * 1000);

  return {
    success: true,
    message: 'High load test started: Real physical compute spike triggers CloudWatch scale-out evaluation (>70%).'
  };
}

export function stopStressTest() {
  clusterState.loadTestActive = false;
  clusterState.lastScaleTime = Date.now();
  if (clusterState.stressTimeout) {
    clearTimeout(clusterState.stressTimeout);
    clusterState.stressTimeout = null;
  }
  return {
    success: true,
    message: 'Load test stopped. Cluster entering stabilization cooldown window.'
  };
}

export function incrementRequestCount(count = 1) {
  clusterState.currentRequests += count;
}

function spawnReplacementInstance(preferredAz = null) {
  const sys = getSystemTelemetry();
  const az = preferredAz || (clusterState.instances.length % 2 === 0 ? 'ap-southeast-2a' : 'ap-southeast-2b');
  const hex = Math.random().toString(16).substring(2, 12);
  const octet = Math.floor(130 + clusterState.instances.length * 18);
  return {
    id: `i-${hex}`,
    hostname: `ip-192-168-0-${octet}`,
    az,
    state: 'running',
    health: 'healthy',
    cpu: 22,
    memoryPercent: sys.memory.usedPercent,
    diskPercent: sys.disk.usedPercent,
    launchTime: new Date().toISOString()
  };
}

export function simulateInstanceFailureLocal(targetInstanceId = null) {
  const healthyNodes = clusterState.instances.filter((i) => i.health === 'healthy');
  if (healthyNodes.length < 2) {
    throw new Error('Need at least 2 healthy nodes to safely test single-instance failure');
  }

  const target = (targetInstanceId && healthyNodes.find((i) => i.id === targetInstanceId)) || healthyNodes[0];
  target.state = 'stopped';
  target.health = 'unhealthy';
  target.cpu = 0;

  recordRecoveryEvent({
    scenario: 'Scenario A (EC2 Failure)',
    stage: 'Failure Detected',
    message: `EC2 ${target.id} (${target.az}) failed; ALB routing traffic to surviving nodes`,
    status: 'failed'
  });

  recordScalingEvent({
    type: 'scale-in',
    description: `Unhealthy EC2 detected: ${target.id} (${target.az})`,
    cause: 'ELB health check failed — ASG initiating replacement',
    statusCode: 'InProgress'
  });

  setTimeout(() => {
    const idx = clusterState.instances.findIndex((i) => i.id === target.id);
    if (idx !== -1) clusterState.instances.splice(idx, 1);

    const replacement = spawnReplacementInstance(target.az);
    clusterState.instances.push(replacement);
    clusterState.desiredCapacity = Math.max(clusterState.minCapacity, clusterState.instances.length);

    recordScalingEvent({
      type: 'scale-out',
      description: `Self-Healing launched replacement EC2: ${replacement.id} (${replacement.az})`,
      cause: `Automatically replaced failed node ${target.id}`,
      statusCode: 'Successful'
    });

    recordRecoveryEvent({
      scenario: 'Scenario A (EC2 Failure)',
      stage: 'Recovered',
      message: `Replacement EC2 ${replacement.id} (${replacement.az}) passed /api/health and joined ALB`,
      status: 'recovered'
    });
  }, 5000).unref();

  return {
    success: true,
    failedInstanceId: target.id,
    az: target.az,
    message: `Scenario A started: ${target.id} marked failed. Replacement EC2 will auto-launch in ~5s.`
  };
}

export function simulateAppFailureLocal(targetInstanceId = null) {
  const healthyNodes = clusterState.instances.filter((i) => i.health === 'healthy');
  if (healthyNodes.length < 2) {
    throw new Error('Need at least 2 healthy nodes to isolate a failing app node');
  }

  const target = (targetInstanceId && healthyNodes.find((i) => i.id === targetInstanceId)) || healthyNodes[0];
  target.health = 'unhealthy';

  recordRecoveryEvent({
    scenario: 'Scenario B (App Health 503)',
    stage: 'Health Check Failing',
    message: `${target.id} /api/health returning 503; ALB draining node & routing to healthy fleet`,
    status: 'recovering'
  });

  setTimeout(() => {
    const idx = clusterState.instances.findIndex((i) => i.id === target.id);
    if (idx !== -1) clusterState.instances.splice(idx, 1);

    const replacement = spawnReplacementInstance(target.az);
    clusterState.instances.push(replacement);

    recordScalingEvent({
      type: 'scale-out',
      description: `ASG replaced app-failed node ${target.id} with ${replacement.id}`,
      cause: 'ALB Target Group /api/health returned HTTP 503',
      statusCode: 'Successful'
    });

    recordRecoveryEvent({
      scenario: 'Scenario B (App Health 503)',
      stage: 'Recovered',
      message: `Healthy instance ${replacement.id} active in ${replacement.az}; zero traffic loss`,
      status: 'recovered'
    });
  }, 6000).unref();

  return {
    success: true,
    failedInstanceId: target.id,
    message: `Scenario B started: ${target.id} failing /api/health (503). ALB isolated node; replacement arriving in ~6s.`
  };
}

export function simulateAzOutageLocal(az = 'ap-southeast-2a') {
  const otherAz = az === 'ap-southeast-2a' ? 'ap-southeast-2b' : 'ap-southeast-2a';
  const survivingInOtherAz = clusterState.instances.filter((i) => i.az === otherAz && i.health === 'healthy');

  if (survivingInOtherAz.length === 0) {
    const anchor = spawnReplacementInstance(otherAz);
    clusterState.instances.push(anchor);
  }

  const affected = clusterState.instances.filter((i) => i.az === az);
  affected.forEach((inst) => {
    inst.state = 'impaired';
    inst.health = 'unhealthy';
    inst.cpu = 0;
  });

  recordRecoveryEvent({
    scenario: `Scenario C (AZ Outage: ${az})`,
    stage: 'Failover Active',
    message: `All ${affected.length} node(s) in ${az} isolated. 100% traffic routed to healthy ${otherAz}.`,
    status: 'recovering'
  });

  setTimeout(() => {
    clusterState.instances = clusterState.instances.filter((i) => i.az !== az);
    while (clusterState.instances.length < clusterState.minCapacity) {
      clusterState.instances.push(spawnReplacementInstance(otherAz));
    }
    clusterState.desiredCapacity = clusterState.instances.length;

    recordScalingEvent({
      type: 'scale-out',
      description: `Multi-AZ failover: re-balanced healthy capacity in ${otherAz}`,
      cause: `Recovered from simulated outage in ${az}`,
      statusCode: 'Successful'
    });

    recordRecoveryEvent({
      scenario: `Scenario C (AZ Outage: ${az})`,
      stage: 'Recovered',
      message: `Fleet restored to ${clusterState.instances.length} healthy instances serving traffic with 0% downtime.`,
      status: 'recovered'
    });
  }, 6500).unref();

  return {
    success: true,
    affectedAz: az,
    failoverAz: otherAz,
    affectedCount: affected.length,
    message: `Scenario C started: ${az} impaired. Traffic shifted to ${otherAz}; ASG rebalancing in ~6.5s.`
  };
}

export function restoreClusterHealthLocal() {
  clearLocalAppHealthFailure();
  clusterState.instances = clusterState.instances.filter((i) => i.health === 'healthy' && i.state === 'running');
  const azList = ['ap-southeast-2a', 'ap-southeast-2b'];
  while (clusterState.instances.length < clusterState.minCapacity) {
    const az = azList[clusterState.instances.length % 2];
    clusterState.instances.push(spawnReplacementInstance(az));
  }
  clusterState.desiredCapacity = clusterState.instances.length;

  recordRecoveryEvent({
    scenario: 'Manual Restore',
    stage: 'Healthy',
    message: `All chaos flags cleared. ${clusterState.instances.length} Multi-AZ instances healthy.`,
    status: 'recovered'
  });

  return { success: true, healthyInstances: clusterState.instances.length, message: 'Cluster restored to healthy baseline' };
}
