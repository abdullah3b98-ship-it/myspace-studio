import { query } from '../db/pool.js';

export async function logActivity(userId: string, action: string, targetType: string | null, targetId: string | null, targetName: string | null, details: Record<string, unknown> = {}) {
  try {
    await query('insert into activity_logs (user_id, action, target_type, target_id, target_name, details) values ($1,$2,$3,$4,$5,$6)',
      [userId, action, targetType, targetId, targetName, JSON.stringify(details)]);
  } catch (e) {
    console.error('[activity] failed', (e as Error).message);
  }
}
