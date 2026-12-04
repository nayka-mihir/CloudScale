import os from 'os';
import { config } from '../config/index.js';

// Predefined mock cluster nodes for local simulation / development mode
const mockClusterNodes = [
  {
    instanceId: 'i-0123456789',
    hostname: 'ip-192-168-0-135',
    availabilityZone: 'ap-southeast-2a',
    privateIp: '192.168.0.135'
  },
  {
    instanceId: 'i-0987654321',
    hostname: 'ip-192-168-0-205',
    availabilityZone: 'ap-southeast-2b',
    privateIp: '192.168.0.205'
  },
  {
    instanceId: 'i-0456789123',
    hostname: 'ip-192-168-0-148',
    availabilityZone: 'ap-southeast-2a',
    privateIp: '192.168.0.148'
  }
];

let roundRobinIndex = 0;
let cachedEc2Identity = null;
let metadataInitPromise = null;

/**
 * Queries EC2 IMDSv2 metadata once and caches the real EC2 identity if running on AWS.
 */
async function fetchImdsIdentity() {
  if (process.env.INSTANCE_ID) {
    return {
      instanceId: process.env.INSTANCE_ID,
      hostname: os.hostname() || config.hostname,
      availabilityZone: process.env.AWS_AZ || config.defaultAz,
      privateIp: process.env.PRIVATE_IP || '192.168.0.135',
      isAwsEc2: true
    };
  }

  try {
    const tokenRes = await fetch('http://169.254.169.254/latest/api/token', {
      method: 'PUT',
      headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' },
      signal: AbortSignal.timeout(400)
    });

    const headers = tokenRes.ok
      ? { 'X-aws-ec2-metadata-token': await tokenRes.text() }
      : {};

    const [idRes, azRes, ipRes] = await Promise.all([
      fetch('http://169.254.169.254/latest/meta-data/instance-id', { headers, signal: AbortSignal.timeout(400) }),
      fetch('http://169.254.169.254/latest/meta-data/placement/availability-zone', { headers, signal: AbortSignal.timeout(400) }),
      fetch('http://169.254.169.254/latest/meta-data/local-ipv4', { headers, signal: AbortSignal.timeout(400) })
    ]);

    if (idRes.ok) {
      const instanceId = (await idRes.text()).trim();
      const availabilityZone = azRes.ok ? (await azRes.text()).trim() : config.defaultAz;
      const privateIp = ipRes.ok ? (await ipRes.text()).trim() : os.hostname();
      return {
        instanceId,
        hostname: os.hostname() || instanceId,
        availabilityZone,
        privateIp,
        isAwsEc2: true
      };
    }
  } catch {
    // Not running on EC2 (local dev) or IMDS hop limit blocked
  }

  return {
    instanceId: null,
    hostname: process.env.HOSTNAME || os.hostname() || config.hostname,
    availabilityZone: process.env.AWS_AZ || config.defaultAz,
    privateIp: process.env.PRIVATE_IP || '127.0.0.1',
    isAwsEc2: false
  };
}

export async function initInstanceMetadata() {
  if (cachedEc2Identity) return cachedEc2Identity;
  if (!metadataInitPromise) {
    metadataInitPromise = fetchImdsIdentity().then((res) => {
      cachedEc2Identity = res;
      return res;
    });
  }
  return metadataInitPromise;
}

/**
 * Returns cached identity for this node. On real EC2 returns genuine instance metadata.
 * When running locally (not EC2), optionally rotates across provided simulated instances.
 */
export function getNodeIdentity(simulatedInstances = null) {
  if (cachedEc2Identity?.isAwsEc2) {
    return cachedEc2Identity;
  }

  const healthyOnly = Array.isArray(simulatedInstances)
    ? simulatedInstances.filter((inst) => inst.health === 'healthy' && inst.state === 'running')
    : [];

  const poolSource = healthyOnly.length > 0
    ? healthyOnly
    : (Array.isArray(simulatedInstances) && simulatedInstances.length > 0 ? simulatedInstances : null);

  const pool = poolSource
    ? poolSource.map((inst) => ({
        instanceId: inst.id,
        hostname: inst.hostname || inst.id,
        availabilityZone: inst.az || config.defaultAz,
        privateIp: inst.hostname || '127.0.0.1'
      }))
    : mockClusterNodes;

  const node = pool[roundRobinIndex % pool.length];
  roundRobinIndex++;
  return {
    ...node,
    localHost: os.hostname(),
    isAwsEc2: false
  };
}

export async function getServerInfo() {
  const identity = await initInstanceMetadata();
  if (identity.isAwsEc2) {
    return {
      ...identity,
      loadBalancedVia: 'AWS ALB Target Group'
    };
  }

  const node = getNodeIdentity();
  return {
    ...node,
    loadBalancedVia: 'AWS ALB Target Group (Local Round-Robin)'
  };
}

export function getHealthInfo() {
  const currentHost = process.env.HOSTNAME || os.hostname() || config.hostname;
  return {
    status: 'healthy',
    hostname: currentHost,
    instanceId: cachedEc2Identity?.instanceId || currentHost,
    availabilityZone: cachedEc2Identity?.availabilityZone || config.defaultAz,
    version: config.version,
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  };
}

export function getGeneralInfo() {
  const currentHost = process.env.HOSTNAME || os.hostname() || config.hostname;
  return {
    status: 'healthy',
    hostname: currentHost,
    version: config.version,
    environment: config.nodeEnv,
    region: config.defaultRegion
  };
}
