import { adminHandler, adminJson, adminIp } from '@/lib/admin.js';
import { cancelLoginChange } from '@/lib/logins.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = adminHandler(async (req, { params }) => {
  const { id, changeId } = await params;
  await cancelLoginChange(id, changeId, adminIp(req));
  return adminJson({ ok: true });
});
