import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  sqliteConfigured?: boolean;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

globalForPrisma.prisma = prisma;

/**
 * Configure SQLite pragmas once per process for concurrent read/write stability.
 */
export async function ensureSqlitePragmas(): Promise<void> {
  if (globalForPrisma.sqliteConfigured) return;
  globalForPrisma.sqliteConfigured = true;
  try {
    await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
    await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
    await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
    await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
  } catch (error) {
    globalForPrisma.sqliteConfigured = false;
    console.warn('[prisma] Failed to apply SQLite pragmas:', error);
  }
}

void ensureSqlitePragmas();
