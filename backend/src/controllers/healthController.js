import { getHealthInfo, getGeneralInfo, getServerInfo as fetchServerInfo } from '../services/instanceService.js';
import { isAppHealthFailed } from '../services/chaosService.js';

export const getHealth = (req, res) => {
  const healthData = getHealthInfo();
  if (isAppHealthFailed()) {
    return res.status(503).json({
      ...healthData,
      status: 'unhealthy',
      reason: 'Simulated application health failure (Chaos Test active)'
    });
  }
  res.status(200).json(healthData);
};

export const getInfo = (req, res) => {
  const infoData = getGeneralInfo();
  res.status(200).json(infoData);
};

export const getServerInfo = async (req, res, next) => {
  try {
    const serverInfo = await fetchServerInfo(req);
    res.status(200).json(serverInfo);
  } catch (err) {
    next(err);
  }
};
