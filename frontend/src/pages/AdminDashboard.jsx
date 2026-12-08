import React, { useEffect, useRef, useState } from 'react';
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
  Globe2,
  BellRing
} from 'lucide-react';
import { 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area,
  ReferenceArea,
  ReferenceLine
} from 'recharts';
import { 
  scaleIncrease, 
  scaleDecrease, 
  startLoadTest, 
  stopLoadTest,
  simulateInstanceFailureApi,
  simulateAppFailureApi,
  simulateAzFailureApi,
  restoreClusterHealthApi,
  sendTestSnsAlertApi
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

const getRingColor = (value) => (value > 70 ? '#e11d48' : value > 50 ? '#ea580c' : '#059669');

function RingGauge({ value = 0, color, label }) {
  const safeVal = Math.min(100, Math.max(0, Number(value) || 0));
  const dash = (safeVal * 0.942).toFixed(1);
  return (
    <div className="relative w-[62px] text-center">
      <svg viewBox="0 0 36 36" className="w-[62px] h-[62px] mx-auto block">
        <circle
          cx="18"
          cy="18"
          r="15"
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-800"
          strokeWidth="4"
        />
        <circle
          cx="18"
          cy="18"
          r="15"
          fill="none"
          stroke={color}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${dash} 94.2`}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <b className="absolute inset-x-0 top-[20px] font-mono font-semibold text-[11px] text-slate-900 dark:text-slate-100">
        {Math.round(safeVal)}%
      </b>
      <span className="text-[10px] uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400 font-medium block mt-0.5">
        {label}
      </span>
    </div>
  );
}

export default function AdminDashboard({ metrics, refreshMetrics, triggerNotification, adminUser, onLogout, onOpenSimulator }) {
  const [actionLoading, setActionLoading] = useState(false);
  const [eventFilter, setEventFilter] = useState('all');
  const [activeSection, setActiveSection] = useState('overview');
  const [overviewMetricTab, setOverviewMetricTab] = useState('cpu');
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeDrill, setActiveDrill] = useState(null);
  const drillGenRef = useRef(0);
  const drillTimersRef = useRef([]);

  const clearDrillTimers = () => {
    drillTimersRef.current.forEach((id) => clearTimeout(id));
    drillTimersRef.current = [];
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
      clearDrillTimers();
    };
  }, []);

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

  const runChaosDrill = async (scenarioType, actionFn, label) => {
    clearDrillTimers();
    const gen = ++drillGenRef.current;
    const t0 = Date.now();
    setActiveDrill({
      type: scenarioType,
      busy: true,
      steps: [
        { name: 'Injected', t: '0.0' },
        { name: 'Detected', t: null },
        { name: 'Rerouted', t: null },
        { name: 'Replaced', t: null },
        { name: 'Recovered', t: null }
      ]
    });

    setActionLoading(true);
    try {
      const res = await actionFn();
      triggerNotification(res.message || `${label} executed`);
      refreshMetrics();
    } catch (err) {
      if (drillGenRef.current === gen) {
        setActiveDrill(null);
      }
      triggerNotification(err.response?.data?.error || `Failed to run ${label}`);
      setActionLoading(false);
      return;
    } finally {
      setActionLoading(false);
    }

    const scheduleStep = (delayMs, stepIdx, isFinal = false) => {
      const timerId = setTimeout(() => {
        if (drillGenRef.current !== gen) return;
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        setActiveDrill((prev) => {
          if (!prev) return prev;
          const nextSteps = prev.steps.map((s, i) => (i === stepIdx ? { ...s, t: elapsed } : s));
          return { ...prev, busy: !isFinal, steps: nextSteps };
        });
        if (isFinal) {
          refreshMetrics();
        }
      }, delayMs);
      drillTimersRef.current.push(timerId);
    };

    scheduleStep(1800, 1);
    scheduleStep(3200, 2);
    scheduleStep(5000, 3);
    scheduleStep(6500, 4, true);
  };

  const handleRestoreFleet = () => {
    drillGenRef.current += 1;
    clearDrillTimers();
    setActiveDrill(null);
    handleChaosAction(() => restoreClusterHealthApi(), 'Restore Healthy Fleet');
  };

  const handleSendTestAlert = async () => {
    setActionLoading(true);
    try {
      const res = await sendTestSnsAlertApi();
      triggerNotification(res.message || res.error || 'SNS test alert triggered');
    } catch (err) {
      triggerNotification(err.response?.data?.error || 'Failed to dispatch SNS test alert');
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
            onClick={handleSendTestAlert}
            disabled={actionLoading}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 shadow-sm"
            title="Send an immediate AWS SNS email notification with live cluster telemetry"
          >
            <BellRing className="w-3.5 h-3.5" />
            Send Test Alert
          </button>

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

      {/* SECTION 1: INFRASTRUCTURE MONITORING (COMPUTE) — HTML PROTOTYPE LAYOUT */}
      {activeSection === 'compute' && (
      <div className="space-y-5">
        {/* Compute Control Plane Banner */}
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
              <div className="text-slate-400 text-[10px] mb-1">FLEET SIZE</div>
              <div className="text-base font-bold text-white">
                {summary.totalInstances} nodes
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
              <div className="text-slate-400 text-[10px] mb-1">HEALTHY TARGETS</div>
              <div className="text-base font-bold text-emerald-400">
                {summary.healthyInstances} <span className="text-slate-500">/</span> {summary.totalInstances}
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
              <div className="text-slate-400 text-[10px] mb-1">AVG CPU</div>
              <div className={`text-base font-bold ${summary.avgCpuPercent > 70 ? 'text-rose-400' : 'text-cyan-400'}`}>
                {summary.avgCpuPercent}%
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
              <div className="text-slate-400 text-[10px] mb-1">AVG MEMORY</div>
              <div className="text-base font-bold text-cyan-400">
                {summary.memory?.usedPercent ?? 0}%
              </div>
            </div>
          </div>
        </div>

        {/* 6 Infrastructure Telemetry Tiles */}
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-3">
            <Server className="w-4 h-4 text-rose-600 dark:text-cyan-400" />
            Infrastructure Telemetry (EC2 Compute, Memory, Disk &amp; Network)
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">EC2 Count</span>
                <Server className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{summary.totalInstances}</div>
              <div className="text-xs text-slate-400 mt-1">Active nodes</div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">EC2 Health</span>
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {summary.healthyInstances}/{summary.totalInstances}
              </div>
              <div className="text-xs text-slate-400 mt-1">ALB target checks</div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">CPU Usage</span>
                <Cpu className="w-4 h-4 text-rose-500" />
              </div>
              <div className={`text-2xl font-mono font-bold ${summary.avgCpuPercent > 70 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
                {summary.avgCpuPercent}%
              </div>
              <div className="text-xs text-slate-400 mt-1">Status: {summary.cpuStatus || 'NORMAL'}</div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">Memory</span>
                <MemoryStick className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {summary.memory?.usedPercent ?? 0}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {summary.memory?.usedMb ?? 0} / {summary.memory?.totalMb ?? 0} MB
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">Disk Usage</span>
                <HardDrive className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl font-mono font-bold text-amber-600 dark:text-amber-400">
                {summary.disk?.usedPercent ?? 0}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {summary.disk?.usedGb ?? 0} / {summary.disk?.totalGb ?? 0} GB
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold">Network</span>
                <Network className="w-4 h-4 text-sky-500" />
              </div>
              <div className="text-2xl font-mono font-bold text-sky-600 dark:text-sky-400">
                {summary.network?.totalTrafficKBps ?? 0} KB/s
              </div>
              <div className="text-xs text-slate-400 mt-1">
                In {summary.network?.inboundKBps ?? 0} / Out {summary.network?.outboundKBps ?? 0}
              </div>
            </div>
          </div>
        </div>

        {/* Clickable Instances Ring-Gauge Cards Grid */}
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Instances</span>
            <span className="ml-auto text-[11px] font-normal normal-case tracking-normal text-slate-400">
              Click a card to inspect node telemetry
            </span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {instances.map((inst) => {
              const isHealthy = inst.health === 'healthy' && inst.state === 'running';
              const isLaunching = inst.state === 'pending' || inst.state === 'launching';
              const isSelected = selectedNodeId === inst.id;
              const cpuVal = Number(inst.cpu ?? 0);
              const memVal = Number(inst.memoryPercent ?? summary.memory?.usedPercent ?? 0);
              const diskVal = Number(inst.diskPercent ?? summary.disk?.usedPercent ?? 0);
              const shortAz = inst.az?.replace('ap-southeast-', '') || inst.az;

              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => setSelectedNodeId(inst.id)}
                  className={`text-left p-3.5 rounded-2xl bg-white border shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-indigo-500 ring-1 ring-indigo-500/40 dark:border-indigo-400'
                      : 'border-gray-200/80 hover:border-indigo-500 dark:border-slate-800 dark:hover:border-indigo-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="font-mono text-xs font-semibold text-rose-600 dark:text-rose-400 truncate">
                      {inst.id}
                    </span>
                    <span
                      title={inst.az}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 shrink-0"
                    >
                      {shortAz}
                    </span>
                  </div>

                  <div className="flex items-center justify-between px-1">
                    <RingGauge value={cpuVal} color={getRingColor(cpuVal)} label="CPU" />
                    <RingGauge value={memVal} color="#4f46e5" label="Mem" />
                    <RingGauge value={diskVal} color="#ea580c" label="Disk" />
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={`font-medium ${
                        isLaunching
                          ? 'text-amber-600 dark:text-amber-400'
                          : isHealthy
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ● {inst.state === 'terminated' || inst.state === 'dead'
                        ? 'Terminated'
                        : isLaunching
                          ? 'Launching'
                          : isHealthy
                            ? 'Healthy'
                            : 'Unhealthy'}
                    </span>
                    <span className="font-mono text-[11px]">
                      launched {inst.launchTime ? new Date(inst.launchTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Two Side-by-Side Real-time Charts Row (Memory/Disk/Network on Left, Aggregated CPU on Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Memory (%), Disk (%) &amp; Network (KB/s)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real-time host &amp; CloudWatch infrastructure telemetry
                </p>
              </div>
              <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-sky-600 dark:text-sky-400 shrink-0">
                {summary.network?.totalTrafficKBps ?? 0} KB/s
              </span>
            </div>

            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                  <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                  />
                  <Area type="monotone" dataKey="memory" name="Memory %" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.14} strokeWidth={2} />
                  <Area type="monotone" dataKey="disk" name="Disk %" stroke="#ea580c" fill="#ea580c" fillOpacity={0.12} strokeWidth={2} />
                  <Area type="monotone" dataKey="networkKBps" name="Network KB/s" stroke="#0284c7" fill="#0284c7" fillOpacity={0.14} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 mt-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-[3px] rounded bg-indigo-600 inline-block" />
                Memory
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-[3px] rounded bg-orange-600 inline-block" />
                Disk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-[3px] rounded bg-sky-600 inline-block" />
                Network
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Aggregated CPU utilization (%)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Target threshold: 70% scale-out / 30% scale-in
                </p>
              </div>
              <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-rose-600 dark:text-cyan-400 shrink-0">
                {summary.avgCpuPercent}%
              </span>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <defs>
                    <linearGradient id="computeCpuGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#e11d48" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#e11d48" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                  <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <ReferenceArea y1={30} y2={70} fill="#10b981" fillOpacity={0.08} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                  />
                  <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#e11d48" strokeWidth={2} fillOpacity={1} fill="url(#computeCpuGradient)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* SECTION 2: APPLICATION MONITORING (TRAFFIC) — HTML PROTOTYPE LAYOUT */}
      {activeSection === 'traffic' && (() => {
        const count2xx = statusBuckets['2xx'] || 0;
        const count3xx = statusBuckets['3xx'] || 0;
        const count4xx = statusBuckets['4xx'] || 0;
        const count5xx = statusBuckets['5xx'] || 0;
        const totalBucketReqs = count2xx + count3xx + count4xx + count5xx;
        const pct = (count) => (totalBucketReqs > 0 ? ((count / totalBucketReqs) * 100).toFixed(1) : '0');

        return (
          <div className="space-y-5">
            {/* Traffic Control Plane Banner */}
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
                  <div className="text-slate-400 text-[10px] mb-1">TOTAL REQUESTS</div>
                  <div className="text-base font-bold text-white">
                    {(summary.totalRequests ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">SUCCESS RATE</div>
                  <div className="text-base font-bold text-emerald-400">
                    {summary.successRatePercent ?? 100}%
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">REQUESTS/SEC &amp; RESPONSE</div>
                  <div className="text-base font-bold text-cyan-400">
                    {summary.requestsPerSecond || 0} RPS <span className="text-slate-500">|</span> {summary.avgResponseTimeMs || 0}ms
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">5XX ERRORS</div>
                  <div className={`text-base font-bold ${count5xx > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {count5xx}
                  </div>
                </div>
              </div>
            </div>

            {/* 6 Application Telemetry Tiles */}
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-3">
                <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Application Telemetry (Requests, Status Codes &amp; Latency)
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Total Reqs</span>
                    <Activity className="w-4 h-4 text-slate-500" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">
                    {(summary.totalRequests ?? 0).toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{summary.requestsPerMinute || 0} req/min</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Successful</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {(summary.successfulRequests ?? 0).toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{summary.successRatePercent ?? 100}% success</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Failed Reqs</span>
                    <AlertOctagon className={`w-4 h-4 ${(summary.failedRequests || 0) > 0 ? 'text-rose-500' : 'text-emerald-500'}`} />
                  </div>
                  <div className={`text-2xl font-mono font-bold ${(summary.failedRequests || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {summary.failedRequests || 0}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">4xx / 5xx responses</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Req / Sec</span>
                    <Zap className="w-4 h-4 text-sky-500" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-sky-600 dark:text-sky-400">
                    {summary.requestsPerSecond || 0}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">Live throughput</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Response Time</span>
                    <Clock className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-amber-600 dark:text-amber-400">
                    {summary.avgResponseTimeMs || 0} ms
                  </div>
                  <div className="text-xs text-slate-400 mt-1">Avg latency</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Concurrent</span>
                    <Users className="w-4 h-4 text-indigo-500" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {summary.concurrentRequests || 0}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">In-flight connections</div>
                </div>
              </div>
            </div>

            {/* HTTP Status Code Breakdown Stacked Bar */}
            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  HTTP status code breakdown
                </h4>
                {exactStatusCodes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    {exactStatusCodes.map(([code, count]) => (
                      <span
                        key={code}
                        className="px-2 py-0.5 rounded bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        HTTP {code}: <strong>{count}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="h-3 rounded-[7px] overflow-hidden flex my-3 bg-slate-200 dark:bg-slate-800">
                <div style={{ width: `${pct(count2xx)}%`, backgroundColor: '#059669' }} className="h-full transition-all duration-300" />
                <div style={{ width: `${pct(count3xx)}%`, backgroundColor: '#0284c7' }} className="h-full transition-all duration-300" />
                <div style={{ width: `${pct(count4xx)}%`, backgroundColor: '#ea580c' }} className="h-full transition-all duration-300" />
                <div style={{ width: `${pct(count5xx)}%`, backgroundColor: '#e11d48' }} className="h-full transition-all duration-300" />
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs font-mono text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-[3px] rounded bg-emerald-600 inline-block" />
                  2xx {count2xx.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-[3px] rounded bg-sky-600 inline-block" />
                  3xx {count3xx.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-[3px] rounded bg-orange-600 inline-block" />
                  4xx {count4xx.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-[3px] rounded bg-rose-600 inline-block" />
                  5xx {count5xx.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Two Side-by-Side Real-Time Charts: Request Rate (req/s) & Response Latency (ms) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Request rate (req/s)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Routed via ALB listeners
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-indigo-600 dark:text-indigo-400 shrink-0">
                    {summary.requestsPerSecond || 0} RPS
                  </span>
                </div>

                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history}>
                      <defs>
                        <linearGradient id="trafficRpsGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                      <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                      />
                      <Area type="monotone" dataKey="rps" name="Req / Sec" stroke="#4f46e5" strokeWidth={2} fillOpacity={1} fill="url(#trafficRpsGradient)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Response latency (ms)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      P95 {summary.p95ResponseTimeMs || 0} ms
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-amber-600 dark:text-amber-400 shrink-0">
                    {summary.avgResponseTimeMs || 0} ms
                  </span>
                </div>

                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history}>
                      <defs>
                        <linearGradient id="trafficLatencyGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#ea580c" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                      <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                      />
                      <Area type="monotone" dataKey="responseTimeMs" name="Latency (ms)" stroke="#ea580c" strokeWidth={2} fillOpacity={1} fill="url(#trafficLatencyGradient)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SECTION 3: AUTO SCALING METRICS (SCALING) — HTML PROTOTYPE LAYOUT */}
      {activeSection === 'scaling' && (() => {
        const runningCapacity = summary.currentCapacity ?? summary.totalInstances ?? 0;
        const desiredCapacity = summary.desiredCapacity ?? runningCapacity;
        const minCapacity = summary.minCapacity ?? 2;
        const maxCapacity = summary.maxCapacity ?? 6;
        const avgCpu = Number(summary.avgCpuPercent ?? 0);
        const totalEvts = summary.totalScalingEvents ?? scalingEvents.length;
        const scaleOutCount = summary.scaleOutEventsCount ?? scalingEvents.filter((e) => e.type === 'scale-out').length;
        const scaleInCount = summary.scaleInEventsCount ?? scalingEvents.filter((e) => e.type === 'scale-in').length;

        const cooldownTotalSec = 300;
        const latestScaleEvt = scalingEvents[0];
        const latestScaleMs = latestScaleEvt?.timestamp ? new Date(latestScaleEvt.timestamp).getTime() : 0;
        const elapsedSinceScaleSec = latestScaleMs > 0 && nowMs >= latestScaleMs
          ? Math.floor((nowMs - latestScaleMs) / 1000)
          : cooldownTotalSec;
        const cooldownRemainingSec = summary.cooldownRemainingSeconds != null
          ? Math.max(0, Math.min(cooldownTotalSec, Number(summary.cooldownRemainingSeconds)))
          : elapsedSinceScaleSec < cooldownTotalSec
            ? cooldownTotalSec - elapsedSinceScaleSec
            : 0;
        const cooldownDashOffset = 163 * (1 - cooldownRemainingSec / cooldownTotalSec);

        // Map scaling events onto matching history timestamps for dashed vertical markers
        const eventMarkers = history.length > 0
          ? scalingEvents
              .map((evt) => {
                if (!evt.timestamp) return null;
                const evtMs = new Date(evt.timestamp).getTime();
                if (Number.isNaN(evtMs)) return null;
                const evtTimeStr = new Date(evtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                const evtShortStr = new Date(evtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const match = history.find((pt) => pt.timestamp === evtTimeStr || pt.timestamp === evtShortStr);
                return match ? { id: evt.id, x: match.timestamp, type: evt.type } : null;
              })
              .filter(Boolean)
          : [];

        const capacitySlots = Array.from({ length: maxCapacity }, (_, idx) => idx);

        return (
          <div className="space-y-5">
            {/* Scaling Control Plane Banner */}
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
                  <div className="text-slate-400 text-[10px] mb-1">CURRENT / DESIRED</div>
                  <div className="text-base font-bold text-white">
                    {runningCapacity} <span className="text-slate-500">/</span> {desiredCapacity}
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">MIN / MAX</div>
                  <div className="text-base font-bold text-white">
                    {minCapacity} <span className="text-slate-500">/</span> {maxCapacity}
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">SCALE-OUT / IN</div>
                  <div className="text-base font-bold">
                    <span className="text-rose-400">+{scaleOutCount}</span>
                    <span className="text-slate-500"> / </span>
                    <span className="text-emerald-400">&minus;{scaleInCount}</span>
                  </div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                  <div className="text-slate-400 text-[10px] mb-1">COOLDOWN</div>
                  <div className={`text-base font-bold ${cooldownRemainingSec > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {cooldownRemainingSec > 0 ? `${cooldownRemainingSec}s` : 'Ready'}
                  </div>
                </div>
              </div>
            </div>

            {/* 7 Auto Scaling Capacity & Event Counter Tiles */}
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 mb-3">
                <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Auto Scaling Capacity &amp; Event Counters
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3.5">
                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Current</span>
                    <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{runningCapacity}</div>
                  <div className="text-xs text-slate-400 mt-1">Running capacity</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Desired</span>
                    <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-fuchsia-700 dark:text-fuchsia-400">{desiredCapacity}</div>
                  <div className="text-xs text-slate-400 mt-1">Target capacity</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Minimum</span>
                    <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{minCapacity}</div>
                  <div className="text-xs text-slate-400 mt-1">Floor bound</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Maximum</span>
                    <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white">{maxCapacity}</div>
                  <div className="text-xs text-slate-400 mt-1">Ceiling bound</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Scaling Evts</span>
                    <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-indigo-600 dark:text-indigo-400">{totalEvts}</div>
                  <div className="text-xs text-slate-400 mt-1">Total activities</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Scale-Out</span>
                    <ArrowUpRight className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-rose-600 dark:text-rose-400">+{scaleOutCount}</div>
                  <div className="text-xs text-slate-400 mt-1">Instances added</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold">Scale-In</span>
                    <ArrowDownRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">&minus;{scaleInCount}</div>
                  <div className="text-xs text-slate-400 mt-1">Instances removed</div>
                </div>
              </div>
            </div>

            {/* 3-Card Middle Row: CPU Against Thresholds / Capacity Slots / Cooldown Ring */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {/* CPU against thresholds */}
              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">CPU against thresholds</h4>
                <span className="text-xs text-slate-500 dark:text-slate-400">Average CPU is {avgCpu.toFixed(0)}%</span>

                <div className="relative flex h-[14px] rounded-[9px] overflow-visible my-5">
                  <div className="w-[30%] h-full rounded-l-[9px] bg-emerald-600/50 dark:bg-emerald-500/45" />
                  <div className="w-[40%] h-full bg-slate-200 dark:bg-slate-800" />
                  <div className="w-[30%] h-full rounded-r-[9px] bg-rose-600/50 dark:bg-rose-500/45" />
                  <div
                    className="absolute -top-[5px] -bottom-[5px] w-[3px] rounded-xs bg-slate-900 dark:bg-slate-100 transition-all duration-500"
                    style={{ left: `${Math.min(98, Math.max(0, avgCpu))}%` }}
                  />
                </div>

                <div className="flex justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-auto">
                  <span>0</span>
                  <span className="text-emerald-600 dark:text-emerald-400">30 scale-in</span>
                  <span className="text-rose-600 dark:text-rose-400">70 scale-out</span>
                  <span>100</span>
                </div>
              </div>

              {/* Capacity slot visualizer */}
              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Capacity</h4>
                <span className="text-xs text-slate-500 dark:text-slate-400">Outlined = minimum, filled = running</span>

                <div className="flex gap-1.5 my-3.5">
                  {capacitySlots.map((slotIdx) => {
                    const isFilled = slotIdx < runningCapacity;
                    const isMinSlot = !isFilled && slotIdx < minCapacity;
                    return (
                      <div
                        key={slotIdx}
                        className={`flex-1 h-[30px] rounded-lg transition-colors ${
                          isFilled
                            ? 'bg-indigo-600 dark:bg-indigo-500'
                            : isMinSlot
                              ? 'border-2 border-indigo-600 dark:border-indigo-400'
                              : 'border border-dashed border-slate-300 dark:border-slate-700'
                        }`}
                      />
                    );
                  })}
                </div>

                <span className="text-xs text-slate-500 dark:text-slate-400 mt-auto">
                  Max {maxCapacity} · {runningCapacity} running
                </span>
              </div>

              {/* Cooldown SVG Ring */}
              <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-row items-center gap-[18px]">
                <svg width="76" height="76" viewBox="0 0 64 64" className="shrink-0">
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    className="stroke-slate-200 dark:stroke-slate-800"
                    strokeWidth="6"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    className="stroke-indigo-600 dark:stroke-indigo-400 transition-all duration-500"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray="163"
                    strokeDashoffset={cooldownDashOffset}
                    transform="rotate(-90 32 32)"
                  />
                </svg>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Cooldown</h4>
                  <div className="font-mono text-[22px] font-bold text-slate-900 dark:text-white">
                    {cooldownRemainingSec}s{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">/ {cooldownTotalSec}s</span>
                  </div>
                </div>
              </div>
            </div>

            {/* CPU with scaling events Chart */}
            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800 flex flex-col">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">CPU with scaling events</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="text-rose-600 dark:text-rose-400 font-medium">Dashed red</span> = scale-out &middot;{' '}
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">dashed green</span> = scale-in
                  </p>
                </div>
                <span className="text-xs font-mono font-bold px-2.5 py-1 bg-[#f8fafc] dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 text-indigo-600 dark:text-indigo-400 shrink-0">
                  {avgCpu}%
                </span>
              </div>

              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={history}>
                    <defs>
                      <linearGradient id="scalingCpuGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" className="dark:stroke-slate-800" />
                    <XAxis dataKey="timestamp" stroke="#94a3b8" fontSize={10} tickLine={false} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={10} tickLine={false} />
                    <ReferenceArea y1={30} y2={70} fill="#10b981" fillOpacity={0.08} />
                    {eventMarkers.map((m) => (
                      <ReferenceLine
                        key={m.id}
                        x={m.x}
                        stroke={m.type === 'scale-out' ? '#e11d48' : '#059669'}
                        strokeDasharray="3 3"
                      />
                    ))}
                    <Tooltip
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#0f172a' }}
                    />
                    <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#4f46e5" strokeWidth={2} fillOpacity={1} fill="url(#scalingCpuGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* EC2 instance scaling history */}
            <div className="p-4 rounded-2xl bg-white border border-gray-200/80 shadow-[0_2px_12px_-2px_rgba(0,0,0,0.04)] dark:bg-slate-900/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">EC2 instance scaling history</h4>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Scale-out and scale-in triggers from ASG activity
                  </span>
                </div>
                <div className="flex items-center gap-1.5 ml-auto font-mono text-[11px] font-semibold">
                  {[
                    { id: 'all', label: `All (${scalingEvents.length})` },
                    { id: 'scale-out', label: `Scale-Out (${scaleOutCount})` },
                    { id: 'scale-in', label: `Scale-In (${scaleInCount})` }
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setEventFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                        eventFilter === f.id
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                          : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                {filteredEvents.length === 0 ? (
                  <div className="text-xs text-slate-500 p-4 text-center">No scaling events matching this filter.</div>
                ) : (
                  filteredEvents.map((evt) => (
                    <div
                      key={evt.id}
                      className="flex gap-3 bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 rounded-xl px-3 py-2.5"
                    >
                      <span className="shrink-0 mt-0.5">
                        {evt.type === 'scale-out' ? (
                          <ArrowUpRight className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        ) : evt.type === 'scale-in' ? (
                          <ArrowDownRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-cyan-500" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <b className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 block">
                          {evt.description}
                        </b>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{evt.cause}</p>
                      </div>
                      <span className="ml-auto font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {new Date(evt.timestamp).toLocaleTimeString([], { hour12: true })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}


      {/* SECTION 4: SELF-HEALING INFRASTRUCTURE & MULTI-AZ RESILIENCE (CHAOS LAB) — HTML PROTOTYPE LAYOUT */}
      {activeSection === 'chaos' && (() => {
        const drillBusy = actionLoading || Boolean(activeDrill?.busy);
        const totalRecoveryTime = activeDrill?.steps?.[4]?.t ? `${activeDrill.steps[4].t}s` : '—';
        const orderedAzEntries = ['ap-southeast-2a', 'ap-southeast-2b'].map((azName) => [
          azName,
          azSummary[azName] || { total: 0, healthy: 0, unhealthy: 0 }
        ]);

        return (
          <div className="space-y-4">
            {/* Top Scenarios Panel */}
            <div className="p-4 rounded-2xl bg-white border border-[#e5e9f0] shadow-[0_1px_2px_rgba(15,23,42,.05)] dark:bg-[#0f1626] dark:border-[#1f2b40] dark:shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
                <div>
                  <h4 className="text-sm font-bold text-[#0f172a] dark:text-[#e8eef8] flex items-center gap-2">
                    <ShieldAlert className="w-[18px] h-[18px] text-[#e11d48] dark:text-[#fb5877]" />
                    Self-healing infrastructure &amp; failure testing
                  </h4>
                  <span className="text-xs text-[#64748b] dark:text-[#8190a8]">
                    Failures are simulated; recovery is automatic
                  </span>
                </div>

                <button
                  onClick={handleRestoreFleet}
                  disabled={actionLoading}
                  className="px-3 py-1.5 rounded-[10px] bg-[#059669] hover:bg-[#047857] dark:bg-[#10c48a] dark:hover:bg-[#059669] border border-[#059669] dark:border-[#10c48a] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore healthy fleet
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="bg-[#f1f4f9] dark:bg-[#162033] border border-[#e5e9f0] dark:border-[#1f2b40] rounded-[14px] p-3.5 flex flex-col">
                  <b className="text-[13px] font-bold text-[#0f172a] dark:text-[#e8eef8]">
                    Scenario A — EC2 instance failure
                  </b>
                  <p className="text-xs text-[#64748b] dark:text-[#8190a8] mt-1 mb-3.5">
                    Terminates one EC2 instance. ASG detects the unhealthy count and launches a replacement node.
                  </p>
                  <button
                    onClick={() => runChaosDrill('A', () => simulateInstanceFailureApi(), 'Scenario A: EC2 Failure')}
                    disabled={drillBusy}
                    className="mt-auto w-full py-2.5 px-3 rounded-[10px] bg-[#e11d48] hover:bg-[#be123c] dark:bg-[#fb5877] dark:hover:bg-[#e11d48] text-white font-semibold text-[13px] text-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Simulate EC2 failure
                  </button>
                </div>

                <div className="bg-[#f1f4f9] dark:bg-[#162033] border border-[#e5e9f0] dark:border-[#1f2b40] rounded-[14px] p-3.5 flex flex-col">
                  <b className="text-[13px] font-bold text-[#0f172a] dark:text-[#e8eef8]">
                    Scenario B — Application health (503)
                  </b>
                  <p className="text-xs text-[#64748b] dark:text-[#8190a8] mt-1 mb-3.5">
                    Poisons <code className="font-mono">/api/health</code> with HTTP 503 on one node. ALB stops routing traffic to it and ASG replaces it.
                  </p>
                  <button
                    onClick={() => runChaosDrill('B', () => simulateAppFailureApi(), 'Scenario B: App Health 503')}
                    disabled={drillBusy}
                    className="mt-auto w-full py-2.5 px-3 rounded-[10px] bg-[#ea580c] hover:bg-[#c2410c] dark:bg-[#f59e0b] dark:hover:bg-[#d97706] text-white font-semibold text-[13px] text-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Simulate app failure (503)
                  </button>
                </div>

                <div className="bg-[#f1f4f9] dark:bg-[#162033] border border-[#e5e9f0] dark:border-[#1f2b40] rounded-[14px] p-3.5 flex flex-col">
                  <b className="text-[13px] font-bold text-[#0f172a] dark:text-[#e8eef8]">
                    Scenario C — Availability zone outage
                  </b>
                  <p className="text-xs text-[#64748b] dark:text-[#8190a8] mt-1 mb-3.5">
                    Impairs every node in ap-southeast-2a. Traffic continues with zero downtime via 2b.
                  </p>
                  <button
                    onClick={() => runChaosDrill('C', () => simulateAzFailureApi('ap-southeast-2a'), 'Scenario C: AZ-2a Outage')}
                    disabled={drillBusy}
                    className="mt-auto w-full py-2.5 px-3 rounded-[10px] bg-[#4f46e5] hover:bg-[#4338ca] dark:bg-[#818cf8] dark:hover:bg-[#6366f1] text-white font-semibold text-[13px] text-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Simulate AZ-2a failure
                  </button>
                </div>
              </div>
            </div>

            {/* Middle 2-Column Row: Recovery Timeline & Availability Zone Resilience */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {/* Recovery timeline */}
              <div className="p-4 rounded-2xl bg-white border border-[#e5e9f0] shadow-[0_1px_2px_rgba(15,23,42,.05)] dark:bg-[#0f1626] dark:border-[#1f2b40] dark:shadow-none flex flex-col">
                <h4 className="text-sm font-bold text-[#0f172a] dark:text-[#e8eef8] mb-0.5">
                  Recovery timeline
                </h4>

                <div className="flex gap-1.5 flex-wrap mt-2 mb-2.5">
                  {activeDrill ? (
                    activeDrill.steps.map((step) => {
                      const isDone = step.t != null;
                      return (
                        <div
                          key={step.name}
                          className={`flex-1 min-w-[90px] border-t-[3px] pt-2 flex flex-col gap-0.5 text-xs ${
                            isDone
                              ? 'border-[#059669] dark:border-[#10c48a] text-[#0f172a] dark:text-[#e8eef8]'
                              : 'border-[#e5e9f0] dark:border-[#1f2b40] text-[#64748b] dark:text-[#8190a8]'
                          }`}
                        >
                          <b className="font-semibold">{step.name}</b>
                          <span className="font-mono text-[11px]">{isDone ? `+${step.t}s` : '…'}</span>
                        </div>
                      );
                    })
                  ) : (
                    <span className="text-xs text-[#64748b] dark:text-[#8190a8]">
                      No failure drills yet. Run a scenario above.
                    </span>
                  )}
                </div>

                <span className="text-xs text-[#64748b] dark:text-[#8190a8] mt-auto">
                  Total recovery time
                </span>
                <div className="font-mono text-[44px] leading-tight font-bold text-[#059669] dark:text-[#10c48a]">
                  {totalRecoveryTime}
                </div>
              </div>

              {/* Availability zone resilience */}
              <div className="p-4 rounded-2xl bg-white border border-[#e5e9f0] shadow-[0_1px_2px_rgba(15,23,42,.05)] dark:bg-[#0f1626] dark:border-[#1f2b40] dark:shadow-none">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.08em] font-bold text-[#64748b] dark:text-[#8190a8] mb-3">
                  <Globe2 className="w-4 h-4 text-[#059669] dark:text-[#10c48a]" />
                  <span>Availability zone resilience</span>
                </div>

                <div className="space-y-2">
                  {orderedAzEntries.map(([azName, stats]) => {
                    const totalInAz = stats.total ?? stats.healthy + stats.unhealthy;
                    const healthyInAz = stats.healthy ?? 0;
                    const unhealthyInAz = stats.unhealthy ?? Math.max(0, totalInAz - healthyInAz);
                    const allHealthy = totalInAz > 0 && healthyInAz === totalInAz;
                    const someHealthy = healthyInAz > 0 && healthyInAz < totalInAz;

                    const badgeClasses = allHealthy
                      ? 'border-[#059669]/30 bg-[#059669]/10 text-[#059669] dark:border-[#10c48a]/30 dark:bg-[#10c48a]/10 dark:text-[#10c48a]'
                      : someHealthy
                        ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#ea580c] dark:border-[#f59e0b]/30 dark:bg-[#f59e0b]/10 dark:text-[#f59e0b]'
                        : 'border-[#e11d48]/30 bg-[#e11d48]/10 text-[#e11d48] dark:border-[#fb5877]/30 dark:bg-[#fb5877]/10 dark:text-[#fb5877]';

                    const badgeLabel = allHealthy ? 'SERVING' : someHealthy ? 'DEGRADED' : 'DOWN';

                    return (
                      <div
                        key={azName}
                        className="flex justify-between items-center border border-[#e5e9f0] dark:border-[#1f2b40] rounded-xl px-3.5 py-3"
                      >
                        <div>
                          <div className="font-mono font-semibold text-sm text-[#0f172a] dark:text-[#e8eef8]">
                            {azName}
                          </div>
                          <span className="text-xs text-[#64748b] dark:text-[#8190a8]">
                            Healthy {healthyInAz} | Unhealthy {unhealthyInAz}
                          </span>
                        </div>
                        <span className={`px-3 py-1 rounded-full border font-mono text-xs font-semibold ${badgeClasses}`}>
                          {badgeLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Self-healing recovery log */}
            <div className="p-4 rounded-2xl bg-white border border-[#e5e9f0] shadow-[0_1px_2px_rgba(15,23,42,.05)] dark:bg-[#0f1626] dark:border-[#1f2b40] dark:shadow-none">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.08em] font-bold text-[#64748b] dark:text-[#8190a8] mb-3">
                <Activity className="w-4 h-4 text-[#059669] dark:text-[#10c48a]" />
                <span>Self-healing recovery log</span>
              </div>

              <div className="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                {recoveryTimeline.length === 0 ? (
                  <span className="text-xs text-[#64748b] dark:text-[#8190a8]">
                    No events yet
                  </span>
                ) : (
                  recoveryTimeline.map((item) => {
                    const dotColor =
                      item.status === 'failed'
                        ? 'bg-[#e11d48] dark:bg-[#fb5877]'
                        : item.status === 'recovered'
                          ? 'bg-[#059669] dark:bg-[#10c48a]'
                          : 'bg-[#ea580c] dark:bg-[#f59e0b]';

                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-2 text-xs bg-[#f1f4f9] dark:bg-[#162033] rounded-[10px] px-2.5 py-2"
                      >
                        <span className={`w-[7px] h-[7px] rounded-full mt-1.5 shrink-0 ${dotColor}`} />
                        <span className="font-mono text-[11px] text-[#64748b] dark:text-[#8190a8] shrink-0">
                          {new Date(item.timestamp).toLocaleTimeString([], { hour12: false })}
                        </span>
                        <span className="text-[#0f172a] dark:text-[#e8eef8]">
                          {item.scenario}: {item.message}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}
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
