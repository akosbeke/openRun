import { startTestServer, type TestServer } from './test-helpers.js';

const SCOPES = [
  'plan:see',
  'plan:change',
  'runs:see',
  'fitness:see',
  'profile:see',
  'strength:see',
  'strength:change',
];

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer();
});

afterEach(async () => {
  await server.close();
});

describe('discovery', () => {
  it.each(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'])(
    'protected resource metadata names the mcp resource and one authorization server (%s)',
    async (path) => {
      const res = await fetch(server.url + path);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(await res.json()).toEqual({
        resource: `${server.url}/mcp`,
        resource_name: 'Plan Says Run',
        authorization_servers: [server.url],
        scopes_supported: SCOPES,
        bearer_methods_supported: ['header'],
      });
    },
  );

  it('authorization server metadata lists S256, none, refresh_token, client id metadata documents and iss', async () => {
    const res = await fetch(`${server.url}/.well-known/oauth-authorization-server`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await res.json()).toEqual({
      issuer: server.url,
      authorization_endpoint: `${server.url}/authorize`,
      token_endpoint: `${server.url}/api/token`,
      registration_endpoint: `${server.url}/register`,
      scopes_supported: SCOPES,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('names the endpoints at the public address, not the one asked', async () => {
    const res = await fetch(`${server.url}/.well-known/oauth-authorization-server`, {
      headers: { Host: 'evil.example' },
    });
    expect(await res.json()).toHaveProperty('issuer', server.url);
  });
});
