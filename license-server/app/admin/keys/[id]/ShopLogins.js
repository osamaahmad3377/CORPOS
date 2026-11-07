'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import CopyButton from '../../CopyButton.js';
import { adminFetch } from '../../api.js';

// Shop logins reported by each computer, and changing one: a temporary
// password (shown once), a password you choose, and/or a new email. The
// computer picks the change up at its next check-in.
const STATUS = {
  pending: ['waiting', 'Waiting for the computer'],
  delivered: ['waiting', 'Sent — waiting for the result'],
  applied: ['applied', 'Applied ✓'],
  failed: ['failed', 'Failed'],
  cancelled: ['cancelled', 'Cancelled'],
  expired: ['expired-change', 'Expired (computer did not check in)'],
};

function describe(c) {
  const parts = [];
  if (c.password === 'temporary') parts.push('temporary password');
  if (c.password === 'set') parts.push(c.temporary ? 'new password (must change at login)' : 'new password');
  if (c.new_email) parts.push(`email → ${c.new_email}`);
  return parts.join(', ') || '—';
}

function ChangeForm({ keyId, activationId, shop, user, onDone, onCancel }) {
  const [mode, setMode] = useState('temporary');
  const [password, setPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await adminFetch(`/api/admin/keys/${keyId}/login-changes`, {
        method: 'POST',
        body: {
          activation_id: activationId, business_id: shop.id, user_id: user.id,
          new_email: newEmail, password_mode: mode, password: mode === 'set' ? password : undefined,
          temporary: mode === 'none' ? false : mustChange,
        },
      });
      onDone({ shop, user, password: res.password, newEmail: res.change.new_email });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-box stack" onSubmit={submit}>
      <strong>Change login of {user.name} ({user.email}) — {shop.name}</strong>
      {error && <div className="alert error">{error}</div>}
      <div className="stack">
        <label className="check"><input type="radio" name="mode" checked={mode === 'temporary'} onChange={() => setMode('temporary')} /> Generate a temporary password <span className="muted">(recommended)</span></label>
        <label className="check"><input type="radio" name="mode" checked={mode === 'set'} onChange={() => setMode('set')} /> Set a password</label>
        {mode === 'set' && (
          <label className="field">
            <span>New password — 8+ characters with a capital, a small letter and a number</span>
            <input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} maxLength={72} />
          </label>
        )}
        <label className="check"><input type="radio" name="mode" checked={mode === 'none'} onChange={() => setMode('none')} /> Keep the password (change only the email)</label>
        {mode !== 'none' && (
          <label className="check"><input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask them to choose their own password after logging in</label>
        )}
      </div>
      <label className="field">
        <span>New email (optional)</span>
        <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder={user.email} maxLength={255} />
      </label>
      <div className="row wrap">
        <button className="btn primary" disabled={busy}>{busy ? 'Sending...' : 'Send to this computer'}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function ShopLogins({ keyId, activations, changes }) {
  const router = useRouter();
  const [open, setOpen] = useState(null); // `${activationId}:${shopId}:${userId}`
  const [sent, setSent] = useState(null);
  const [error, setError] = useState('');
  const active = activations.filter((a) => a.active);

  async function cancel(c) {
    if (!window.confirm(`Cancel the change for ${c.user_email}?`)) return;
    setError('');
    try {
      await adminFetch(`/api/admin/keys/${keyId}/login-changes/${c.id}/cancel`, { method: 'POST', body: {} });
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="card">
      <h2>Shop logins</h2>
      <p className="muted small">
        Each computer reports its shops and admin users when it checks in (at start and every few hours while online).
        A change is applied at its next check-in and expires after 7 days. Passwords are never shown by the computer.
      </p>
      {error && <div className="alert error">{error}</div>}

      {sent && (
        <div className="alert success stack">
          <div>Sent for <strong>{sent.user.name}</strong> ({sent.shop.name}). It is applied when the computer next checks in — CorePOS open and online, or restarted.</div>
          {sent.password && (
            <div className="row wrap">
              <span>Temporary password:</span>
              <span className="temp-pass mono">{sent.password}</span>
              <CopyButton text={sent.password} label="Copy" />
            </div>
          )}
          {sent.password && <div className="small">Shown only now — tell the shop. Login email: <strong>{sent.newEmail || sent.user.email}</strong></div>}
        </div>
      )}

      {active.length === 0 && <p className="muted">No active computer.</p>}
      {active.map((a) => (
        <div key={a.id} className="stack shop-block">
          <div>
            <strong>{a.machine_name || 'Unnamed computer'}</strong>{' '}
            <span className="muted small">{a.shops_at ? `· reported ${a.shops_at}` : ''}</span>
          </div>
          {!a.shops ? (
            <p className="muted small">This computer has not reported its shop logins yet. It does at its next check-in, after updating CorePOS to the version with this feature.</p>
          ) : a.shops.length === 0 ? (
            <p className="muted small">No shop set up on this computer yet.</p>
          ) : a.shops.map((shop) => (
            <div key={shop.id} className="stack">
              <div className="small"><strong>{shop.name || `Shop #${shop.id}`}</strong></div>
              <div className="table-wrap">
                <table className="table responsive">
                  <thead><tr><th>Admin user</th><th>Login email</th><th></th></tr></thead>
                  <tbody>
                    {shop.users.map((u) => {
                      const id = `${a.id}:${shop.id}:${u.id}`;
                      return (
                        <tr key={u.id} className={u.active ? '' : 'dim'}>
                          <td data-label="Admin user">{u.name}{!u.active && <span className="muted small"> (switched off)</span>}</td>
                          <td data-label="Login email" className="mono small break">{u.email}</td>
                          <td className="actions">
                            <button className="btn small" onClick={() => { setSent(null); setOpen(open === id ? null : id); }}>Change login</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {shop.users.map((u) => open === `${a.id}:${shop.id}:${u.id}` && (
                <ChangeForm key={u.id} keyId={keyId} activationId={a.id} shop={shop} user={u}
                  onCancel={() => setOpen(null)}
                  onDone={(s) => { setOpen(null); setSent(s); router.refresh(); }} />
              ))}
            </div>
          ))}
        </div>
      ))}

      {changes.length > 0 && (
        <div className="stack" style={{ marginTop: 18 }}>
          <strong>Login changes</strong>
          <div className="table-wrap">
            <table className="table responsive">
              <thead><tr><th>Made</th><th>Shop / user</th><th>Change</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {changes.map((c) => {
                  const [cls, label] = STATUS[c.status === 'pending' && c.delivered_at ? 'delivered' : c.status] || ['', c.status];
                  return (
                    <tr key={c.id}>
                      <td data-label="Made" className="small nowrap">{c.created_at}</td>
                      <td data-label="Shop / user"><div className="small">{c.business_name}</div><div className="mono small break">{c.user_email}</div></td>
                      <td data-label="Change" className="small">{describe(c)}</td>
                      <td data-label="Status">
                        <span className={`badge ${cls}`}>{label}</span>
                        {c.finished_at && c.status !== 'cancelled' && <div className="muted small">{c.finished_at}</div>}
                        {c.error && <div className="small" style={{ color: 'var(--danger)' }}>{c.error}</div>}
                      </td>
                      <td className="actions">{c.status === 'pending' && <button className="btn small" onClick={() => cancel(c)}>Cancel</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
