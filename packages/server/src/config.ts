export interface Config {
  publicUrl: URL;
  dataDir: string;
  port: number;
  trustProxy: boolean;
  /** Where the built web view is, when not in its usual place. */
  appDir?: string;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    publicUrl: readPublicUrl(env['PUBLIC_URL']),
    dataDir: env['DATA_DIR'] || 'data',
    port: readPort(env['PORT']),
    trustProxy: readFlag('TRUST_PROXY', env['TRUST_PROXY']),
    ...(env['APP_DIR'] && { appDir: env['APP_DIR'] }),
  };
}

function readPublicUrl(value: string | undefined): URL {
  if (!value) throw new ConfigError('PUBLIC_URL is required, e.g. https://run.example.com');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`PUBLIC_URL is not an address: ${value}`);
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new ConfigError('PUBLIC_URL must start with https:// unless its host is localhost');
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new ConfigError('PUBLIC_URL must be a bare origin, e.g. https://run.example.com');
  }
  return url;
}

function readPort(value: string | undefined): number {
  if (value === undefined || value === '') return 8080;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) {
    throw new ConfigError(`PORT must be a whole number from 0 to 65535: ${value}`);
  }
  return port;
}

function readFlag(name: string, value: string | undefined): boolean {
  if (value === undefined || value === '' || value === 'false' || value === '0') return false;
  if (value === 'true' || value === '1') return true;
  throw new ConfigError(`${name} must be true or false: ${value}`);
}
