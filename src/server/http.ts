import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { IdentityRequestError, assertPermission, resolveRequestPrincipal, type IdentityRepository } from '../modules/identity/auth.js';

export type ApiDependencies = {
  identity: IdentityRepository;
  checkDatabase(): Promise<void>;
  domain?: (context: import('./domain-api.js').DomainApiContext) => Promise<boolean>;
  logError?: (event: { requestId: string; errorName: string }) => void;
};

type ApiErrorCode = 'not_found' | 'method_not_allowed' | 'unauthenticated' | 'forbidden' | 'invalid_organization' | 'invalid_request' | 'conflict' | 'insufficient_stock' | 'database_unavailable' | 'internal_error';

export class ApiDomainError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 413 | 415, readonly code: 'invalid_request' | 'not_found' | 'conflict' | 'insufficient_stock', message: string, readonly details?: unknown) {
    super(message);
    this.name = 'ApiDomainError';
  }
}

export function createBusinessApiServer(dependencies: ApiDependencies): Server {
  const server = createServer({ maxHeaderSize: 16 * 1024, requestTimeout: 15_000 }, createBusinessApiHandler(dependencies));
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

/** Shared HTTP handler for the standalone Node API and Vercel Node Functions. */
export function createBusinessApiHandler(dependencies: ApiDependencies) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    void handleRequest(request, response, dependencies);
  };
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
    if (url.pathname.startsWith('/api/v1/catalog/') || url.pathname.startsWith('/api/v1/inventory/')) {
      const principal = await resolveRequestPrincipal(
        request.headers.cookie,
        readSingleHeader(request, 'x-businessos-organization-id'),
        dependencies.identity,
      );
      if (request.method !== 'GET' && request.method !== 'HEAD') assertSameOrigin(request);
      const handled = await dependencies.domain?.({ request, response, requestId, principal, url });
      if (handled) return;
      if (!['GET', 'POST', 'PATCH'].includes(request.method ?? '')) {
        sendError(response, 405, 'method_not_allowed', 'Metode permintaan tidak didukung.', requestId);
        return;
      }
      sendError(response, 404, 'not_found', 'Endpoint tidak ditemukan.', requestId);
      return;
    }
    if (url.pathname.startsWith('/api/v1/') && request.method !== 'GET') {
      sendError(response, 405, 'method_not_allowed', 'Metode permintaan tidak didukung.', requestId);
      return;
    }
    sendError(response, 404, 'not_found', 'Endpoint tidak ditemukan.', requestId);
  } catch (error) {
    if (error instanceof ApiDomainError) {
      sendError(response, error.status, error.code, error.message, requestId, error.details);
      return;
    }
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

function assertSameOrigin(request: IncomingMessage): void {
  const origin = request.headers.origin;
  if (typeof origin !== 'string' || !request.headers.host) throw new IdentityRequestError(403, 'forbidden', 'Origin permintaan tidak dapat diverifikasi.');
  try {
    const parsed = new URL(origin);
    if (parsed.origin === 'null' || parsed.username || parsed.password || parsed.host !== request.headers.host || (parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search || parsed.hash) {
      throw new IdentityRequestError(403, 'forbidden', 'Origin permintaan tidak sesuai.');
    }
  } catch (error) {
    if (error instanceof IdentityRequestError) throw error;
    throw new IdentityRequestError(403, 'forbidden', 'Origin permintaan tidak valid.');
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function sendError(response: ServerResponse, status: number, code: ApiErrorCode, message: string, requestId: string, details?: unknown): void {
  sendJson(response, status, { error: { code, message, requestId, ...(details === undefined ? {} : { details }) } });
}
