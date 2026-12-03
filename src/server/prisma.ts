import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';

function createAdapter() {
  const value = process.env.DATABASE_URL;
  if (!value) throw new Error('DATABASE_URL is required before opening a database connection.');
  const url = new URL(value);
  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ''),
    connectionLimit: Number(url.searchParams.get('connection_limit') || 10),
  });
}

const globalPrisma = globalThis as typeof globalThis & { businessOsPrisma?: PrismaClient };

export const prisma = globalPrisma.businessOsPrisma ?? new PrismaClient({ adapter: createAdapter() });

if (process.env.NODE_ENV !== 'production') globalPrisma.businessOsPrisma = prisma;
