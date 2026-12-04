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
  Area,
  ReferenceArea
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

const SIDEBAR_SECTIONS = [
  { id: 'overview', label: 'Overview', symbol: '◎' },
  { id: 'compute', label: 'Compute', symbol: '▤' },
  { id: 'traffic', label: 'Traffic', symbol: '⇄' },
  { id: 'scaling', label: 'Scaling', symbol: '⤢' },
  { id: 'chaos', label: 'Chaos Lab', symbol: '⚡' }
];

const OVERVIEW_METRIC_TABS = {
  cpu: {
    label: 'CPU',
    dataKey: 'cpu',
    color: '#4f46e5',
    darkColor: '#818cf8',
    unit: '%',
    domain: [0, 100],
    targetZone: [30, 70]
  },
  memory: {
    label: 'Memory',
    dataKey: 'memory',
    color: '#ea580c',
    darkColor: '#f59e0b',
    unit: '%',
    domain: [0, 100]
  },
  network: {
    label: 'Network',
    dataKey: 'networkKBps',
    color: '#0284c7',
    darkColor: '#38bdf8',
    unit: ' KB/s'
  },
  latency: {
    label: 'Latency',
    dataKey: 'responseTimeMs',
    color: '#e11d48',
    darkColor: '#fb5877',
    unit: ' ms'
  }
};

export default function AdminDashboard({ metrics, refreshMetrics, triggerNotification, adminUser, onLogout, onOpenSimulator }) {
  const [actionLoading, setActionLoading] = useState(false);
  const [eventFilter, setEventFilter] = useState('all');
  const [activeSection, setActiveSection] = useState('overview');
  const [overviewMetricTab, setOverviewMetricTab] = useState('cpu');
  const [selectedNodeId, setSelectedNodeId] = useState(null);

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
  const selectedNode = instances.find((i) => i.id === selectedNodeId) || null;

  // Unified live feed for Overview "Live events" card (newest first)
  const liveFeedEvents = [
    ...recoveryTimeline.map((r) => ({
      id: r.id,
      time: r.timestamp,
      text: `${r.scenario}: ${r.message}`,
      tone: r.status === 'failed' ? 'bad' : r.status === 'recovered' ? 'ok' : 'wa'
    })),
    ...scalingEvents.map((s) => ({
      id: s.id,
      time: s.timestamp,
      text: `${s.description} — ${s.cause}`,
      tone: s.type === 'scale-out' ? 'sc' : s.type === 'scale-in' ? 'ok' : 'ok'
    }))
  ]
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    .slice(0, 20);

  const activeMetricCfg = OVERVIEW_METRIC_TABS[overviewMetricTab] || OVERVIEW_METRIC_TABS.cpu;
  const activeMetricValue =
    overviewMetricTab === 'cpu'
      ? `${summary.avgCpuPercent ?? 0}%`
      : overviewMetricTab === 'memory'
        ? `${summary.memory?.usedPercent ?? 0}%`
        : overviewMetricTab === 'network'
          ? `${summary.network?.totalTrafficKBps ?? 0} KB/s`
          : `${summary.avgResponseTimeMs ?? 0} ms`;

  // Topology coordinates grouped by AZ (ap-southeast-2a vs ap-southeast-2b)
  const azANodes = instances.filter((i) => i.az === 'ap-southeast-2a');
  const azBNodes = instances.filter((i) => i.az !== 'ap-southeast-2a');
  const maxAzRows = Math.max(2, azANodes.length, azBNodes.length);
  const azBoxHeight = Math.max(214, 46 + maxAzRows * 62);
  const svgHeight = azBoxHeight + 106;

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
    <div className="min-h-[calc(100vh-4rem)] grid grid-cols-1 md:grid-cols-[78px_1fr]">
      {/* Exact HTML Sidebar Rail: 78px wide on desktop (62px bottom bar on mobile) */}
      <aside
        aria-label="Admin Dashboard Navigation"
        className="order-2 md:order-1 fixed bottom-0 inset-x-0 h-[62px] z-40 md:static md:h-auto md:w-[78px] md:min-h-full border-t md:border-t-0 md:border-r border-[#e5e9f0] dark:border-[#1f2b40] bg-white dark:bg-[#0f1626] flex flex-row md:flex-col justify-around md:justify-start items-center gap-[6px] p-[2px] md:py-[12px] md:px-[8px]"
      >
        <div className="hidden md:block text-[22px] leading-none mb-[10px] select-none" aria-hidden="true">
          ☁️
        </div>

        {SIDEBAR_SECTIONS.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveSection(item.id)}
              className={`cursor-pointer flex flex-col items-center justify-center gap-[2px] w-[62px] py-[8px] px-0 rounded-[12px] text-[10px] font-medium transition-colors ${
                isActive
                  ? 'bg-[#f1f4f9] dark:bg-[#162033] text-[#0f172a] dark:text-[#e8eef8] shadow-[inset_2px_0_0_#4f46e5] dark:shadow-[inset_2px_0_0_#818cf8]'
                  : 'text-[#64748b] dark:text-[#8190a8] hover:text-[#0f172a] dark:hover:text-[#e8eef8]'
              }`}
            >
              <i className="not-italic text-[18px] leading-none">{item.symbol}</i>
              <span>{item.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Main Section Content */}
      <div className="order-1 md:order-2 min-w-0 pb-20 md:pb-8">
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

      {/* OVERVIEW TAB: EXACT HTML LAYOUT (Banner + Live Topology & Live Events + 4-Tab Chart) */}
      {activeSection === 'overview' && (
      <div className="space-y-4">
        {/* Top Control Plane Banner */}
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

        {/* Middle Row: 1.5fr Live Topology + 1fr Live Events */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-4">
          {/* Left: Live topology · click a node */}
          <section className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Live topology · click a node</span>
            </div>

            <div className="flex-1 min-h-[260px]">
              <svg viewBox={`0 0 560 ${svgHeight}`} preserveAspectRatio="xMidYMid meet" className="w-full h-full max-h-[340px]">
                {/* Availability Zone Dashed Containers */}
                {[
                  { azName: 'ap-southeast-2a', x: 20, list: azANodes },
                  { azName: 'ap-southeast-2b', x: 300, list: azBNodes }
                ].map(({ azName, x, list }) => {
                  const healthyInAz = list.filter((i) => i.health === 'healthy' && i.state === 'running').length;
                  const azStatus =
                    list.length === 0 || healthyInAz === 0
                      ? { label: 'DOWN', color: '#e11d48' }
                      : healthyInAz < list.length
                        ? { label: 'DEGRADED', color: '#ea580c' }
                        : { label: 'SERVING', color: '#059669' };

                  return (
                    <g key={azName}>
                      <rect
                        x={x}
                        y={96}
                        width={240}
                        height={azBoxHeight}
                        rx={14}
                        className="fill-slate-100/70 dark:fill-slate-800/40 stroke-slate-300 dark:stroke-slate-700"
                        strokeDasharray="4 4"
                      />
                      <text x={x + 14} y={116} className="fill-slate-500 dark:fill-slate-400 font-mono text-[11px]">
                        {azName}
                      </text>
                      <text
                        x={x + 226}
                        y={116}
                        textAnchor="end"
                        style={{ fill: azStatus.color }}
                        className="font-mono text-[11px] font-semibold"
                      >
                        {azStatus.label}
                      </text>
                    </g>
                  );
                })}

                {/* Flow Paths from ALB to Nodes */}
                {instances.map((inst) => {
                  const isAzA = inst.az === 'ap-southeast-2a';
                  const azList = isAzA ? azANodes : azBNodes;
                  const idx = azList.indexOf(inst);
                  const cx = isAzA ? 140 : 420;
                  const ny = 128 + idx * 62;
                  const isHealthy = inst.health === 'healthy' && inst.state === 'running';
                  const isPending = String(inst.lifecycleState || '').toLowerCase().includes('pending') || inst.state === 'pending';
                  const strokeColor = isPending ? '#f59e0b' : isHealthy ? '#10b981' : '#f43f5e';
                  const d =
                    idx === 0
                      ? `M280 62 C280 100 ${cx} 90 ${cx} ${ny}`
                      : `M${cx} ${ny - 16} V${ny}`;

                  return (
                    <path
                      key={`flow-${inst.id}`}
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth="2"
                      className={isHealthy ? 'topo-flow-active opacity-90' : 'opacity-40'}
                    />
                  );
                })}

                {/* Top ALB Box */}
                <g>
                  <rect
                    x={215}
                    y={14}
                    width={130}
                    height={48}
                    rx={12}
                    className="fill-white dark:fill-slate-900 stroke-indigo-500 dark:stroke-indigo-400"
                    strokeWidth="1.5"
                  />
                  <text x={280} y={34} textAnchor="middle" className="fill-slate-900 dark:fill-white font-mono text-[11px] font-bold">
                    ALB
                  </text>
                  <text x={280} y={51} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 font-mono text-[11px]">
                    {summary.requestsPerSecond || 0} rps
                  </text>
                </g>

                {/* Clickable EC2 Node Boxes */}
                {instances.map((inst) => {
                  const isAzA = inst.az === 'ap-southeast-2a';
                  const azList = isAzA ? azANodes : azBNodes;
                  const idx = azList.indexOf(inst);
                  const cx = isAzA ? 140 : 420;
                  const ny = 128 + idx * 62;
                  const isHealthy = inst.health === 'healthy' && inst.state === 'running';
                  const isPending = String(inst.lifecycleState || '').toLowerCase().includes('pending') || inst.state === 'pending';
                  const isDead = inst.state === 'stopped' || inst.state === 'terminated';
                  const strokeColor = isPending ? '#f59e0b' : isHealthy ? '#10b981' : '#f43f5e';
                  const isSelected = selectedNodeId === inst.id;
                  const memPct = inst.memoryPercent ?? summary.memory?.usedPercent ?? 0;
                  const subText = isDead
                    ? 'TERMINATED'
                    : isPending
                      ? 'launching…'
                      : !isHealthy
                        ? '503 UNHEALTHY'
                        : `CPU ${Math.round(inst.cpu)}%  MEM ${memPct}%`;

                  return (
                    <g
                      key={inst.id}
                      onClick={() => setSelectedNodeId(inst.id)}
                      transform={`translate(${cx - 66} ${ny})`}
                      className="cursor-pointer"
                    >
                      <rect
                        width={132}
                        height={46}
                        rx={10}
                        className="fill-white dark:fill-slate-900"
                        stroke={isSelected ? '#4f46e5' : strokeColor}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                      <circle
                        cx={14}
                        cy={15}
                        r={4}
                        fill={strokeColor}
                        className={isHealthy ? 'animate-pulse' : ''}
                      />
                      <text x={26} y={19} className="fill-slate-900 dark:fill-white font-mono text-[11px] font-semibold">
                        {inst.id.length > 13 ? `${inst.id.slice(0, 12)}…` : inst.id}
                      </text>
                      <text x={12} y={37} className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]">
                        {subText}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          {/* Right: Live events */}
          <section className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              <Activity className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              <span>Live events</span>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[300px] space-y-1.5 pr-1">
              {liveFeedEvents.length === 0 ? (
                <div className="text-xs text-slate-500 p-4 text-center">No events yet.</div>
              ) : (
                liveFeedEvents.map((ev) => {
                  const dotClass =
                    ev.tone === 'bad'
                      ? 'bg-rose-500'
                      : ev.tone === 'wa'
                        ? 'bg-amber-500'
                        : ev.tone === 'sc'
                          ? 'bg-indigo-500'
                          : 'bg-emerald-500';
                  return (
                    <div
                      key={ev.id}
                      className="flex items-start gap-2 text-xs bg-[#f1f4f9] dark:bg-[#162033] rounded-xl px-2.5 py-2"
                    >
                      <span className={`w-[7px] h-[7px] rounded-full shrink-0 mt-1.5 ${dotClass}`} />
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {new Date(ev.time).toLocaleTimeString([], { hour12: false })}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 leading-snug">{ev.text}</span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Bottom Row: Full-width 4-Tab Interactive Metric Chart (CPU / Memory / Network / Latency) */}
        <section className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center gap-1 mb-3 flex-wrap">
            {Object.entries(OVERVIEW_METRIC_TABS).map(([key, cfg]) => {
              const isOn = overviewMetricTab === key;
              return (
                <button
                  key={key}
                  onClick={() => setOverviewMetricTab(key)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    isOn
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 font-semibold'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {cfg.label}
                </button>
              );
            })}
            <span className="ml-auto font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
              {activeMetricValue}
            </span>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="overviewTabGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={activeMetricCfg.color} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={activeMetricCfg.color} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                <YAxis domain={activeMetricCfg.domain || ['auto', 'auto']} stroke="#94a3b8" fontSize={10} tickLine={false} />
                {activeMetricCfg.targetZone && (
                  <ReferenceArea
                    y1={activeMetricCfg.targetZone[0]}
                    y2={activeMetricCfg.targetZone[1]}
                    fill="#10b981"
                    fillOpacity={0.08}
                  />
                )}
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e2e8f0',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#0f172a'
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={activeMetricCfg.dataKey}
                  name={`${activeMetricCfg.label} (${activeMetricCfg.unit.trim()})`}
                  stroke={activeMetricCfg.color}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#overviewTabGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
      )}

      {/* SECTION 1: INFRASTRUCTURE MONITORING (COMPUTE) */}
      {activeSection === 'compute' && (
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
      )}

      {/* SECTION 2: APPLICATION MONITORING (TRAFFIC) */}
      {activeSection === 'traffic' && (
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
      )}

      {/* SECTION 3: AUTO SCALING METRICS (SCALING) */}
      {activeSection === 'scaling' && (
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
      )}

      {/* Real-time Charts Section (Compute & Scaling) */}
      {(activeSection === 'compute' || activeSection === 'scaling') && (
      <div className={`grid grid-cols-1 ${activeSection === 'compute' ? 'lg:grid-cols-2' : ''} gap-6`}>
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
        {activeSection === 'compute' && (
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
        )}
      </div>
      )}

      {/* Application Throughput Chart */}
      {activeSection === 'traffic' && (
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
      )}

      {/* EC2 Instances Inventory Table */}
      {(activeSection === 'compute' || activeSection === 'chaos') && (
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
                <tr
                  key={inst.id}
                  onClick={() => setSelectedNodeId(inst.id)}
                  className="hover:bg-gray-50 dark:hover:bg-slate-900/40 transition-colors cursor-pointer"
                >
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
      )}

      {/* Scaling Rules Quick Reference */}
      {activeSection === 'scaling' && (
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
      )}

      {/* Live Auto-Scaling Events Timeline */}
      {activeSection === 'scaling' && (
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
      )}

      {/* SECTION 4: SELF-HEALING INFRASTRUCTURE & MULTI-AZ RESILIENCE (CHAOS LAB) */}
      {activeSection === 'chaos' && (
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
      )}
        </div>
      </div>

      {/* Node Inspector Slide-Over Drawer (opened by clicking any node in Live Topology or Instance table) */}
      <aside
        className={`fixed top-0 right-0 bottom-0 w-[300px] max-w-full bg-white dark:bg-[#0f1626] border-l border-[#e5e9f0] dark:border-[#1f2b40] p-5 z-50 flex flex-col gap-3 shadow-2xl transition-transform duration-250 ${
          selectedNode ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {selectedNode && (
          <>
            <div className="font-mono text-sm font-bold text-rose-600 dark:text-rose-400 break-all">
              {selectedNode.id}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {selectedNode.az} · {selectedNode.state}
            </span>

            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex justify-between">
                <span>CPU</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{selectedNode.cpu}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${selectedNode.cpu > 70 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                  style={{ width: `${Math.min(100, selectedNode.cpu)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex justify-between">
                <span>Memory</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {selectedNode.memoryPercent ?? summary.memory?.usedPercent ?? 0}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-500"
                  style={{ width: `${Math.min(100, selectedNode.memoryPercent ?? summary.memory?.usedPercent ?? 0)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex justify-between">
                <span>Disk</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {selectedNode.diskPercent ?? summary.disk?.usedPercent ?? 0}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500"
                  style={{ width: `${Math.min(100, selectedNode.diskPercent ?? summary.disk?.usedPercent ?? 0)}%` }}
                />
              </div>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
              Target health:{' '}
              <strong className={selectedNode.health === 'healthy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                {selectedNode.health}
              </strong>
            </div>

            <button
              onClick={() =>
                handleChaosAction(
                  () => simulateInstanceFailureApi(selectedNode.id),
                  `Terminate ${selectedNode.id}`
                )
              }
              disabled={actionLoading || selectedNode.health !== 'healthy'}
              className="mt-2 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Terminate instance
            </button>

            <button
              onClick={() => setSelectedNodeId(null)}
              className="py-2 px-3 rounded-xl border border-[#e5e9f0] dark:border-[#1f2b40] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          </>
        )}
      </aside>
    </div>
  );
}
