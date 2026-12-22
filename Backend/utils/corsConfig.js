const LOCAL_FRONTEND_ORIGIN = 'http://localhost:5173';

export function getAllowedOrigins({
  frontendUrl = process.env.FRONTEND_URL,
  nodeEnv = process.env.NODE_ENV,
} = {}) {
  const origins = [frontendUrl].filter(Boolean);

  if (nodeEnv !== 'production') {
    origins.push(LOCAL_FRONTEND_ORIGIN);
  }

  return [...new Set(origins)];
}

export function isAllowedOrigin(origin, config) {
  return !origin || getAllowedOrigins(config).includes(origin);
}
