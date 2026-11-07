import { publicHandler, readJsonBody, clientIp, ok, preflight } from '@/lib/api.js';
import { parseLicenseRequest, validate } from '@/lib/licensing.js';
import { parseShops, parseResults } from '@/lib/logins.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = publicHandler(async (req) => {
  const body = await readJsonBody(req);
  const { token, loginChanges } = await validate({
    ...parseLicenseRequest(body),
    shops: parseShops(body.shops),
    results: parseResults(body.login_results),
    ip: clientIp(req),
  });
  return ok({ license: token, login_changes: loginChanges });
});

export function OPTIONS() {
  return preflight();
}
