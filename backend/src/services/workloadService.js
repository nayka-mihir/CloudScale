import { Worker } from 'worker_threads';
import os from 'os';

const POOL_SIZE = Math.max(2, os.cpus().length);

// Worker thread script handling moderate, heavy, and batch workloads without blocking Express health checks
const workerScript = `
  const { parentPort } = require('worker_threads');
  const crypto = require('crypto');

  function runModerate(recordCount = 20000) {
    const records = new Array(recordCount);
    for (let i = 0; i < recordCount; i++) {
      records[i] = {
        id: i,
        score: ((i * 7919) % 1000) / 10,
        region: i % 2 === 0 ? 'ap-southeast-2a' : 'ap-southeast-2b',
        payload: 'telemetry-' + (i % 97)
      };
    }

    const filtered = records.filter((r) => r.score >= 35);
    filtered.sort((a, b) => b.score - a.score);

    let sum = 0;
    for (let i = 0; i < filtered.length; i++) {
      sum += filtered[i].score;
    }

    return {
      recordsGenerated: recordCount,
      filteredCount: filtered.length,
      avgScore: filtered.length ? Number((sum / filtered.length).toFixed(2)) : 0,
      topScore: filtered[0]?.score ?? 0
    };
  }

  function runHeavy(iterations = 9000, primeLimit = 30000) {
    const buffer = Buffer.alloc(1024, 'cloudscale');
    let lastDigest = '';
    for (let i = 0; i < iterations; i++) {
      lastDigest = crypto.createHash('sha256').update(buffer).update(String(i)).digest('hex');
    }

    let primeCount = 0;
    for (let n = 2; n <= primeLimit; n++) {
      let isPrime = true;
      for (let d = 2; d * d <= n; d++) {
        if (n % d === 0) {
          isPrime = false;
          break;
        }
      }
      if (isPrime) primeCount++;
    }

    return {
      hashIterations: iterations,
      primeLimit,
      primesFound: primeCount,
      digestSample: lastDigest.slice(0, 12)
    };
  }

  function runBatch(chunks = 4, itemsPerChunk = 12000) {
    const buffer = Buffer.alloc(1024, 'batch-job');
    let totalProcessed = 0;
    let combinedChecksum = '';

    for (let c = 0; c < chunks; c++) {
      let checksum = 0;
      for (let i = 0; i < itemsPerChunk; i++) {
        checksum = (checksum + ((i * (c + 3)) % 997)) % 1000003;
      }
      for (let h = 0; h < 2500; h++) {
        combinedChecksum = crypto
          .createHash('sha256')
          .update(buffer)
          .update(checksum + ':' + h)
          .digest('hex');
      }
      totalProcessed += itemsPerChunk;
    }

    return {
      batchChunks: chunks,
      totalRecordsProcessed: totalProcessed,
      finalChecksum: combinedChecksum.slice(0, 12)
    };
  }

  parentPort.on('message', (task) => {
    const start = Date.now();
    try {
      let result;
      if (task.type === 'moderate') {
        result = runModerate(task.intensity || 20000);
      } else if (task.type === 'heavy') {
        result = runHeavy(task.iterations || 9000, task.primeLimit || 30000);
      } else if (task.type === 'batch') {
        result = runBatch(task.chunks || 4, task.itemsPerChunk || 12000);
      } else {
        result = { ok: true };
      }

      parentPort.postMessage({
        taskId: task.taskId,
        ok: true,
        durationMs: Date.now() - start,
        result
      });
    } catch (err) {
      parentPort.postMessage({
        taskId: task.taskId,
        ok: false,
        error: err.message
      });
    }
  });
`;

class WorkloadWorkerPool {
  constructor(size) {
    this.size = size;
    this.workers = [];
    this.idleWorkers = [];
    this.queue = [];
    this.pending = new Map();
    this.nextTaskId = 1;
    this.initialized = false;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    for (let i = 0; i < this.size; i++) {
      this.spawnWorker();
    }
  }

  spawnWorker() {
    const worker = new Worker(workerScript, { eval: true });
    worker.on('message', (msg) => {
      const resolver = this.pending.get(msg.taskId);
      this.pending.delete(msg.taskId);
      this.idleWorkers.push(worker);
      this.drainQueue();
      if (resolver) {
        if (msg.ok) resolver.resolve(msg);
        else resolver.reject(new Error(msg.error || 'Worker computation failed'));
      }
    });

    worker.on('error', (err) => {
      console.warn(`[WorkloadPool] Worker error: ${err.message}`);
      this.workers = this.workers.filter((w) => w !== worker);
      this.idleWorkers = this.idleWorkers.filter((w) => w !== worker);
      const replacement = this.spawnWorker();
      this.idleWorkers.push(replacement);
      this.drainQueue();
    });

    this.workers.push(worker);
    this.idleWorkers.push(worker);
    return worker;
  }

  drainQueue() {
    while (this.idleWorkers.length > 0 && this.queue.length > 0) {
      const worker = this.idleWorkers.pop();
      const job = this.queue.shift();
      this.pending.set(job.task.taskId, job.deferred);
      worker.postMessage(job.task);
    }
  }

  run(payload) {
    this.init();
    const taskId = this.nextTaskId++;
    const task = { ...payload, taskId };

    return new Promise((resolve, reject) => {
      this.queue.push({ task, deferred: { resolve, reject } });
      this.drainQueue();
    });
  }
}

const pool = new WorkloadWorkerPool(POOL_SIZE);

// Sample real OS CPU percentage every 2 seconds
let lastCpuSample = os.cpus();
let currentLocalCpuPercent = 2;

function sampleCpuTimes() {
  const cpus = os.cpus();
  let idleDiff = 0;
  let totalDiff = 0;

  for (let i = 0; i < cpus.length; i++) {
    const prev = lastCpuSample[i]?.times;
    const curr = cpus[i]?.times;
    if (!prev || !curr) continue;

    const prevTotal = prev.user + prev.nice + prev.sys + prev.idle + prev.irq;
    const currTotal = curr.user + curr.nice + curr.sys + curr.idle + curr.irq;

    totalDiff += currTotal - prevTotal;
    idleDiff += curr.idle - prev.idle;
  }

  lastCpuSample = cpus;
  if (totalDiff > 0) {
    const usage = ((totalDiff - idleDiff) / totalDiff) * 100;
    currentLocalCpuPercent = Math.max(0, Math.min(100, Math.round(usage)));
  }
}

setInterval(sampleCpuTimes, 2000).unref();

export function getLocalCpuPercent() {
  return currentLocalCpuPercent;
}

export async function executeNormalWorkload() {
  const start = Date.now();
  const sample = {
    status: 'ok',
    items: [
      { id: 1, service: 'ALB', status: 'active' },
      { id: 2, service: 'ASG', status: 'active' },
      { id: 3, service: 'CloudWatch', status: 'monitoring' }
    ]
  };
  return {
    operation: 'normal',
    cpuProfile: 'Low CPU',
    durationMs: Date.now() - start,
    result: { itemsReturned: sample.items.length }
  };
}

export async function executeModerateWorkload(intensity = 20000) {
  const bounded = Math.min(80000, Math.max(5000, Number(intensity) || 20000));
  const res = await pool.run({ type: 'moderate', intensity: bounded });
  return {
    operation: 'moderate',
    cpuProfile: 'Moderate CPU',
    durationMs: res.durationMs,
    result: res.result
  };
}

export async function executeHeavyWorkload(iterations = 9000, primeLimit = 30000) {
  const boundedIter = Math.min(40000, Math.max(1000, Number(iterations) || 9000));
  const boundedPrime = Math.min(80000, Math.max(5000, Number(primeLimit) || 30000));
  const res = await pool.run({ type: 'heavy', iterations: boundedIter, primeLimit: boundedPrime });
  return {
    operation: 'heavy',
    cpuProfile: 'High CPU',
    durationMs: res.durationMs,
    result: res.result
  };
}

export async function executeBatchWorkload(chunks = 4, itemsPerChunk = 12000) {
  const boundedChunks = Math.min(10, Math.max(1, Number(chunks) || 4));
  const boundedItems = Math.min(30000, Math.max(2000, Number(itemsPerChunk) || 12000));
  const res = await pool.run({ type: 'batch', chunks: boundedChunks, itemsPerChunk: boundedItems });
  return {
    operation: 'batch',
    cpuProfile: 'Sustained CPU',
    durationMs: res.durationMs,
    result: res.result
  };
}
