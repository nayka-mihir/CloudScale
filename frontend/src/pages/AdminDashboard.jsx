import React, { useState } from 'react';
import { 
  Server, 
  Activity, 
  Cpu, 
  Layers, 
  ArrowUpRight, 
  ArrowDownRight, 
  Flame, 
  Square, 
  ShieldCheck, 
  AlertTriangle,
  RefreshCw,
  Plus,
  Minus,
  LogOut,
  UserCheck,
  Zap,
  Clock,
  Users,
  AlertOctagon,
  CheckCircle2,
  HardDrive,
  MemoryStick,
  Network,
  ShieldAlert,
  RotateCcw,
  Globe2
} from 'lucide-react';
import { 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area 
} from 'recharts';
import { 
  scaleIncrease, 
  scaleDecrease, 
  startLoadTest, 
  stopLoadTest,
  simulateInstanceFailureApi,
  simulateAppFailureApi,
  simulateAzFailureApi,
  restoreClusterHealthApi
} from '../services/api';

export default function AdminDashboard({ metrics, refreshMetrics, triggerNotification, adminUser, onLogout, onOpenSimulator }) {
  const [actionLoading, setActionLoading] = useState(false);
  const [eventFilter, setEventFilter] = useState('all');

  const summary = metrics?.summary || {
    totalInstances: 2,
    currentCapacity: 2,
    healthyInstances: 2,
    availabilityStatus: 'Healthy',
    availabilityPercent: 100,
    avgCpuPercent: 18,
    cpuStatus: 'NORMAL',
    memory: { totalMb: 1024, usedMb: 320, freeMb: 704, usedPercent: 31 },
    disk: { totalGb: 30, usedGb: 7.2, freeGb: 22.8, usedPercent: 24 },
    network: { inboundKBps: 0, outboundKBps: 0, totalTrafficKBps: 0, source: 'Telemetry' },
    requestsPerMinute: 0,
    requestsPerSecond: 0,
    concurrentRequests: 0,
    avgResponseTimeMs: 0,
    p95ResponseTimeMs: 0,
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    successRatePercent: 100,
    statusCodeBuckets: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 },
    statusCodes: {},
    desiredCapacity: 2,
    minCapacity: 2,
    maxCapacity: 6,
    totalScalingEvents: 0,
    scaleOutEventsCount: 0,
    scaleInEventsCount: 0,
    loadTestActive: false
  };

  const scalingEvents = metrics?.scalingEvents || [];
  const recoveryTimeline = metrics?.recoveryTimeline || [];
  const azSummary = summary.azSummary || {
    'ap-southeast-2a': { total: 1, healthy: 1, unhealthy: 0 },
    'ap-southeast-2b': { total: 1, healthy: 1, unhealthy: 0 }
  };
  const filteredEvents = scalingEvents.filter((evt) => eventFilter === 'all' || evt.type === eventFilter);
  const statusBuckets = summary.statusCodeBuckets || { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  const exactStatusCodes = Object.entries(summary.statusCodes || {});

  const instances = metrics?.instances || [
    { id: 'i-07fc1d8338766d3b5', az: 'ap-southeast-2a', state: 'running', health: 'healthy', cpu: 40, launchTime: new Date().toISOString() },
    { id: 'i-0ebf45aadfd8cc5b6', az: 'ap-southeast-2b', state: 'running', health: 'healthy', cpu: 44, launchTime: new Date().toISOString() }
  ];

  const history = metrics?.history || [];

  const handleCapacityChange = async (action) => {
    setActionLoading(true);
    try {
      const res = action === 'increase' ? await scaleIncrease() : await scaleDecrease();
      triggerNotification(res.message || `Capacity action ${action} executed successfully`);
      refreshMetrics();
    } catch (err) {
      triggerNotification(err.response?.data?.error || `Failed to ${action} capacity`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleLoadTest = async () => {
    setActionLoading(true);
    try {
      if (summary.loadTestActive) {
        const res = await stopLoadTest();
        triggerNotification(res.message);
      } else {
        const res = await startLoadTest();
        triggerNotification(res.message);
      }
      refreshMetrics();
    } catch (err) {
      triggerNotification('Could not toggle load test');
    } finally {
      setActionLoading(false);
    }
  };

  const handleChaosAction = async (actionFn, label) => {
    setActionLoading(true);
    try {
      const res = await actionFn();
      triggerNotification(res.message || `${label} executed`);
      refreshMetrics();
    } catch (err) {
      triggerNotification(err.response?.data?.error || `Failed to run ${label}`);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header & Sub-domain banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-200 dark:border-slate-800/80 pb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-2.5 py-1 rounded border border-indigo-200 dark:border-indigo-500/20 font-medium">
              admin.cloudscale.com
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">Control Plane v1.0</span>

            {/* Authenticated Admin Pill */}
            {adminUser && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <UserCheck className="w-3 h-3" />
                <span>{adminUser.username}</span>
                <span className="text-slate-400">({adminUser.role || 'Admin'})</span>
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            Infrastructure Overview
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Real-time AWS Auto Scaling Group, Application Load Balancer & CloudWatch Metrics
          </p>
        </div>

        {/* Action Controls Header */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => handleCapacityChange('increase')}
            disabled={actionLoading || summary.desiredCapacity >= summary.maxCapacity}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:border-red-500 dark:hover:border-cyan-500 text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 shadow-xs"
            title="Increase Desired Capacity (+1)"
          >
            <Plus className="w-3.5 h-3.5 text-red-600 dark:text-cyan-400" />
            Increase Capacity
          </button>

          <button
            onClick={() => handleCapacityChange('decrease')}
            disabled={actionLoading || summary.desiredCapacity <= summary.minCapacity}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:border-rose-500 text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 shadow-xs"
            title="Decrease Desired Capacity (-1)"
          >
            <Minus className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
            Decrease Capacity
          </button>

          <button
            onClick={handleToggleLoadTest}
            disabled={actionLoading}
            className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-md ${
              summary.loadTestActive
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30 animate-pulse'
                : 'bg-red-600 hover:bg-red-700 text-white dark:bg-gradient-to-r dark:from-amber-500 dark:to-orange-600 dark:text-slate-950'
            }`}
          >
            {summary.loadTestActive ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Load Test
              </>
            ) : (
              <>
                <Flame className="w-4 h-4 fill-current" />
                Start Load Test
              </>
            )}
          </button>

          {onOpenSimulator && (
            <button
              onClick={onOpenSimulator}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
              title="Open CloudScale Concurrent HTTP Load Simulator"
            >
              <Zap className="w-3.5 h-3.5" />
              Load Simulator
            </button>
          )}

          <button
            onClick={refreshMetrics}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shadow-xs"
            title="Refresh Telemetry"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          {onLogout && (
            <button
              onClick={onLogout}
              className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-gray-700 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 border border-gray-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
              title="Lock Admin Session and Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock / Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Load Test Alert Banner */}
      {summary.loadTestActive && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4 text-amber-300 animate-pulse">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="text-xs sm:text-sm">
              <span className="font-bold">Synthetic Stress Test in Progress:</span> High CPU load active. CloudWatch alarm threshold &gt;70% reached. Evaluating ASG scale-out trigger.
            </div>
          </div>
          <span className="font-mono text-xs px-2.5 py-1 bg-amber-500/20 rounded font-semibold">
            STATUS: EVALUATING
          </span>
        </div>
      )}

      {/* CLOUDSCALE MONITORING STATUS BANNER */}
      <div className="p-5 rounded-2xl bg-slate-900 text-slate-100 border border-slate-800 shadow-lg font-mono">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
          <span className="text-xs font-bold tracking-widest text-cyan-400">CLOUDSCALE MONITORING CONTROL PLANE</span>
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
            summary.availabilityStatus === 'Healthy'
              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
              : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
          }`}>
            Availability: {summary.availabilityStatus || 'Healthy'} ({summary.availabilityPercent ?? 100}%)
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 text-[10px] mb-1">ACTIVE INSTANCES / DESIRED</div>
            <div className="text-base font-bold text-white">
              {summary.totalInstances} <span className="text-slate-500">/</span> {summary.desiredCapacity} Desired
            </div>
          </div>
          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 text-[10px] mb-1">CPU UTILIZATION / STATUS</div>
            <div className="text-base font-bold flex items-center gap-2">
              <span className={summary.avgCpuPercent > 70 ? 'text-rose-400' : 'text-cyan-400'}>
                {summary.avgCpuPercent}%
              </span>
              <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                summary.cpuStatus === 'CRITICAL' || summary.cpuStatus === 'HIGH'
                  ? 'bg-rose-500/20 text-rose-400'
                  : summary.cpuStatus === 'ELEVATED'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-emerald-500/20 text-emerald-400'
              }`}>
                {summary.cpuStatus || 'NORMAL'}
              </span>
            </div>
          </div>
          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 text-[10px] mb-1">REQUESTS/SEC &amp; RESPONSE</div>
            <div className="text-base font-bold text-sky-400">
              {summary.requestsPerSecond || 0} RPS <span className="text-slate-500">|</span> {summary.avgResponseTimeMs || 0}ms
            </div>
          </div>
          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 text-[10px] mb-1">FAILED REQUESTS &amp; SUCCESS</div>
            <div className="text-base font-bold">
              <span className={(summary.failedRequests || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                {summary.failedRequests || 0} Failed
              </span>
              <span className="text-slate-500"> | </span>
              <span className="text-emerald-400">{summary.successRatePercent ?? 100}% OK</span>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: INFRASTRUCTURE MONITORING */}
      <div className="space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <Server className="w-4 h-4 text-red-600 dark:text-cyan-400" />
          Infrastructure Telemetry (EC2 Compute, Memory, Disk &amp; Network)
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">EC2 Count</span>
              <Server className="w-4 h-4 text-red-600 dark:text-cyan-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{summary.totalInstances}</div>
            <div className="text-[10px] text-slate-400 mt-1">Active nodes</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">EC2 Health</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {summary.healthyInstances}/{summary.totalInstances}
            </div>
            <div className="text-[10px] text-slate-400 mt-1">ALB target checks</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">CPU Usage</span>
              <Cpu className="w-4 h-4 text-rose-500" />
            </div>
            <div className={`text-2xl font-mono font-bold ${summary.avgCpuPercent > 70 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {summary.avgCpuPercent}%
            </div>
            <div className="text-[10px] text-slate-400 mt-1">Status: {summary.cpuStatus || 'NORMAL'}</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Memory</span>
              <MemoryStick className="w-4 h-4 text-indigo-500" />
            </div>
            <div className="text-2xl font-mono font-bold text-indigo-600 dark:text-indigo-400">
              {summary.memory?.usedPercent ?? 0}%
            </div>
            <div className="text-[10px] text-slate-400 mt-1">
              {summary.memory?.usedMb ?? 0} / {summary.memory?.totalMb ?? 0} MB
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Disk Usage</span>
              <HardDrive className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-mono font-bold text-amber-600 dark:text-amber-400">
              {summary.disk?.usedPercent ?? 0}%
            </div>
            <div className="text-[10px] text-slate-400 mt-1">
              {summary.disk?.usedGb ?? 0} / {summary.disk?.totalGb ?? 0} GB
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Network</span>
              <Network className="w-4 h-4 text-sky-500" />
            </div>
            <div className="text-xl font-mono font-bold text-sky-600 dark:text-sky-400">
              {summary.network?.totalTrafficKBps ?? 0} KB/s
            </div>
            <div className="text-[10px] text-slate-400 mt-1">
              In {summary.network?.inboundKBps ?? 0} / Out {summary.network?.outboundKBps ?? 0}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: APPLICATION MONITORING */}
      <div className="space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          Application Telemetry (Requests, Status Codes &amp; Latency)
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Total Reqs</span>
              <Activity className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-xl font-mono font-bold text-slate-900 dark:text-white">
              {summary.totalRequests ?? 0}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{summary.requestsPerMinute || 0} req/min</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Successful</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-xl font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {summary.successfulRequests ?? 0}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{summary.successRatePercent ?? 100}% success</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Failed Reqs</span>
              <AlertOctagon className={`w-4 h-4 ${(summary.failedRequests || 0) > 0 ? 'text-rose-500' : 'text-emerald-500'}`} />
            </div>
            <div className={`text-xl font-mono font-bold ${(summary.failedRequests || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {summary.failedRequests || 0}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">4xx / 5xx responses</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Req / Sec</span>
              <Zap className="w-4 h-4 text-sky-500" />
            </div>
            <div className="text-xl font-mono font-bold text-sky-600 dark:text-sky-400">
              {summary.requestsPerSecond || 0}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">Live throughput (RPS)</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Response Time</span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-xl font-mono font-bold text-amber-600 dark:text-amber-400">
              {summary.avgResponseTimeMs || 0} ms
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">P95: {summary.p95ResponseTimeMs || 0} ms</div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-[11px] uppercase tracking-wider font-semibold">Concurrent</span>
              <Users className="w-4 h-4 text-indigo-500" />
            </div>
            <div className="text-xl font-mono font-bold text-indigo-600 dark:text-indigo-400">
              {summary.concurrentRequests || 0}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">In-flight connections</div>
          </div>
        </div>

        {/* HTTP Status Codes Distribution */}
        <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">HTTP Status Code Breakdown</div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold">
              2xx: {statusBuckets['2xx'] || 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/20 text-sky-600 dark:text-sky-400 font-bold">
              3xx: {statusBuckets['3xx'] || 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 font-bold">
              4xx: {statusBuckets['4xx'] || 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-bold">
              5xx: {statusBuckets['5xx'] || 0}
            </span>
            {exactStatusCodes.map(([code, count]) => (
              <span
                key={code}
                className="px-2 py-1 rounded-lg bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 text-[11px]"
              >
                HTTP {code}: <strong>{count}</strong>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 3: AUTO SCALING METRICS */}
      <div className="space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          Auto Scaling Capacity &amp; Event Counters
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Current</span>
            <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{summary.currentCapacity ?? summary.totalInstances}</div>
            <span className="text-[10px] text-slate-400">Running capacity</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Desired</span>
            <div className="text-2xl font-mono font-bold text-purple-600 dark:text-purple-400">{summary.desiredCapacity}</div>
            <span className="text-[10px] text-slate-400">Target capacity</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Minimum</span>
            <div className="text-2xl font-mono font-bold text-slate-700 dark:text-slate-300">{summary.minCapacity}</div>
            <span className="text-[10px] text-slate-400">Floor bound</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Maximum</span>
            <div className="text-2xl font-mono font-bold text-slate-700 dark:text-slate-300">{summary.maxCapacity}</div>
            <span className="text-[10px] text-slate-400">Ceiling bound</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Scaling Evts</span>
            <div className="text-2xl font-mono font-bold text-indigo-600 dark:text-cyan-400">{summary.totalScalingEvents ?? scalingEvents.length}</div>
            <span className="text-[10px] text-slate-400">Total activities</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Scale-Out</span>
            <div className="text-2xl font-mono font-bold text-rose-600 dark:text-rose-400">+{summary.scaleOutEventsCount ?? 0}</div>
            <span className="text-[10px] text-slate-400">Instances added</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 dark:bg-slate-900/80 dark:border-slate-800">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 block mb-1">Scale-In</span>
            <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">-{summary.scaleInEventsCount ?? 0}</div>
            <span className="text-[10px] text-slate-400">Instances removed</span>
          </div>
        </div>
      </div>

      {/* Real-time Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* CPU Chart */}
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-red-600 dark:text-cyan-400" />
                Aggregated CPU Utilization (%)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Target threshold: 70% (Scale-Out) / 30% (Scale-In)</p>
            </div>
            <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-red-600 dark:text-cyan-400">
              {summary.avgCpuPercent}%
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#dc2626" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#dc2626" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                />
                <Area type="monotone" dataKey="cpu" stroke="#dc2626" strokeWidth={2} fillOpacity={1} fill="url(#cpuGradient)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Memory, Disk & Network Chart */}
        <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Network className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Memory (%), Disk (%) &amp; Network Traffic (KB/s)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Real-time host &amp; CloudWatch infrastructure telemetry</p>
            </div>
            <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-sky-600 dark:text-sky-400">
              {summary.network?.totalTrafficKBps ?? 0} KB/s
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                />
                <Area type="monotone" dataKey="memory" name="Memory %" stroke="#6366f1" fill="#6366f1" fillOpacity={0.18} />
                <Area type="monotone" dataKey="disk" name="Disk %" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} />
                <Area type="monotone" dataKey="networkKBps" name="Network KB/s" stroke="#0284c7" fill="#0284c7" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Application Throughput Chart */}
      <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              ALB Request Rate (req/min) &amp; Response Latency (ms)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Application throughput routed via ALB listeners</p>
          </div>
          <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-indigo-600 dark:text-indigo-400">
            {summary.requestsPerMinute} req/min ({summary.requestsPerSecond || 0} RPS)
          </span>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" className="dark:stroke-slate-800" />
              <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
              <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
              />
              <Area type="monotone" dataKey="requests" name="Req / Min" stroke="#6366f1" strokeWidth={2} fillOpacity={0.2} fill="#6366f1" />
              <Area type="monotone" dataKey="responseTimeMs" name="Avg Response (ms)" stroke="#f59e0b" strokeWidth={2} fillOpacity={0.15} fill="#f59e0b" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* EC2 Instances Inventory Table */}
      <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Server className="w-4 h-4 text-red-600 dark:text-cyan-400" />
              Target Group Instance Health
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Current compute instances attached to ALB Target Group</p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {instances.length} Active Nodes
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-gray-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="pb-3 font-medium">Instance ID</th>
                <th className="pb-3 font-medium">Availability Zone</th>
                <th className="pb-3 font-medium">State</th>
                <th className="pb-3 font-medium">Target Health</th>
                <th className="pb-3 font-medium">CPU</th>
                <th className="pb-3 font-medium">Memory</th>
                <th className="pb-3 font-medium">Disk</th>
                <th className="pb-3 font-medium">Launch Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-slate-800/60">
              {instances.map((inst) => (
                <tr key={inst.id} className="hover:bg-gray-50 dark:hover:bg-slate-900/40 transition-colors">
                  <td className="py-3 text-red-600 dark:text-cyan-400 font-semibold">{inst.id}</td>
                  <td className="py-3 text-slate-700 dark:text-slate-300">
                    <span className="px-2 py-0.5 rounded bg-[#f8fafc] dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      {inst.az}
                    </span>
                  </td>
                  <td className={`py-3 flex items-center gap-1.5 ${
                    inst.state === 'running' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${inst.state === 'running' ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'}`}></span>
                    <span className="capitalize">{inst.state}</span>
                  </td>
                  <td className="py-3">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                      inst.health === 'healthy'
                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400'
                    }`}>
                      {inst.health}
                    </span>
                  </td>
                  <td className="py-3 text-slate-800 dark:text-slate-200">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-gray-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div 
                          className={`h-full ${inst.cpu > 70 ? 'bg-rose-500' : 'bg-cyan-500'}`} 
                          style={{ width: `${Math.min(100, inst.cpu)}%` }}
                        ></div>
                      </div>
                      <span>{inst.cpu}%</span>
                    </div>
                  </td>
                  <td className="py-3 text-slate-700 dark:text-slate-300">
                    {inst.memoryPercent ?? summary.memory?.usedPercent ?? 0}%
                  </td>
                  <td className="py-3 text-slate-700 dark:text-slate-300">
                    {inst.diskPercent ?? summary.disk?.usedPercent ?? 0}%
                  </td>
                  <td className="py-3 text-slate-500">
                    {new Date(inst.launchTime).toLocaleTimeString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Scaling Rules Quick Reference */}
      <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
          <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          Configured Auto Scaling Policies
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
          <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 block mb-1 font-semibold">Scale-Out Policy</span>
            <span className="text-red-600 dark:text-rose-400 font-bold">CPU &gt; 70%</span>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] mt-1">Action: +1 Instance | 300s cooldown</span>
          </div>

          <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 block mb-1 font-semibold">Scale-In Policy</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">CPU &lt; 30%</span>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] mt-1">Action: -1 Instance | 300s cooldown</span>
          </div>

          <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 block mb-1 font-semibold">Capacity Bounds</span>
            <span className="text-indigo-600 dark:text-cyan-400 font-bold">Min: 2 | Desired: {summary.desiredCapacity} | Max: 6</span>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] mt-1">Enforces high availability across 2 AZs</span>
          </div>
        </div>
      </div>

      {/* Live Auto-Scaling Events Timeline */}
      <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 transition-all">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-red-600 dark:text-cyan-400" />
              EC2 Instance Scaling History
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Live scale-out &amp; scale-in triggers from ASG activity history
            </p>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            {[
              { id: 'all', label: `All (${scalingEvents.length})` },
              { id: 'scale-out', label: `Scale-Out (${summary.scaleOutEventsCount ?? 0})` },
              { id: 'scale-in', label: `Scale-In (${summary.scaleInEventsCount ?? 0})` }
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setEventFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer transition-all ${
                  eventFilter === f.id
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-500 dark:text-slate-950 dark:border-cyan-500 font-bold'
                    : 'bg-[#f8fafc] dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
          {filteredEvents.length === 0 ? (
            <div className="text-xs text-slate-500 p-4 text-center">No scaling events matching this filter.</div>
          ) : (
            filteredEvents.map((evt) => (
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
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{evt.description}</span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{evt.cause}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* SECTION 4: SELF-HEALING INFRASTRUCTURE & MULTI-AZ RESILIENCE (MODULE 5) */}
      <div className="p-6 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-200 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-amber-400" />
              Self-Healing Infrastructure &amp; Failure Testing (Chaos Resilience)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Inject controlled EC2, Application (503), or Availability Zone failures to verify automated ALB traffic rerouting &amp; ASG recovery
            </p>
          </div>
          <button
            onClick={() => handleChaosAction(() => restoreClusterHealthApi(), 'Restore Healthy Fleet')}
            disabled={actionLoading}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore Healthy Fleet
          </button>
        </div>

        {/* Failure Test Buttons (Scenarios A, B, C) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">Scenario A — EC2 Instance Failure</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Fails/terminates one EC2 instance. ASG detects unhealthy count and launches a replacement node automatically.
              </p>
            </div>
            <button
              onClick={() => handleChaosAction(() => simulateInstanceFailureApi(), 'Scenario A: EC2 Failure')}
              disabled={actionLoading}
              className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Simulate EC2 Failure
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">Scenario B — Application Health (503)</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Poisons <code className="font-mono">/api/health</code> with HTTP 503 on one node. ALB stops routing traffic to it &amp; ASG replaces it.
              </p>
            </div>
            <button
              onClick={() => handleChaosAction(() => simulateAppFailureApi(), 'Scenario B: App Health 503')}
              disabled={actionLoading}
              className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Simulate App Failure (503)
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">Scenario C — Availability Zone Outage</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Impair all nodes in <code className="font-mono">ap-southeast-2a</code>. Traffic continues with zero downtime via <code className="font-mono">2b</code>.
              </p>
            </div>
            <button
              onClick={() => handleChaosAction(() => simulateAzFailureApi('ap-southeast-2a'), 'Scenario C: AZ-2a Outage')}
              disabled={actionLoading}
              className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Simulate AZ-2a Failure
            </button>
          </div>
        </div>

        {/* Multi-AZ Resilience Split & Self-Healing Recovery Timeline */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Scenario C: Multi-AZ Status */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Globe2 className="w-3.5 h-3.5 text-cyan-500" />
              Availability Zone Resilience Breakdown
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
              {Object.entries(azSummary).map(([azName, stats]) => {
                const isDegraded = stats.unhealthy > 0 || stats.healthy === 0;
                return (
                  <div
                    key={azName}
                    className={`p-3.5 rounded-xl border ${
                      isDegraded
                        ? 'bg-rose-500/5 border-rose-500/30'
                        : 'bg-[#f8fafc] dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-slate-900 dark:text-white">{azName}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                        stats.healthy > 0
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      }`}>
                        {stats.healthy > 0 ? 'SERVING' : 'FAILED OVER'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Healthy: <strong className="text-emerald-600 dark:text-emerald-400">{stats.healthy}</strong> | Unhealthy:{' '}
                      <strong className={stats.unhealthy > 0 ? 'text-rose-500' : 'text-slate-400'}>{stats.unhealthy}</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recovery Timeline */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              Self-Healing Recovery Log
            </h4>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {recoveryTimeline.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
                  No failure drills triggered yet. Use Scenario A, B, or C above to test automated self-healing.
                </div>
              ) : (
                recoveryTimeline.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#f8fafc] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {item.scenario} ·{' '}
                        <span className={
                          item.status === 'recovered'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.status === 'failed'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }>
                          {item.stage}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
