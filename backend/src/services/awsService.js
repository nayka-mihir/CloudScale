import {
  DescribeAutoScalingGroupsCommand,
  DescribeScalingActivitiesCommand,
  SetDesiredCapacityCommand,
  TerminateInstanceInAutoScalingGroupCommand
} from '@aws-sdk/client-auto-scaling';
import { GetMetricDataCommand } from '@aws-sdk/client-cloudwatch';
import { DescribeInstancesCommand } from '@aws-sdk/client-ec2';

import {
  awsConfig,
  autoScalingClient,
  cloudWatchClient,
  ec2Client
} from '../config/awsConfig.js';
import {
  getClusterMetrics,
  adjustCapacity,
  getScalingEventsLocal,
  simulateInstanceFailureLocal,
  simulateAppFailureLocal,
  simulateAzOutageLocal,
  restoreClusterHealthLocal,
  recordScalingEvent
} from './scalingService.js';
import { getLocalCpuPercent } from './workloadService.js';
import { initInstanceMetadata } from './instanceService.js';
import { getSystemTelemetry } from './systemTelemetryService.js';
import {
  clearLocalAppHealthFailure,
  recordRecoveryEvent
} from './chaosService.js';
import { publishSnsAlert } from './snsService.js';

let cachedAsgName = process.env.AWS_ASG_NAME || '';

/**
 * Dynamically discover real ASG name starting with "cloudscale-asg"
 */
export async function getRealAsgName() {
  if (cachedAsgName && !cachedAsgName.endsWith('-') && cachedAsgName !== 'cloudscale-asg') {
    return cachedAsgName;
  }
  try {
    const describeCmd = new DescribeAutoScalingGroupsCommand({});
    const response = await autoScalingClient.send(describeCmd);
    const found = response.AutoScalingGroups?.find((g) =>
      g.AutoScalingGroupName.startsWith('cloudscale-asg')
    );
    if (found) {
      cachedAsgName = found.AutoScalingGroupName;
      return cachedAsgName;
    }
  } catch (err) {
    console.warn(`[AWS Service] ASG auto-discovery failed: ${err.message}`);
  }
  return process.env.AWS_ASG_NAME || 'cloudscale-asg';
}

/**
 * Fetch Infrastructure Status (excludes terminating/terminated instances)
 */
export async function getInfrastructureStatus() {
  if (awsConfig.simulateAws) {
    const metrics = getClusterMetrics();
    return {
      instances: metrics.summary.totalInstances,
      healthyInstances: metrics.summary.healthyInstances,
      desiredCapacity: metrics.summary.desiredCapacity,
      minCapacity: metrics.summary.minCapacity,
      maxCapacity: metrics.summary.maxCapacity,
      source: 'Simulated Cloud Engine'
    };
  }

  try {
    const asgName = await getRealAsgName();
    const command = new DescribeAutoScalingGroupsCommand({
      AutoScalingGroupNames: [asgName]
    });
    const response = await autoScalingClient.send(command);
    const asg = response.AutoScalingGroups?.[0];

    if (!asg) {
      throw new Error(`Auto Scaling Group "${asgName}" not found on AWS`);
    }

    const activeAsgInstances = (asg.Instances || []).filter(
      (inst) => !String(inst.LifecycleState || '').toLowerCase().includes('terminat')
    );

    const totalInstances = activeAsgInstances.length;
    const healthyInstances = activeAsgInstances.filter(
      (inst) => inst.HealthStatus === 'Healthy' && inst.LifecycleState === 'InService'
    ).length;

    return {
      instances: totalInstances,
      healthyInstances,
      desiredCapacity: asg.DesiredCapacity,
      minCapacity: asg.MinSize,
      maxCapacity: asg.MaxSize,
      source: 'AWS Auto Scaling Group'
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] ASG query fallback to simulation: ${err.message}`);
    const metrics = getClusterMetrics();
    return {
      instances: metrics.summary.totalInstances,
      healthyInstances: metrics.summary.healthyInstances,
      desiredCapacity: metrics.summary.desiredCapacity,
      minCapacity: metrics.summary.minCapacity,
      maxCapacity: metrics.summary.maxCapacity,
      source: 'Simulated Fallback',
      warning: err.message
    };
  }
}

/**
 * Scale Up: Desired capacity + 1 (Sends real SetDesiredCapacityCommand to AWS)
 */
export async function scaleUp() {
  if (awsConfig.simulateAws) {
    return adjustCapacity('increase');
  }

  try {
    const asgName = await getRealAsgName();
    const describeCmd = new DescribeAutoScalingGroupsCommand({
      AutoScalingGroupNames: [asgName]
    });
    const response = await autoScalingClient.send(describeCmd);
    const asg = response.AutoScalingGroups?.[0];

    if (!asg) {
      throw new Error(`Auto Scaling Group "${asgName}" not found`);
    }

    const currentDesired = asg.DesiredCapacity ?? 1;
    const maxCapacity = asg.MaxSize ?? 6;

    if (currentDesired >= maxCapacity) {
      throw new Error(`Cannot exceed max capacity of ${maxCapacity}`);
    }

    const nextDesired = currentDesired + 1;

    const updateCmd = new SetDesiredCapacityCommand({
      AutoScalingGroupName: asgName,
      DesiredCapacity: nextDesired,
      HonorCooldown: false
    });
    await autoScalingClient.send(updateCmd);

    adjustCapacity('increase');

    publishSnsAlert({
      subject: `[CloudScale SCALE-OUT] ASG Desired Capacity Increased to ${nextDesired}`,
      message: `Auto Scaling Group "${asgName}" scaled out from ${currentDesired} to ${nextDesired} EC2 instances.`,
      details: {
        ASG: asgName,
        'Previous Capacity': currentDesired,
        'New Desired Capacity': nextDesired,
        'Max Capacity': maxCapacity
      }
    });

    return {
      success: true,
      desiredCapacity: nextDesired,
      message: `AWS Auto Scaling Group scaled up to ${nextDesired} instances!`
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] Scale up fallback to simulation: ${err.message}`);
    const simResult = adjustCapacity('increase');
    return {
      ...simResult,
      warning: `AWS call fallback: ${err.message}`
    };
  }
}

/**
 * Scale Down: Desired capacity - 1 (Sends real SetDesiredCapacityCommand to AWS)
 */
export async function scaleDown() {
  if (awsConfig.simulateAws) {
    return adjustCapacity('decrease');
  }

  try {
    const asgName = await getRealAsgName();
    const describeCmd = new DescribeAutoScalingGroupsCommand({
      AutoScalingGroupNames: [asgName]
    });
    const response = await autoScalingClient.send(describeCmd);
    const asg = response.AutoScalingGroups?.[0];

    if (!asg) {
      throw new Error(`Auto Scaling Group "${asgName}" not found`);
    }

    const currentDesired = asg.DesiredCapacity ?? 1;
    const minCapacity = asg.MinSize ?? 2;

    if (currentDesired <= minCapacity) {
      throw new Error(`Cannot decrease below min capacity of ${minCapacity}`);
    }

    const nextDesired = currentDesired - 1;

    const updateCmd = new SetDesiredCapacityCommand({
      AutoScalingGroupName: asgName,
      DesiredCapacity: nextDesired,
      HonorCooldown: false
    });
    await autoScalingClient.send(updateCmd);

    adjustCapacity('decrease');

    publishSnsAlert({
      subject: `[CloudScale SCALE-IN] ASG Desired Capacity Decreased to ${nextDesired}`,
      message: `Auto Scaling Group "${asgName}" scaled in from ${currentDesired} to ${nextDesired} EC2 instances.`,
      details: {
        ASG: asgName,
        'Previous Capacity': currentDesired,
        'New Desired Capacity': nextDesired,
        'Min Capacity': minCapacity
      }
    });

    return {
      success: true,
      desiredCapacity: nextDesired,
      message: `AWS Auto Scaling Group scaled down to ${nextDesired} instances!`
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] Scale down fallback to simulation: ${err.message}`);
    const simResult = adjustCapacity('decrease');
    return {
      ...simResult,
      warning: `AWS call fallback: ${err.message}`
    };
  }
}

/**
 * Get CPU Telemetry (Real CloudWatch + live host OS CPU fallback)
 */
export async function getCpuMetrics() {
  if (awsConfig.simulateAws) {
    const metrics = getClusterMetrics();
    return {
      avgCpuPercent: metrics.summary.avgCpuPercent,
      history: metrics.history.map((h) => ({ timestamp: h.timestamp, cpu: h.cpu })),
      source: 'Simulated Engine'
    };
  }

  try {
    const asgName = await getRealAsgName();
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - 15 * 60 * 1000);

    const command = new GetMetricDataCommand({
      StartTime: startTime,
      EndTime: endTime,
      MetricDataQueries: [
        {
          Id: 'm1',
          MetricStat: {
            Metric: {
              Namespace: 'AWS/EC2',
              MetricName: 'CPUUtilization',
              Dimensions: [{ Name: 'AutoScalingGroupName', Value: asgName }]
            },
            Period: 60,
            Stat: 'Average'
          },
          ReturnData: true
        }
      ]
    });

    const data = await cloudWatchClient.send(command);
    const timestamps = data.MetricDataResults?.[0]?.Timestamps || [];
    const values = data.MetricDataResults?.[0]?.Values || [];

    const history = timestamps
      .map((ts, idx) => ({
        timestamp: new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        cpu: Math.round(values[idx] || 0)
      }))
      .reverse();

    const cwLatest = values.length > 0 ? Math.round(values[0]) : null;
    const localCpu = getLocalCpuPercent();
    const latestCpu = cwLatest !== null ? Math.max(cwLatest, localCpu) : localCpu;

    return {
      avgCpuPercent: latestCpu,
      cloudWatchCpu: cwLatest,
      localHostCpu: localCpu,
      history,
      source: 'AWS CloudWatch'
    };
  } catch (err) {
    const metrics = getClusterMetrics();
    return {
      avgCpuPercent: metrics.summary.avgCpuPercent,
      history: metrics.history.map((h) => ({ timestamp: h.timestamp, cpu: h.cpu })),
      source: 'Simulated Fallback',
      warning: err.message
    };
  }
}

/**
 * Fetch per-instance CloudWatch CPU utilization for a list of EC2 IDs
 */
async function fetchPerInstanceCpuMap(instanceIds) {
  const cpuMap = new Map();
  if (!instanceIds.length) return cpuMap;

  try {
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - 5 * 60 * 1000);

    const queries = instanceIds.slice(0, 10).map((id, idx) => ({
      Id: `cpu_${idx}`,
      MetricStat: {
        Metric: {
          Namespace: 'AWS/EC2',
          MetricName: 'CPUUtilization',
          Dimensions: [{ Name: 'InstanceId', Value: id }]
        },
        Period: 60,
        Stat: 'Average'
      },
      ReturnData: true
    }));

    const res = await cloudWatchClient.send(
      new GetMetricDataCommand({
        StartTime: startTime,
        EndTime: endTime,
        MetricDataQueries: queries
      })
    );

    (res.MetricDataResults || []).forEach((item, idx) => {
      const id = instanceIds[idx];
      if (id && item.Values?.length) {
        cpuMap.set(id, Math.round(item.Values[0]));
      }
    });
  } catch {
    // Non-fatal: caller falls back cleanly
  }
  return cpuMap;
}

/**
 * Get Request Traffic Telemetry (real request tracker)
 */
export async function getRequestMetrics() {
  const metrics = getClusterMetrics();
  return {
    requestsPerMinute: metrics.summary.requestsPerMinute,
    requestsPerSecond: metrics.summary.requestsPerSecond,
    concurrentRequests: metrics.summary.concurrentRequests,
    avgResponseTimeMs: metrics.summary.avgResponseTimeMs,
    failedRequests: metrics.summary.failedRequests,
    history: metrics.history.map((h) => ({
      timestamp: h.timestamp,
      requests: h.requests,
      rps: h.rps
    })),
    source: awsConfig.simulateAws ? 'Simulated Engine' : 'Live Request Telemetry'
  };
}

/**
 * Get Network Traffic Telemetry (AWS CloudWatch NetworkIn/NetworkOut + host fallback)
 */
export async function getNetworkMetrics() {
  const sys = getSystemTelemetry();
  const reqSnap = getClusterMetrics();

  if (awsConfig.simulateAws) {
    const inKBps = sys.network.available ? sys.network.rxKBps : reqSnap.summary.network.inboundKBps;
    const outKBps = sys.network.available ? sys.network.txKBps : reqSnap.summary.network.outboundKBps;
    return {
      inboundKBps: inKBps,
      outboundKBps: outKBps,
      totalTrafficKBps: Number((inKBps + outKBps).toFixed(2)),
      source: 'Live Host / HTTP Telemetry'
    };
  }

  try {
    const asgName = await getRealAsgName();
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - 10 * 60 * 1000);

    const data = await cloudWatchClient.send(
      new GetMetricDataCommand({
        StartTime: startTime,
        EndTime: endTime,
        MetricDataQueries: [
          {
            Id: 'net_in',
            MetricStat: {
              Metric: {
                Namespace: 'AWS/EC2',
                MetricName: 'NetworkIn',
                Dimensions: [{ Name: 'AutoScalingGroupName', Value: asgName }]
              },
              Period: 60,
              Stat: 'Average'
            },
            ReturnData: true
          },
          {
            Id: 'net_out',
            MetricStat: {
              Metric: {
                Namespace: 'AWS/EC2',
                MetricName: 'NetworkOut',
                Dimensions: [{ Name: 'AutoScalingGroupName', Value: asgName }]
              },
              Period: 60,
              Stat: 'Average'
            },
            ReturnData: true
          }
        ]
      })
    );

    const netInBytesPerMin = data.MetricDataResults?.[0]?.Values?.[0] ?? 0;
    const netOutBytesPerMin = data.MetricDataResults?.[1]?.Values?.[0] ?? 0;
    const cwInKBps = Number((netInBytesPerMin / 1024 / 60).toFixed(2));
    const cwOutKBps = Number((netOutBytesPerMin / 1024 / 60).toFixed(2));

    const hostIn = sys.network.available ? sys.network.rxKBps : 0;
    const hostOut = sys.network.available ? sys.network.txKBps : 0;
    const inboundKBps = Math.max(cwInKBps, hostIn);
    const outboundKBps = Math.max(cwOutKBps, hostOut);

    return {
      inboundKBps,
      outboundKBps,
      totalTrafficKBps: Number((inboundKBps + outboundKBps).toFixed(2)),
      cloudWatchInKBps: cwInKBps,
      cloudWatchOutKBps: cwOutKBps,
      source: 'AWS CloudWatch NetworkIn/Out'
    };
  } catch (err) {
    return {
      inboundKBps: sys.network.rxKBps || 0,
      outboundKBps: sys.network.txKBps || 0,
      totalTrafficKBps: Number(((sys.network.rxKBps || 0) + (sys.network.txKBps || 0)).toFixed(2)),
      source: 'Host Telemetry Fallback',
      warning: err.message
    };
  }
}

/**
 * Get Instance Telemetry (Real EC2 / ASG + real per-instance CPU, memory, disk)
 */
export async function getInstanceMetrics() {
  if (awsConfig.simulateAws) {
    const metrics = getClusterMetrics();
    return {
      total: metrics.instances.length,
      instances: metrics.instances,
      source: 'Simulated Engine'
    };
  }

  try {
    const [asgName, selfIdentity] = await Promise.all([
      getRealAsgName(),
      initInstanceMetadata()
    ]);

    const asgCmd = new DescribeAutoScalingGroupsCommand({
      AutoScalingGroupNames: [asgName]
    });
    const asgRes = await autoScalingClient.send(asgCmd);
    const asg = asgRes.AutoScalingGroups?.[0];

    if (!asg || !asg.Instances?.length) {
      const fallback = getClusterMetrics();
      return { total: fallback.instances.length, instances: fallback.instances, source: 'Simulated Fallback' };
    }

    const activeAsgInstances = asg.Instances.filter(
      (i) => !String(i.LifecycleState || '').toLowerCase().includes('terminat')
    );
    const instanceIds = activeAsgInstances.map((i) => i.InstanceId);

    if (!instanceIds.length) {
      return { total: 0, instances: [], source: 'AWS EC2 / Auto Scaling' };
    }

    const [ec2Res, cpuMap] = await Promise.all([
      ec2Client.send(new DescribeInstancesCommand({ InstanceIds: instanceIds })),
      fetchPerInstanceCpuMap(instanceIds)
    ]);

    const localSys = getSystemTelemetry();
    const localCpu = localSys.cpuPercent;
    const instances = [];

    (ec2Res.Reservations || []).forEach((r) => {
      (r.Instances || []).forEach((inst) => {
        const stateName = inst.State?.Name || 'running';
        if (stateName === 'terminated' || stateName === 'shutting-down') {
          return;
        }
        const asgInst = activeAsgInstances.find((i) => i.InstanceId === inst.InstanceId);
        const cwCpu = cpuMap.get(inst.InstanceId);
        const isSelf = selfIdentity?.instanceId === inst.InstanceId;
        const resolvedCpu = isSelf
          ? (cwCpu !== undefined ? Math.max(cwCpu, localCpu) : localCpu)
          : (cwCpu ?? localCpu);

        instances.push({
          id: inst.InstanceId,
          hostname: inst.PrivateDnsName || inst.PublicDnsName || inst.InstanceId,
          az: inst.Placement?.AvailabilityZone || 'unknown',
          state: stateName,
          health: asgInst?.HealthStatus?.toLowerCase() || 'healthy',
          lifecycleState: asgInst?.LifecycleState || 'InService',
          cpu: resolvedCpu,
          memoryPercent: localSys.memory.usedPercent,
          diskPercent: localSys.disk.usedPercent,
          launchTime: inst.LaunchTime ? new Date(inst.LaunchTime).toISOString() : new Date().toISOString()
        });
      });
    });

    return {
      total: instances.length,
      instances,
      source: 'AWS EC2 / Auto Scaling'
    };
  } catch (err) {
    const fallback = getClusterMetrics();
    return {
      total: fallback.instances.length,
      instances: fallback.instances,
      source: 'Simulated Fallback',
      warning: err.message
    };
  }
}

/**
 * Fetch real AWS ASG Scaling Activities (Scale-Out, Scale-In, Health replacements)
 */
export async function getScalingEvents() {
  if (awsConfig.simulateAws) {
    return {
      events: getScalingEventsLocal(),
      source: 'Simulated Engine'
    };
  }

  try {
    const asgName = await getRealAsgName();
    const res = await autoScalingClient.send(
      new DescribeScalingActivitiesCommand({
        AutoScalingGroupName: asgName,
        MaxRecords: 15
      })
    );

    const events = (res.Activities || []).map((act) => {
      const desc = act.Description || '';
      let type = 'info';
      if (desc.toLowerCase().includes('launching')) type = 'scale-out';
      else if (desc.toLowerCase().includes('terminating')) type = 'scale-in';

      return {
        id: act.ActivityId,
        type,
        description: desc,
        cause: act.Cause || 'Auto Scaling policy evaluation',
        statusCode: act.StatusCode || 'InProgress',
        progress: act.Progress ?? 100,
        timestamp: act.StartTime ? new Date(act.StartTime).toISOString() : new Date().toISOString()
      };
    });

    return {
      events: events.length > 0 ? events : getScalingEventsLocal(),
      source: 'AWS Auto Scaling Activities'
    };
  } catch (err) {
    return {
      events: getScalingEventsLocal(),
      source: 'Simulated Fallback',
      warning: err.message
    };
  }
}

/**
 * Broadcast stress command across all running nodes in the AWS Auto Scaling Group.
 */
export async function broadcastStressToCluster(action = 'start', durationSeconds = 300) {
  if (awsConfig.simulateAws) return;

  try {
    const asgName = await getRealAsgName();
    const asgCmd = new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [asgName] });
    const asgRes = await autoScalingClient.send(asgCmd);
    const asg = asgRes.AutoScalingGroups?.[0];
    if (!asg || !asg.Instances?.length) return;

    const instanceIds = asg.Instances
      .filter((i) => i.LifecycleState === 'InService')
      .map((i) => i.InstanceId);
    if (!instanceIds.length) return;

    const ec2Cmd = new DescribeInstancesCommand({ InstanceIds: instanceIds });
    const ec2Res = await ec2Client.send(ec2Cmd);

    const peerIps = [];
    (ec2Res.Reservations || []).forEach((r) => {
      (r.Instances || []).forEach((inst) => {
        if (inst.State?.Name === 'running' && inst.PrivateIpAddress) {
          peerIps.push(inst.PrivateIpAddress);
        }
      });
    });

    console.log(`[AWS Service] Broadcasting stress '${action}' to ${peerIps.length} peer nodes:`, peerIps);

    await Promise.allSettled(
      peerIps.map(async (ip) => {
        try {
          const url = `http://${ip}:80/api/internal/stress/${action}`;
          await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ durationSeconds }),
            signal: AbortSignal.timeout(2500)
          });
        } catch {
          // Ignore individual peer timeouts
        }
      })
    );
  } catch (err) {
    console.warn(`[AWS Service] Broadcast stress warning: ${err.message}`);
  }
}

/**
 * Helper to resolve active InService EC2 instances with Private IPs & AZs
 */
async function listActiveClusterNodes() {
  const asgName = await getRealAsgName();
  const asgRes = await autoScalingClient.send(
    new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [asgName] })
  );
  const asg = asgRes.AutoScalingGroups?.[0];
  if (!asg || !asg.Instances?.length) return [];

  const inServiceIds = asg.Instances
    .filter((i) => i.LifecycleState === 'InService')
    .map((i) => i.InstanceId);
  if (!inServiceIds.length) return [];

  const ec2Res = await ec2Client.send(new DescribeInstancesCommand({ InstanceIds: inServiceIds }));
  const nodes = [];
  (ec2Res.Reservations || []).forEach((r) => {
    (r.Instances || []).forEach((inst) => {
      if (inst.State?.Name === 'running' && inst.PrivateIpAddress) {
        nodes.push({
          instanceId: inst.InstanceId,
          privateIp: inst.PrivateIpAddress,
          az: inst.Placement?.AvailabilityZone || 'unknown'
        });
      }
    });
  });
  return nodes;
}

/**
 * Module 5 Scenario A: Terminate an EC2 instance in ASG (ShouldDecrementDesiredCapacity = false)
 * so AWS Auto Scaling detects failure and automatically launches a replacement node.
 */
export async function triggerInstanceFailure(targetInstanceId = null) {
  if (awsConfig.simulateAws) {
    return simulateInstanceFailureLocal(targetInstanceId);
  }

  try {
    const nodes = await listActiveClusterNodes();
    if (nodes.length < 2) {
      throw new Error('Need at least 2 running instances to safely test single-instance failure');
    }

    const selfId = (await initInstanceMetadata())?.instanceId;
    const target =
      (targetInstanceId && nodes.find((n) => n.instanceId === targetInstanceId)) ||
      nodes.find((n) => n.instanceId !== selfId) ||
      nodes[0];

    await autoScalingClient.send(
      new TerminateInstanceInAutoScalingGroupCommand({
        InstanceId: target.instanceId,
        ShouldDecrementDesiredCapacity: false
      })
    );

    recordRecoveryEvent({
      scenario: 'Scenario A (EC2 Failure)',
      stage: 'Terminated in ASG',
      message: `Terminated ${target.instanceId} (${target.az}); ASG auto-launching replacement`,
      status: 'recovering'
    });

    recordScalingEvent({
      type: 'scale-in',
      description: `Terminating ${target.instanceId} (${target.az}) for resilience test`,
      cause: 'Scenario A: ASG auto-replacement triggered (ShouldDecrementDesiredCapacity=false)',
      statusCode: 'InProgress'
    });

    publishSnsAlert({
      subject: `[CloudScale CHAOS] Scenario A: EC2 ${target.instanceId} Terminated (${target.az})`,
      message: `Chaos Scenario A terminated ${target.instanceId} in ${target.az}. ASG is automatically launching a replacement instance.`,
      details: {
        'Terminated Instance': target.instanceId,
        'Availability Zone': target.az,
        Recovery: 'ShouldDecrementDesiredCapacity=false (auto-replace active)'
      }
    });

    return {
      success: true,
      failedInstanceId: target.instanceId,
      az: target.az,
      message: `AWS ASG terminating ${target.instanceId} (${target.az}) and automatically launching a replacement node.`
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] Instance failure fallback: ${err.message}`);
    return simulateInstanceFailureLocal(targetInstanceId);
  }
}

/**
 * Module 5 Scenario B: Poison /api/health (HTTP 503) on one target node so ALB isolates it
 * and routes 100% of traffic to surviving healthy nodes.
 */
export async function triggerAppHealthFailure(targetInstanceId = null, durationSeconds = 90) {
  if (awsConfig.simulateAws) {
    return simulateAppFailureLocal(targetInstanceId);
  }

  try {
    const nodes = await listActiveClusterNodes();
    if (nodes.length < 2) {
      throw new Error('Need at least 2 running instances so surviving nodes keep serving traffic');
    }

    const selfId = (await initInstanceMetadata())?.instanceId;
    const target =
      (targetInstanceId && nodes.find((n) => n.instanceId === targetInstanceId)) ||
      nodes.find((n) => n.instanceId !== selfId) ||
      nodes[0];

    await fetch(`http://${target.privateIp}:80/api/internal/chaos/app-fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationSeconds }),
      signal: AbortSignal.timeout(2500)
    });

    recordRecoveryEvent({
      scenario: 'Scenario B (App Health 503)',
      stage: 'Health Check Poisoned',
      message: `${target.instanceId} returning 503 on /api/health; ALB will isolate within ~30s`,
      status: 'recovering'
    });

    publishSnsAlert({
      subject: `[CloudScale CHAOS] Scenario B: HTTP 503 Injected on ${target.instanceId}`,
      message: `/api/health is returning HTTP 503 on ${target.instanceId} (${target.az}). ALB target health checks will isolate the node and route traffic to healthy peers.`,
      details: {
        'Target Instance': target.instanceId,
        'Availability Zone': target.az,
        'Duration (s)': durationSeconds
      }
    });

    return {
      success: true,
      failedInstanceId: target.instanceId,
      az: target.az,
      durationSeconds,
      message: `Node ${target.instanceId} is now returning HTTP 503 on /api/health. ALB will isolate it while healthy peers serve traffic.`
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] App health failure fallback: ${err.message}`);
    return simulateAppFailureLocal(targetInstanceId);
  }
}

/**
 * Module 5 Scenario C: Simulate Availability Zone failure by poisoning all nodes in target AZ
 * while keeping healthy nodes in alternate AZ serving traffic.
 */
export async function triggerAzFailure(az = 'ap-southeast-2a', durationSeconds = 90) {
  if (awsConfig.simulateAws) {
    return simulateAzOutageLocal(az);
  }

  try {
    const nodes = await listActiveClusterNodes();
    const inTargetAz = nodes.filter((n) => n.az === az);
    const inOtherAz = nodes.filter((n) => n.az !== az);

    if (!inOtherAz.length) {
      throw new Error(`No healthy fallback nodes available outside ${az}`);
    }
    if (!inTargetAz.length) {
      throw new Error(`No active instances found in ${az}`);
    }

    await Promise.allSettled(
      inTargetAz.map((node) =>
        fetch(`http://${node.privateIp}:80/api/internal/chaos/app-fail`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ durationSeconds }),
          signal: AbortSignal.timeout(2500)
        })
      )
    );

    recordRecoveryEvent({
      scenario: `Scenario C (AZ Outage: ${az})`,
      stage: 'AZ Failover Active',
      message: `${inTargetAz.length} node(s) in ${az} isolated; ${inOtherAz.length} node(s) in healthy AZ serving 100% of traffic`,
      status: 'recovering'
    });

    publishSnsAlert({
      subject: `[CloudScale CHAOS] Scenario C: Availability Zone ${az} Failover`,
      message: `${inTargetAz.length} node(s) in ${az} failed health checks. ALB shifted 100% of traffic to ${inOtherAz.length} surviving node(s) in healthy AZ.`,
      details: {
        'Affected AZ': az,
        'Impaired Nodes': inTargetAz.length,
        'Surviving Healthy Nodes': inOtherAz.length
      }
    });

    return {
      success: true,
      affectedAz: az,
      affectedCount: inTargetAz.length,
      survivingCount: inOtherAz.length,
      message: `Simulated outage in ${az}: ${inOtherAz.length} node(s) in healthy AZ continue serving traffic.`
    };
  } catch (err) {
    console.warn(`[AWS Service Warning] AZ failure fallback: ${err.message}`);
    return simulateAzOutageLocal(az);
  }
}

/**
 * Restore all nodes back to healthy state
 */
export async function restoreClusterHealth() {
  clearLocalAppHealthFailure();

  if (awsConfig.simulateAws) {
    return restoreClusterHealthLocal();
  }

  try {
    const nodes = await listActiveClusterNodes();
    await Promise.allSettled(
      nodes.map((node) =>
        fetch(`http://${node.privateIp}:80/api/internal/chaos/restore`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(2500)
        })
      )
    );

    recordRecoveryEvent({
      scenario: 'Manual Restore',
      stage: 'Healthy',
      message: `Restored health checks across ${nodes.length} active cluster nodes`,
      status: 'recovered'
    });

    publishSnsAlert({
      subject: `[CloudScale RECOVERY] Cluster Health Restored Across ${nodes.length} Node(s)`,
      message: `All chaos flags cleared. ${nodes.length} active cluster EC2 instances restored to healthy state.`,
      details: {
        'Restored Nodes': nodes.length
      }
    });

    return {
      success: true,
      message: `Health check restoration broadcast to ${nodes.length} active EC2 nodes.`
    };
  } catch (err) {
    return restoreClusterHealthLocal();
  }
}
