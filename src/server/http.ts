import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { IdentityRequestError, assertPermission, resolveRequestPrincipal, type IdentityRepository } from '../modules/identity/auth.js';

export type ApiDependencies = {
  identity: IdentityRepository;
  checkDatabase(): Promise<void>;
  logError?: (event: { requestId: string; errorName: string }) => void;
};

type ApiErrorCode = 'not_found' | 'method_not_allowed' | 'unauthenticated' | 'forbidden' | 'invalid_organization' | 'database_unavailable' | 'internal_error';

export function createBusinessApiServer(dependencies: ApiDependencies): Server {
  const server = createServer({ maxHeaderSize: 16 * 1024, requestTimeout: 15_000 }, (request, response) => {
    void handleRequest(request, response, dependencies);
  });
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

async function handleRequest(request: IncomingMessage, response: ServerResponse, dependencies: ApiDependencies): Promise<void> {
  const requestId = randomUUID();
  response.setHeader('x-request-id', requestId);
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('referrer-policy', 'no-referrer');

  try {
    const url = new URL(request.url ?? '/', 'http://businessos.internal');
    if (url.pathname === '/api/v1/health' && request.method === 'GET') {
      sendJson(response, 200, { status: 'ok', requestId });
      return;
    }
    if (url.pathname === '/api/v1/ready' && request.method === 'GET') {
      await dependencies.checkDatabase();
      sendJson(response, 200, { status: 'ready', requestId });
      return;
    }
    if (url.pathname === '/api/v1/context' && request.method === 'GET') {
      const principal = await resolveRequestPrincipal(
        request.headers.cookie,
        readSingleHeader(request, 'x-businessos-organization-id'),
        dependencies.identity,
      );
      assertPermission(principal.role, 'workspace:read');
      sendJson(response, 200, {
        requestId,
        user: principal.user,
        organization: principal.organization,
        membership: { organizationId: principal.organizationId, role: principal.role },
      });
      return;
    }
    if (url.pathname.startsWith('/api/v1/') && request.method !== 'GET') {
      sendError(response, 405, 'method_not_allowed', 'Metode permintaan tidak didukung.', requestId);
      return;
    }
    sendError(response, 404, 'not_found', 'Endpoint tidak ditemukan.', requestId);
  } catch (error) {
    if (error instanceof IdentityRequestError) {
      const code: ApiErrorCode = error.code;
      sendError(response, error.status, code, error.message, requestId);
      return;
    }
    dependencies.logError?.({ requestId, errorName: error instanceof Error ? error.name : 'UnknownError' });
    if (request.url?.split('?')[0] === '/api/v1/ready') {
      sendError(response, 503, 'database_unavailable', 'Database belum siap.', requestId);
      return;
    }
    sendError(response, 500, 'internal_error', 'Terjadi kesalahan internal.', requestId);
  }
}

function readSingleHeader(request: IncomingMessage, headerName: string): string | undefined {
  const values = request.headers[headerName];
  if (Array.isArray(values)) throw new IdentityRequestError(400, 'invalid_organization', 'Header organisasi tidak valid.');
  return values;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function sendError(response: ServerResponse, status: number, code: ApiErrorCode, message: string, requestId: string): void {
  sendJson(response, status, { error: { code, message, requestId } });
}
