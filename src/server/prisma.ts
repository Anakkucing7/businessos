import { attachDatabasePool } from '@vercel/functions';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client';

export function createPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error('DATABASE_URL is required before starting the production API.');
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('DATABASE_URL must include a PostgreSQL host and database name.');
  }
  const connectionLimit = Number(url.searchParams.get('connection_limit') || process.env.DATABASE_POOL_MAX || 3);
  if (!Number.isInteger(connectionLimit) || connectionLimit < 1 || connectionLimit > 20) {
    throw new Error('PostgreSQL pool size must be between 1 and 20.');
  }
  const pool = new Pool({
    connectionString,
    max: connectionLimit,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 10_000,
  });
  pool.on('error', (error) => {
    process.stderr.write(`BusinessOS PostgreSQL pool error: ${error.name}\n`);
  });
  if (process.env.VERCEL) attachDatabasePool(pool);
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

const globalPrisma = globalThis as typeof globalThis & { businessOsPrisma?: PrismaClient };

// Keep health-only imports available in tests and during Vercel bundle analysis.
// A real connection is still required by /ready and every data operation.
const connectionString = process.env.DATABASE_URL ?? process.env.POSTGRES_TEST_DATABASE_URL ?? 'postgresql://businessos:local-businessos-password-change-me@127.0.0.1:54329/businessos_dev';
export const prisma = globalPrisma.businessOsPrisma ?? createPrismaClient(connectionString);

if (process.env.NODE_ENV !== 'production') globalPrisma.businessOsPrisma = prisma;
