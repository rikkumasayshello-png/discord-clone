import { generateSnowflake } from '@nova/shared';
import { prisma } from './db';

/**
 * Append-only platform audit log. Only ever inserts; there is no update or delete path.
 * Records the actor, action, target, before/after diff and the request IP.
 */
export async function writePlatformAudit(entry: {
  req?: { ip?: string; headers?: Record<string, any>; socket?: { remoteAddress?: string | null } } | null;
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
}) {
  try {
    const forwarded = entry.req?.headers?.['x-forwarded-for'];
    const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') || entry.req?.ip || entry.req?.socket?.remoteAddress || '';
    await prisma.platformAuditLog.create({
      data: {
        id: generateSnowflake(),
        actorId: entry.actorId ?? null,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        before: (entry.before ?? null) as any,
        after: (entry.after ?? null) as any,
        ip: ip.replace(/^::ffff:/, ''),
      },
    });
  } catch (err) {
    console.warn('[platform-audit] failed to write entry', (err as Error).message);
  }
}
