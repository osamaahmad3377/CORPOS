// Shop logins: each computer reports its shops and their admin users
// (never passwords) when it checks in; from the dashboard you can then set
// a new password, a temporary one, or a new email for one of those users.
// The change is delivered at the computer's next check-in, signed for that
// computer only, and the computer reports back whether it was applied.
import { query } from './db.js';
import { audit } from './audit.js';
import { AdminError, getKeyById } from './admin.js';
import { signLoginChange, sealSecret, openSecret, generateTempPassword, unixNow } from './crypto.js';

export const CHANGE_DAYS = 7;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const posInt = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** The shops list sent by the computer, cleaned. undefined = not sent (older app). */
export function parseShops(v) {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 20).map((b) => ({
    id: posInt(b?.id),
    name: text(b?.name, 120),
    users: (Array.isArray(b?.users) ? b.users : []).slice(0, 10).map((u) => ({
      id: posInt(u?.id),
      name: text(u?.name, 120),
      email: text(u?.email, 255),
      active: u?.active !== false,
    })).filter((u) => u.id && u.email),
  })).filter((b) => b.id);
}

/** Results sent back by the computer: [{ id, ok, error }]. */
export function parseResults(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 50).map((r) => ({ id: posInt(r?.id), ok: r?.ok === true, error: text(r?.error, 500) || null })).filter((r) => r.id);
}

/** Same rule as the POS: 8+ characters with upper case, lower case and a number. */
function checkPassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 72) throw new AdminError(400, 'The password must be 8 to 72 characters.');
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p)) {
    throw new AdminError(400, 'The password needs a capital letter, a small letter and a number (the POS requires this).');
  }
  return p;
}

function publicRow(r) {
  const expired = r.status === 'pending' && new Date(r.expires_at).getTime() <= Date.now();
  return {
    id: r.id,
    activation_id: r.activation_id,
    business_id: r.business_id,
    business_name: r.business_name || '',
    user_id: r.user_id,
    user_name: r.user_name || '',
    user_email: r.user_email,
    new_email: r.new_email || '',
    password: r.password_kind,
    temporary: r.temporary,
    status: expired ? 'expired' : r.status,
    error: r.error || '',
    created_at: r.created_at,
    expires_at: r.expires_at,
    delivered_at: r.delivered_at,
    finished_at: r.finished_at,
  };
}

const LIST_COLUMNS = `id, activation_id, business_id, business_name, user_id, user_name, user_email, new_email,
  password_kind, temporary, status, error, created_at, expires_at, delivered_at, finished_at`;

export async function listLoginChanges(keyId) {
  // passwords of changes that ran out are wiped
  await query(
    `UPDATE login_changes SET password_enc = NULL
      WHERE license_key_id = $1 AND status = 'pending' AND expires_at <= now() AND password_enc IS NOT NULL`,
    [keyId]
  );
  const rows = await query(
    `SELECT ${LIST_COLUMNS} FROM login_changes WHERE license_key_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`,
    [keyId]
  );
  return rows.map(publicRow);
}

/**
 * body: { activation_id, business_id, user_id, new_email?, password_mode: 'temporary' | 'set' | 'none',
 *         password?, temporary? (ask to choose own password at first login) }
 * Returns { change, password } — password only when it was generated here
 * (shown once so you can tell the shop).
 */
export async function createLoginChange(keyId, body, ip) {
  const key = await getKeyById(keyId);
  if (!key) throw new AdminError(404, 'Key not found.');
  const act = (
    await query(`SELECT * FROM activations WHERE id = $1 AND license_key_id = $2`, [posInt(body.activation_id), key.id])
  )[0];
  if (!act) throw new AdminError(404, 'Computer not found.');
  if (act.deactivated_at) throw new AdminError(400, 'This computer is deactivated, so it will not check in.');

  const shops = Array.isArray(act.shops) ? act.shops : [];
  const shop = shops.find((b) => b.id === posInt(body.business_id));
  const user = shop?.users?.find((u) => u.id === posInt(body.user_id));
  if (!shop || !user) throw new AdminError(400, 'That shop user was not reported by this computer. Wait for its next check-in.');

  let newEmail = text(body.new_email, 255).toLowerCase() || null;
  if (newEmail && !EMAIL_RE.test(newEmail)) throw new AdminError(400, 'The new email is not valid.');
  if (newEmail && newEmail === user.email.toLowerCase()) newEmail = null;

  const mode = ['temporary', 'set', 'none'].includes(body.password_mode) ? body.password_mode : 'none';
  const password = mode === 'temporary' ? generateTempPassword() : mode === 'set' ? checkPassword(body.password) : null;
  const temporary = mode === 'temporary' ? body.temporary !== false : mode === 'set' && body.temporary === true;
  if (!newEmail && !password) throw new AdminError(400, 'Choose a new password or a new email.');

  // a newer change for the same person replaces one still waiting
  await query(
    `UPDATE login_changes SET status = 'cancelled', password_enc = NULL, finished_at = now(), error = 'Replaced by a newer change'
      WHERE activation_id = $1 AND business_id = $2 AND user_id = $3 AND status = 'pending'`,
    [act.id, shop.id, user.id]
  );
  const row = (
    await query(
      `INSERT INTO login_changes
         (license_key_id, activation_id, business_id, business_name, user_id, user_name, user_email,
          new_email, password_enc, password_kind, temporary, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now() + make_interval(days => $12))
       RETURNING ${LIST_COLUMNS}`,
      [key.id, act.id, shop.id, shop.name, user.id, user.name, user.email, newEmail,
       password ? sealSecret(password) : null, mode === 'none' ? 'none' : mode, temporary, CHANGE_DAYS]
    )
  )[0];
  await audit(key.id, 'login_change', {
    by: 'admin', change_id: row.id, machine_id: act.machine_id, shop: shop.name, user: user.email,
    new_email: newEmail, password: mode === 'none' ? 'none' : mode === 'temporary' ? 'temporary' : temporary ? 'set (temporary)' : 'set',
  }, ip);
  return { change: publicRow(row), password: mode === 'temporary' ? password : null };
}

export async function cancelLoginChange(keyId, changeId, ip) {
  const rows = await query(
    `UPDATE login_changes SET status = 'cancelled', password_enc = NULL, finished_at = now()
      WHERE id = $1 AND license_key_id = $2 AND status = 'pending' RETURNING id, user_email`,
    [posInt(changeId), posInt(keyId)]
  );
  if (!rows.length) throw new AdminError(400, 'This change is no longer waiting (already applied, failed or cancelled).');
  await audit(Number(keyId), 'login_change_cancelled', { by: 'admin', change_id: rows[0].id, user: rows[0].user_email }, ip);
}

/** Store what the computer reported (only when it sent the list). */
export async function saveShops(activationId, shops) {
  if (shops === undefined) return;
  await query(`UPDATE activations SET shops = $2::jsonb, shops_at = now() WHERE id = $1`, [activationId, JSON.stringify(shops)]);
}

/** Signed changes waiting for this computer. */
export async function pendingChanges(lic, activationId, machineId) {
  const rows = await query(
    `UPDATE login_changes SET delivered_at = COALESCE(delivered_at, now())
      WHERE activation_id = $1 AND status = 'pending' AND expires_at > now()
      RETURNING *`,
    [activationId]
  );
  return rows.map((r) => signLoginChange({
    v: 1,
    type: 'login_change',
    id: r.id,
    key: lic.key,
    machine_id: machineId,
    business_id: r.business_id,
    user_id: r.user_id,
    user_email: r.user_email,
    new_email: r.new_email || null,
    new_password: openSecret(r.password_enc),
    temporary: r.temporary,
    issued_at: unixNow(),
    expires_at: Math.floor(new Date(r.expires_at).getTime() / 1000),
  }));
}

/** The computer applied (or could not apply) changes. */
export async function recordResults(lic, activationId, results, ip) {
  for (const r of results) {
    const rows = await query(
      `UPDATE login_changes
          SET status = $3, error = $4, password_enc = NULL, finished_at = now()
        WHERE id = $1 AND activation_id = $2 AND status = 'pending'
        RETURNING id, user_email, new_email`,
      [r.id, activationId, r.ok ? 'applied' : 'failed', r.ok ? null : r.error || 'Could not apply']
    );
    if (rows.length) {
      await audit(lic.id, r.ok ? 'login_change_applied' : 'login_change_failed', { change_id: r.id, user: rows[0].user_email, new_email: rows[0].new_email, error: r.ok ? undefined : r.error }, ip);
    }
  }
}
