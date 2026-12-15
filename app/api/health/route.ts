import { jsonNoStore } from '@/lib/api-response';
import { prisma } from '@/lib/prisma';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return jsonNoStore({ status: 'ok' }, { status: 200 });
  } catch (error) {
    console.error('[api:health] Database connectivity check failed:', error);
    return jsonNoStore({ status: 'error' }, { status: 503 });
  }
}
