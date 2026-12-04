import React, { useState, useRef, useEffect } from 'react';
import {
  Activity,
  Cpu,
  Server,
  Gauge,
  AlertOctagon,
  Play,
  Square,
  Zap,
  Users,
  Clock,
  Layers,
  RotateCcw,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import { runWorkloadOperation, resetTelemetryApi } from '../services/api';

const WORKLOAD_OPTIONS = [
  {
    id: 'normal',
    label: 'Normal Webpage Request',
    cpuBadge: 'Low CPU',
    desc: 'Standard API & page fetch (~2-5ms)',
    color: 'text-emerald-600 dark:text-emerald-400'
  },
  {
    id: 'moderate',
    label: 'Data Processing Request',
    cpuBadge: 'Moderate CPU',
    desc: 'Filters, sorts & aggregates 20,000 telemetry records',
    color: 'text-sky-600 dark:text-sky-400'
  },
  {
    id: 'heavy',
    label: 'Large Computation Request',
    cpuBadge: 'High CPU',
    desc: 'SHA-256 hashing + prime sieve in worker threads',
    color: 'text-amber-600 dark:text-amber-400'
  },
  {
    id: 'batch',
    label: 'Batch Processing Task',
    cpuBadge: 'Sustained CPU',
    desc: 'Multi-stage batch job with continuous hashing',
    color: 'text-rose-600 dark:text-rose-400'
  },
  {
    id: 'mixed',
    label: 'Concurrent Mixed Workloads',
    cpuBadge: 'Multi-Tier',
    desc: 'Realistic blend across Normal, Moderate, Heavy & Batch',
    color: 'text-purple-600 dark:text-purple-400'
  }
];

export default function LoadSimulator({ metrics, refreshMetrics, triggerNotification }) {
  const [workloadType, setWorkloadType] = useState('heavy');
  const [concurrency, setConcurrency] = useState(50);
  const [customTargetUrl, setCustomTargetUrl] = useState('');
  const [continuousRunning, setContinuousRunning] = useState(false);
  const [burstRunning, setBurstRunning] = useState(false);

  const [simStats, setSimStats] = useState({
    activeUsers: 0,
    completedRequests: 0,
    failedRequests: 0,
    liveRps: 0,
    avgLatencyMs: 0,
    p95LatencyMs: 0,
    nodeDistribution: {},
    timeline: []
  });

  const continuousRef = useRef(false);
  const stateRef = useRef({
    activeUsers: 0,
    completedRequests: 0,
    failedRequests: 0,
    recentTimestamps: [],
    recentLatencies: [],
    nodeDistribution: {}
  });
  const metricsRef = useRef(metrics);

  useEffect(() => {
    metricsRef.current = metrics;
  }, [metrics]);

  useEffect(() => {
    return () => {
      continuousRef.current = false;
    };
  }, []);

  // Periodic UI & chart sampler (every 1s)
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const st = stateRef.current;
      st.recentTimestamps = st.recentTimestamps.filter((t) => now - t <= 3000);
      if (st.recentLatencies.length > 200) {
        st.recentLatencies = st.recentLatencies.slice(-200);
      }

      const liveRps = Number((st.recentTimestamps.length / 3).toFixed(1));
      let avgLat = 0;
      let p95Lat = 0;
      if (st.recentLatencies.length > 0) {
        const sorted = [...st.recentLatencies].sort((a, b) => a - b);
        avgLat = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
        p95Lat = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      }

      const summary = metricsRef.current?.summary;
      const point = {
        time: new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
        rps: liveRps || summary?.requestsPerSecond || 0,
        latency: avgLat || summary?.avgResponseTimeMs || 0,
        cpu: summary?.avgCpuPercent || 0,
        instances: summary?.totalInstances || 2
      };

      setSimStats((prev) => {
        const isSimulating = continuousRef.current || st.activeUsers > 0;
        const nextTimeline =
          isSimulating || prev.timeline.length < 15
            ? [...prev.timeline.slice(-29), point]
            : prev.timeline;

        return {
          activeUsers: st.activeUsers,
          completedRequests: st.completedRequests,
          failedRequests: st.failedRequests,
          liveRps,
          avgLatencyMs: avgLat,
          p95LatencyMs: p95Lat,
          nodeDistribution: { ...st.nodeDistribution },
          timeline: nextTimeline
        };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const executeSingleRequest = async (type, targetUrl) => {
    const st = stateRef.current;
    st.activeUsers += 1;
    try {
      const res = await runWorkloadOperation(type, targetUrl);
      st.completedRequests += 1;
      st.recentTimestamps.push(Date.now());
      st.recentLatencies.push(res.clientDurationMs);

      const nodeKey = res.handledBy?.instanceId || res.handledBy?.hostname || 'unknown-node';
      const az = res.handledBy?.az || res.handledBy?.availabilityZone || 'ap-southeast-2';
      if (!st.nodeDistribution[nodeKey]) {
        st.nodeDistribution[nodeKey] = { count: 0, az, hostname: res.handledBy?.hostname || nodeKey };
      }
      st.nodeDistribution[nodeKey].count += 1;
    } catch {
      st.failedRequests += 1;
      st.recentTimestamps.push(Date.now());
    } finally {
      st.activeUsers = Math.max(0, st.activeUsers - 1);
    }
  };

  // Run a one-time burst of N concurrent HTTP requests (10, 50, or 100)
  const runConcurrentBurst = async (count) => {
    if (burstRunning) return;
    setConcurrency(count);
    setBurstRunning(true);
    if (triggerNotification) {
      triggerNotification(`Load Simulator: Dispatching ${count} concurrent '${workloadType}' requests through ALB...`);
    }

    const batch = Array.from({ length: count }, () => executeSingleRequest(workloadType, customTargetUrl));
    await Promise.allSettled(batch);
    setBurstRunning(false);
    if (refreshMetrics) refreshMetrics();
  };

  // Start continuous worker loop maintaining N concurrent virtual users
  const startContinuousLoad = (targetConcurrency = concurrency) => {
    if (continuousRef.current) return;
    setConcurrency(targetConcurrency);
    continuousRef.current = true;
    setContinuousRunning(true);
    if (triggerNotification) {
      triggerNotification(`Continuous Load Test started with ${targetConcurrency} concurrent users (${workloadType} workload).`);
    }

    const activeType = workloadType;
    const activeTarget = customTargetUrl;

    const spawnVirtualUser = async () => {
      while (continuousRef.current) {
        await executeSingleRequest(activeType, activeTarget);
        // Tiny yield to keep browser UI responsive at 100 concurrency
        await new Promise((r) => setTimeout(r, 40));
      }
    };

    for (let i = 0; i < targetConcurrency; i++) {
      spawnVirtualUser();
    }
  };

  const stopContinuousLoad = () => {
    continuousRef.current = false;
    setContinuousRunning(false);
    if (triggerNotification) {
      triggerNotification('Continuous Load Test stopped. Monitoring cluster cooldown & scale-in...');
    }
    if (refreshMetrics) refreshMetrics();
  };

  const handleResetStats = async () => {
    stateRef.current = {
      activeUsers: stateRef.current.activeUsers,
      completedRequests: 0,
      failedRequests: 0,
      recentTimestamps: [],
      recentLatencies: [],
      nodeDistribution: {}
    };
    setSimStats((prev) => ({
      ...prev,
      completedRequests: 0,
      failedRequests: 0,
      liveRps: 0,
      avgLatencyMs: 0,
      p95LatencyMs: 0,
      nodeDistribution: {},
      timeline: []
    }));
    try {
      await resetTelemetryApi();
    } catch {
      // Ignore if offline
    }
    if (refreshMetrics) refreshMetrics();
  };

  const summary = metrics?.summary || {
    totalInstances: 2,
    healthyInstances: 2,
    avgCpuPercent: 18,
    requestsPerSecond: 0,
    requestsPerMinute: 0,
    concurrentRequests: 0,
    avgResponseTimeMs: 0,
    failedRequests: 0,
    desiredCapacity: 2,
    minCapacity: 2,
    maxCapacity: 6
  };

  const scalingEvents = metrics?.scalingEvents || [];
  const displayRps = continuousRunning || burstRunning ? simStats.liveRps : (summary.requestsPerSecond || simStats.liveRps);
  const displayLatency = simStats.avgLatencyMs || summary.avgResponseTimeMs || 0;
  const displayConcurrent = Math.max(simStats.activeUsers, summary.concurrentRequests || 0);
  const displayFailures = simStats.failedRequests + (summary.failedRequests || 0);

  const nodeEntries = Object.entries(simStats.nodeDistribution);
  const totalDistributed = nodeEntries.reduce((acc, [, v]) => acc + v.count, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-200 dark:border-slate-800/80 pb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs text-red-600 dark:text-cyan-400 bg-rose-50 dark:bg-cyan-500/10 px-2.5 py-1 rounded border border-rose-200 dark:border-cyan-500/20 font-semibold">
              Module 3 Experiment Engine
            </span>
            {continuousRunning && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 animate-pulse">
                <Activity className="w-3 h-3" />
                CONTINUOUS LOAD ACTIVE ({concurrency} USERS)
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            CloudScale Load Simulator
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Generate real stateless HTTP concurrent workloads across your ALB to trigger genuine CPU load & Auto Scaling
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={handleResetStats}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:border-slate-400 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Experiment
          </button>
        </div>
      </div>

      {/* Simulator Configuration & Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Workload Operation Selector */}
        <div className="lg:col-span-2 p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-red-600 dark:text-cyan-400" />
              1. Select Realistic Application Workload
            </h3>
            <span className="text-[11px] font-mono text-slate-400">Stateless HTTP (No Sticky Cookies)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {WORKLOAD_OPTIONS.map((opt) => {
              const selected = workloadType === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => !continuousRunning && setWorkloadType(opt.id)}
                  disabled={continuousRunning}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                    selected
                      ? 'border-red-500 dark:border-cyan-500 bg-rose-50/50 dark:bg-cyan-500/10 shadow-xs'
                      : 'border-gray-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-slate-950/60 hover:border-gray-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{opt.label}</span>
                  </div>
                  <span className={`inline-block text-[10px] font-mono font-bold mb-1.5 ${opt.color}`}>
                    {opt.cpuBadge}
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="pt-2">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Target Cluster URL (Leave blank to test current CloudScale origin, or paste AWS ALB DNS URL)
            </label>
            <input
              type="text"
              value={customTargetUrl}
              onChange={(e) => setCustomTargetUrl(e.target.value)}
              disabled={continuousRunning}
              placeholder="e.g. http://cloudscale-alb-xxxx.ap-southeast-2.elb.amazonaws.com"
              className="w-full bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-red-500 dark:focus:border-cyan-500"
            />
          </div>
        </div>

        {/* Right: Concurrency & Load Trigger Controls */}
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              2. Concurrency Burst & Continuous Load
            </h3>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
              Fire an immediate concurrent burst or lock continuous virtual users:
            </p>

            {/* 10 / 50 / 100 Concurrent Request Buttons */}
            <div className="grid grid-cols-3 gap-2.5 mb-4">
              {[10, 50, 100].map((num) => (
                <button
                  key={num}
                  onClick={() => {
                    setConcurrency(num);
                    if (!continuousRunning) runConcurrentBurst(num);
                  }}
                  disabled={burstRunning || continuousRunning}
                  className={`py-3 px-2 rounded-xl border font-mono text-xs font-bold transition-all cursor-pointer disabled:opacity-50 ${
                    concurrency === num
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      : 'border-gray-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
                  }`}
                >
                  <span className="block text-base">{num}</span>
                  <span className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                    Concurrent
                  </span>
                </button>
              ))}
            </div>

            <div className="text-xs font-mono bg-[#f8fafc] dark:bg-slate-950 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Selected Concurrency:</span>
                <span className="font-bold text-slate-900 dark:text-white">{concurrency} users</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Completed Requests:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">{simStats.completedRequests}</span>
              </div>
            </div>
          </div>

          {/* Continuous Load Test Action */}
          <div>
            {continuousRunning ? (
              <button
                onClick={stopContinuousLoad}
                className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-rose-600/25 cursor-pointer transition-all"
              >
                <Square className="w-4 h-4 fill-current" />
                Stop Continuous Load Test
              </button>
            ) : (
              <button
                onClick={() => startContinuousLoad(concurrency)}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white dark:bg-gradient-to-r dark:from-cyan-500 dark:to-blue-600 dark:text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Continuous Load Test ({concurrency} Concurrent)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 7 Required Live Experiment Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">Req / Sec</span>
            <Activity className="w-3.5 h-3.5 text-sky-500" />
          </div>
          <div className="text-xl font-mono font-bold text-sky-600 dark:text-sky-400">{displayRps}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">Live throughput</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">Concurrent</span>
            <Users className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <div className="text-xl font-mono font-bold text-indigo-600 dark:text-indigo-400">{displayConcurrent}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">Active requests</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">CPU Usage</span>
            <Cpu className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className={`text-xl font-mono font-bold ${summary.avgCpuPercent > 70 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
            {summary.avgCpuPercent}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Threshold: 70%</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">Resp Time</span>
            <Clock className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="text-xl font-mono font-bold text-amber-600 dark:text-amber-400">{displayLatency} ms</div>
          <div className="text-[10px] text-slate-400 mt-0.5">P95: {simStats.p95LatencyMs || summary.p95ResponseTimeMs || 0} ms</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">EC2 Nodes</span>
            <Server className="w-3.5 h-3.5 text-cyan-500" />
          </div>
          <div className="text-xl font-mono font-bold text-slate-900 dark:text-white">
            {summary.healthyInstances}/{summary.totalInstances}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Desired: {summary.desiredCapacity}</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">Scaling Evts</span>
            <Layers className="w-3.5 h-3.5 text-purple-500" />
          </div>
          <div className="text-xl font-mono font-bold text-purple-600 dark:text-purple-400">{scalingEvents.length}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">Recorded actions</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold">Failed Reqs</span>
            <AlertOctagon className={`w-3.5 h-3.5 ${displayFailures > 0 ? 'text-rose-500' : 'text-emerald-500'}`} />
          </div>
          <div className={`text-xl font-mono font-bold ${displayFailures > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {displayFailures}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">HTTP errors / drops</div>
        </div>
      </div>

      {/* Live Experiment Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-red-600 dark:text-cyan-400" />
            CPU Utilization (%) vs. Response Time (ms)
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-4">
            Observe response time stabilizing when new EC2 nodes scale out
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={simStats.timeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} tickLine={false} />
                <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                <Tooltip />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#dc2626" fill="#dc2626" fillOpacity={0.18} />
                <Area type="monotone" dataKey="latency" name="Avg Latency (ms)" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            Requests / Sec (RPS) & Active EC2 Instances
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-4">
            Real-time simulator throughput alongside cluster node count
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={simStats.timeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} tickLine={false} />
                <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                <Tooltip />
                <Area type="monotone" dataKey="rps" name="RPS" stroke="#0284c7" fill="#0284c7" fillOpacity={0.2} />
                <Area type="monotone" dataKey="instances" name="EC2 Instances" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom: ALB Load Distribution Proof & Live Scaling Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ALB Load Distribution Breakdown */}
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ALB Load Distribution Proof
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Exact count of simulator requests handled by each EC2 instance
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">{totalDistributed} total hits</span>
          </div>

          {nodeEntries.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              Trigger a 10, 50, or 100 concurrent request test above to verify live ALB round-robin distribution across nodes.
            </div>
          ) : (
            <div className="space-y-3">
              {nodeEntries.map(([nodeId, info]) => {
                const pct = totalDistributed > 0 ? Math.round((info.count / totalDistributed) * 100) : 0;
                return (
                  <div key={nodeId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {nodeId}{' '}
                        <span className="text-[10px] font-normal text-slate-500">({info.az})</span>
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {info.count} reqs ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Scaling Events Timeline */}
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
            <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            Live Auto-Scaling Events Timeline
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-4">
            ASG scaling triggers from AWS DescribeScalingActivities / Telemetry Engine
          </p>

          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {scalingEvents.length === 0 ? (
              <div className="text-xs text-slate-500 p-4 text-center">No scaling events recorded yet.</div>
            ) : (
              scalingEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="p-3 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-start gap-3"
                >
                  <div className="mt-0.5 shrink-0">
                    {evt.type === 'scale-out' ? (
                      <ArrowUpRight className="w-4 h-4 text-rose-500" />
                    ) : evt.type === 'scale-in' ? (
                      <ArrowDownRight className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-cyan-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {evt.description}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {new Date(evt.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {evt.cause}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
