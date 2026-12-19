// src/lib/environment.ts

export type AppEnvironment = 'development' | 'production';

export interface EnvironmentMeta {
  env: AppEnvironment;
  label: string;
  shortLabel: string;
  message: string;
  detail: string;
  hostname: string;
}

const DEV_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^0\.0\.0\.0$/,
  /^\[::1\]$/,
  /^ais-dev-/i,
  /\.dev(\.|$)/i,
  /-dev(\.|$|-)/i,
  /^dev\./i,
  /\.staging(\.|$)/i,
  /-staging(\.|$|-)/i,
];

/**
 * Reliably determines whether the app is currently running in Development or Production.
 * Uses Vite build mode, optional VITE_APP_ENV override, and hostname inspection.
 */
export const getAppEnvironment = (): AppEnvironment => {
  const explicitEnv = String(
    import.meta.env.VITE_APP_ENV || ''
  )
    .toLowerCase()
    .trim();

  if (explicitEnv === 'development' || explicitEnv === 'dev') {
    return 'development';
  }
  if (explicitEnv === 'production' || explicitEnv === 'prod') {
    return 'production';
  }

  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname || '';
    // Capacitor native apps typically serve from localhost internally, so only treat
    // browser/remote hosts matching dev patterns as development unless Vite DEV is true.
    const isNativeCapacitor = Boolean(
      (
        window as unknown as {
          Capacitor?: { isNativePlatform?: () => boolean };
        }
      )?.Capacitor?.isNativePlatform?.()
    );

    if (!isNativeCapacitor && hostname) {
      if (DEV_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
        return 'development';
      }
    }
  }

  if (import.meta.env.DEV) {
    return 'development';
  }

  const mode = String(import.meta.env.MODE || '').toLowerCase();
  if (mode === 'development' || mode === 'dev' || mode === 'test') {
    return 'development';
  }

  return 'production';
};

export const isDevelopmentEnv = (): boolean =>
  getAppEnvironment() === 'development';

export const getEnvironmentMeta = (): EnvironmentMeta => {
  const env = getAppEnvironment();
  const hostname =
    typeof window !== 'undefined' ? window.location.hostname || 'local' : 'local';

  if (env === 'development') {
    return {
      env,
      label: 'Development Environment',
      shortLabel: 'DEV',
      message:
        'You are currently using the Development (testing) environment. Features or changes here may still be under testing.',
      detail:
        'Use this environment to test workflows, review updates, and submit feedback before publishing to live operations.',
      hostname,
    };
  }

  return {
    env,
    label: 'Production Environment',
    shortLabel: 'LIVE',
    message:
      'You are currently using the Production (live) environment. All transactions, check-ins, and records affect real gym data.',
    detail:
      'Live facility mode is active. Please double-check edits, deletions, and financial entries before confirming.',
    hostname,
  };
};
