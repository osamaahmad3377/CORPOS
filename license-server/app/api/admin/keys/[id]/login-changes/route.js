import { adminHandler, adminJson, readAdminBody, adminIp } from '@/lib/admin.js';
import { createLoginChange } from '@/lib/logins.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// New password / temporary password / new email for a shop user.
export const POST = adminHandler(async (req, { params }) => {
  const { id } = await params;
  const result = await createLoginChange(id, await readAdminBody(req), adminIp(req));
  return adminJson({ ok: true, ...result });
});
