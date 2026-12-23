import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('accepts an https address', () => {
    const config = loadConfig({ PUBLIC_URL: 'https://run.example.com' });
    expect(config.publicUrl.origin).toBe('https://run.example.com');
  });

  it('refuses plain http on a public host', () => {
    expect(() => loadConfig({ PUBLIC_URL: 'http://run.example.com' })).toThrow(ConfigError);
  });

  it('accepts plain http on localhost and 127.0.0.1', () => {
    expect(loadConfig({ PUBLIC_URL: 'http://localhost:8080' }).publicUrl.port).toBe('8080');
    expect(loadConfig({ PUBLIC_URL: 'http://127.0.0.1:8080' }).publicUrl.hostname).toBe(
      '127.0.0.1',
    );
  });

  it('refuses a missing or unparsable PUBLIC_URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ PUBLIC_URL: 'run.example.com' })).toThrow(ConfigError);
    expect(() => loadConfig({ PUBLIC_URL: 'ftp://run.example.com' })).toThrow(ConfigError);
  });

  it('refuses an address with a path, query or credentials', () => {
    expect(() => loadConfig({ PUBLIC_URL: 'https://example.com/run' })).toThrow(ConfigError);
    expect(() => loadConfig({ PUBLIC_URL: 'https://example.com/?a=1' })).toThrow(ConfigError);
    expect(() => loadConfig({ PUBLIC_URL: 'https://u:p@example.com' })).toThrow(ConfigError);
  });

  it('defaults the data folder, port and proxy setting', () => {
    expect(loadConfig({ PUBLIC_URL: 'https://run.example.com' })).toMatchObject({
      dataDir: 'data',
      port: 8080,
      trustProxy: false,
    });
  });

  it('treats empty settings as unset', () => {
    expect(
      loadConfig({
        PUBLIC_URL: 'https://run.example.com',
        DATA_DIR: '',
        PORT: '',
        TRUST_PROXY: '',
      }),
    ).toMatchObject({ dataDir: 'data', port: 8080, trustProxy: false });
  });

  it('reads DATA_DIR, PORT and TRUST_PROXY', () => {
    expect(
      loadConfig({
        PUBLIC_URL: 'https://run.example.com',
        DATA_DIR: '/data',
        PORT: '3000',
        TRUST_PROXY: 'true',
      }),
    ).toMatchObject({ dataDir: '/data', port: 3000, trustProxy: true });
  });

  it('reads APP_DIR, and leaves it out when unset or empty', () => {
    const base = { PUBLIC_URL: 'https://run.example.com' };
    expect(loadConfig({ ...base, APP_DIR: '/web' }).appDir).toBe('/web');
    expect(loadConfig(base)).not.toHaveProperty('appDir');
    expect(loadConfig({ ...base, APP_DIR: '' })).not.toHaveProperty('appDir');
  });

  it('refuses a bad PORT or TRUST_PROXY', () => {
    const base = { PUBLIC_URL: 'https://run.example.com' };
    for (const PORT of ['abc', '-1', '65536', '80.5', ' 80']) {
      expect(() => loadConfig({ ...base, PORT })).toThrow(ConfigError);
    }
    expect(() => loadConfig({ ...base, TRUST_PROXY: 'yes' })).toThrow(ConfigError);
  });
});
