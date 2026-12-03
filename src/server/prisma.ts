import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';

export function createPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error('DATABASE_URL is required before starting the production API.');
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL must be a valid MySQL or MariaDB URL.');
  }
  if (!['mysql:', 'mariadb:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('DATABASE_URL must include a MySQL or MariaDB host and database name.');
  }
  const connectionLimit = Number(url.searchParams.get('connection_limit') || 10);
  if (!Number.isInteger(connectionLimit) || connectionLimit < 1 || connectionLimit > 100) {
    throw new Error('DATABASE_URL connection_limit must be between 1 and 100.');
  }
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit,
    connectTimeout: 3_000,
    acquireTimeout: 3_000,
    socketTimeout: 5_000,
  });
  return new PrismaClient({ adapter });
}

const globalPrisma = globalThis as typeof globalThis & { businessOsPrisma?: PrismaClient };

export const prisma = globalPrisma.businessOsPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalPrisma.businessOsPrisma = prisma;
