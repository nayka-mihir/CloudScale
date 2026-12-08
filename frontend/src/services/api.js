import axios from 'axios';

const apiClient = axios.create({
  baseURL: '/api',
  timeout: 5000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Attach Admin Token to requests if available
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('cloudscale-admin-token') || sessionStorage.getItem('cloudscale-admin-token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
    config.headers['x-admin-token'] = token;
  }
  return config;
});

export const loginAdminApi = async (username, password, pin) => {
  const response = await apiClient.post('/auth/login', { username, password, pin });
  return response.data;
};

export const verifyAdminSessionApi = async () => {
  const response = await apiClient.get('/auth/verify');
  return response.data;
};

export const logoutAdminApi = async () => {
  const response = await apiClient.post('/auth/logout');
  return response.data;
};

export const fetchHealth = async () => {
  const response = await apiClient.get('/health');
  return response.data;
};

export const fetchInfo = async () => {
  const response = await apiClient.get('/info');
  return response.data;
};

export const fetchServerInfo = async () => {
  const response = await apiClient.get('/server-info');
  return response.data;
};

export const fetchMetrics = async () => {
  const response = await apiClient.get('/metrics');
  return response.data;
};

export const setCapacity = async (action, desiredCapacity) => {
  const response = await apiClient.post('/capacity', { action, desiredCapacity });
  return response.data;
};

export const startLoadTest = async () => {
  const response = await apiClient.post('/load-test/start');
  return response.data;
};

export const stopLoadTest = async () => {
  const response = await apiClient.post('/load-test/stop');
  return response.data;
};

export const submitContact = async (data) => {
  const response = await apiClient.post('/contact', data);
  return response.data;
};

export const pingServer = async () => {
  const response = await apiClient.get('/ping');
  return response.data;
};

// --- Phase 2: AWS Infrastructure Control & Telemetry ---
export const fetchInfrastructureStatus = async () => {
  const response = await apiClient.get('/infrastructure/status');
  return response.data;
};

export const scaleIncrease = async () => {
  const response = await apiClient.post('/scaling/increase');
  return response.data;
};

export const scaleDecrease = async () => {
  const response = await apiClient.post('/scaling/decrease');
  return response.data;
};

export const fetchCpuMetrics = async () => {
  const response = await apiClient.get('/metrics/cpu');
  return response.data;
};

export const fetchRequestMetrics = async () => {
  const response = await apiClient.get('/metrics/requests');
  return response.data;
};

export const fetchInstanceMetrics = async () => {
  const response = await apiClient.get('/metrics/instances');
  return response.data;
};

export const fetchScalingEvents = async () => {
  const response = await apiClient.get('/scaling/events');
  return response.data;
};

export const resetTelemetryApi = async () => {
  const response = await apiClient.post('/metrics/reset');
  return response.data;
};

// --- Module 5: Self-Healing & Failure Testing ---
export const simulateInstanceFailureApi = async (instanceId = null) => {
  const response = await apiClient.post('/chaos/instance-failure', { instanceId });
  return response.data;
};

export const simulateAppFailureApi = async (instanceId = null, durationSeconds = 90) => {
  const response = await apiClient.post('/chaos/app-failure', { instanceId, durationSeconds });
  return response.data;
};

export const simulateAzFailureApi = async (az = 'ap-southeast-2a', durationSeconds = 90) => {
  const response = await apiClient.post('/chaos/az-failure', { az, durationSeconds });
  return response.data;
};

export const restoreClusterHealthApi = async () => {
  const response = await apiClient.post('/chaos/restore');
  return response.data;
};

// --- Real-Time AWS SNS Alerts ---
export const sendTestSnsAlertApi = async () => {
  const response = await apiClient.post('/alerts/test');
  return response.data;
};

/**
 * Executes a realistic computational workload operation via stateless HTTP request (no cookies)
 * so ALB distributes requests across all healthy EC2 targets.
 */
export const runWorkloadOperation = async (type = 'normal', baseUrl = '') => {
  const cleanBase = baseUrl ? baseUrl.replace(/\/+$/, '') : '';
  const url = `${cleanBase}/api/workloads/${type}`;
  const start = performance.now();

  const res = await fetch(url, {
    method: type === 'normal' ? 'GET' : 'POST',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: type === 'normal' ? undefined : JSON.stringify({ type })
  });

  const clientDurationMs = Math.round(performance.now() - start);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  return { ...data, clientDurationMs };
};

export default apiClient;
