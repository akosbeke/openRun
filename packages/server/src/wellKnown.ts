import type { AppDeps } from './app.js';
import { SCOPES } from './clients.js';
import { json, type Reply, type Router } from './http.js';

// Public, unchanging documents any client (browser-based ones too) may read and keep for an hour.
const HEADERS = { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' };

/** OAuth discovery: protected resource metadata (RFC 9728) and server metadata (RFC 8414). */
export function registerWellKnown(router: Router, deps: AppDeps): void {
  const protectedResource = (): Reply => {
    const origin = deps.config.publicUrl.origin;
    return json(
      200,
      {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        scopes_supported: SCOPES,
        bearer_methods_supported: ['header'],
      },
      HEADERS,
    );
  };
  router.get('/.well-known/oauth-protected-resource', protectedResource);
  router.get('/.well-known/oauth-protected-resource/mcp', protectedResource);

  router.get('/.well-known/oauth-authorization-server', () => {
    const origin = deps.config.publicUrl.origin;
    return json(
      200,
      {
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/api/token`,
        registration_endpoint: `${origin}/register`,
        scopes_supported: SCOPES,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
      },
      HEADERS,
    );
  });
}
