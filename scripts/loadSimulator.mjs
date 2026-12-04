#!/usr/bin/env node
/**
 * Standalone CloudScale Load Simulator (CLI)
 * Generates 10 / 50 / 100 concurrent stateless HTTP requests against your AWS ALB or localhost.
 *
 * Usage examples:
 *   node scripts/loadSimulator.mjs --url http://localhost:5000 --concurrency 50 --workload heavy --continuous
 *   node scripts/loadSimulator.mjs --url http://cloudscale-alb-xxxx.ap-southeast-2.elb.amazonaws.com --concurrency 100 --workload mixed --burst 300
 */

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--')) {
    return args[idx + 1];
  }
  return fallback;
}
function hasFlag(name) {
  return args.includes(`--${name}`);
}

const baseUrl = getArg('url', 'http://localhost:5000').replace(/\/+$/, '');
const concurrency = Math.max(1, parseInt(getArg('concurrency', '50'), 10));
const workload = getArg('workload', 'heavy'); // normal | moderate | heavy | batch | mixed
const continuous = hasFlag('continuous');
const burstTotal = parseInt(getArg('burst', String(concurrency)), 10);

const stats = {
  completed: 0,
  failed: 0,
  latencies: [],
  recentTimes: [],
  byInstance: new Map()
};

let running = true;

process.on('SIGINT', () => {
  running = false;
  console.log('\nStopping CloudScale Load Simulator...');
});

async function sendRequest() {
  const endpoint = `${baseUrl}/api/workloads/${workload}`;
  const start = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: workload === 'normal' ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: workload === 'normal' ? undefined : JSON.stringify({ type: workload }),
      signal: AbortSignal.timeout(15000)
    });
    const elapsed = Math.round(performance.now() - start);
    if (!res.ok) {
      stats.failed++;
      return;
    }
    const data = await res.json();
    stats.completed++;
    stats.recentTimes.push(Date.now());
    stats.latencies.push(elapsed);

    const nodeId = data.handledBy?.instanceId || data.handledBy?.hostname || 'unknown';
    const az = data.handledBy?.az || data.handledBy?.availabilityZone || '';
    const key = az ? `${nodeId} (${az})` : nodeId;
    stats.byInstance.set(key, (stats.byInstance.get(key) || 0) + 1);
  } catch {
    stats.failed++;
  }
}

function printDashboard() {
  const now = Date.now();
  stats.recentTimes = stats.recentTimes.filter((t) => now - t <= 3000);
  if (stats.latencies.length > 500) stats.latencies = stats.latencies.slice(-500);

  const rps = (stats.recentTimes.length / 3).toFixed(1);
  const sorted = [...stats.latencies].sort((a, b) => a - b);
  const avg = sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0;
  const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;

  console.log(
    `[${new Date().toLocaleTimeString()}] Workload=${workload} | Users=${concurrency} | RPS=${rps} | Done=${stats.completed} | Failed=${stats.failed} | Avg=${avg}ms | P95=${p95}ms`
  );
  if (stats.byInstance.size > 0) {
    const total = Array.from(stats.byInstance.values()).reduce((a, b) => a + b, 0);
    const dist = Array.from(stats.byInstance.entries())
      .map(([k, v]) => `${k}: ${v} (${Math.round((v / total) * 100)}%)`)
      .join(' | ');
    console.log(`  ↳ ALB Distribution: ${dist}`);
  }
}

async function main() {
  console.log('===========================================================');
  console.log(' CloudScale External Load Simulator');
  console.log(` Target:      ${baseUrl}/api/workloads/${workload}`);
  console.log(` Concurrency: ${concurrency} virtual users`);
  console.log(` Mode:        ${continuous ? 'Continuous (Ctrl+C to stop)' : `Burst (${burstTotal} total requests)`}`);
  console.log('===========================================================\n');

  const reporter = setInterval(printDashboard, 2000);

  if (continuous) {
    const workers = Array.from({ length: concurrency }, async () => {
      while (running) {
        await sendRequest();
      }
    });
    await Promise.all(workers);
  } else {
    let sent = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (running && sent < burstTotal) {
        sent++;
        await sendRequest();
      }
    });
    await Promise.all(workers);
  }

  clearInterval(reporter);
  console.log('\n--- Final Experiment Summary ---');
  printDashboard();
}

main();
