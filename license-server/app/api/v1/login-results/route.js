import { publicHandler, readJsonBody, clientIp, ok, preflight } from '@/lib/api.js';
import { parseLicenseRequest, loginResults } from '@/lib/licensing.js';
import { parseResults } from '@/lib/logins.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The POS reports whether it applied the login changes it was given.
export const POST = publicHandler(async (req) => {
  const body = await readJsonBody(req);
  await loginResults({ ...parseLicenseRequest(body), results: parseResults(body.results), ip: clientIp(req) });
  return ok();
});

export function OPTIONS() {
  return preflight();
}
