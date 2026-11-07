// Shown over everything after someone logs in with a temporary password
// (set by CorePOS support): they must choose their own before using the POS.
import { useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/i18n';
import { passwordOk, PasswordRules } from '../pages/users/PasswordRules';
import { Button, ErrorBox, Field, Input, useToast } from './ui';

export default function MustChangePassword() {
  const t = useT();
  const toast = useToast();
  const { user, setUser, logout } = useAuth();
  const [form, setForm] = useState({ current_password: '', new_password: '', new_password_confirmation: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k) => errors[k]?.[0];

  const submit = async (e) => {
    e.preventDefault();
    setErrors({}); setError(null);
    if (!passwordOk(form.new_password)) return setErrors({ new_password: [t('This password is too weak. Follow the rules below.')] });
    if (form.new_password !== form.new_password_confirmation) return setErrors({ new_password_confirmation: [t('The two passwords are not the same.')] });
    if (form.new_password === form.current_password) return setErrors({ new_password: [t('Choose a new password, not the same as the old one.')] });
    setBusy(true);
    try {
      await api.post('/auth/change-password', form);
      setUser({ ...user, must_change_password: false });
      toast(t('Your password is saved.'));
    } catch (ex) {
      setErrors(ex.errors || {});
      setError(ex);
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="must-change-title">
      <form onSubmit={submit} className="glass-strong w-full max-w-md space-y-4 rounded-[28px] p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700"><KeyRound className="size-6" /></span>
          <h2 id="must-change-title" className="text-xl font-bold text-slate-900">{t('Choose your own password')}</h2>
        </div>
        <p className="text-[15px] text-slate-600">{t('You signed in with a temporary password given by support. Choose your own password now — only you will know it.')}</p>
        {error && !Object.keys(errors).length && <ErrorBox error={error} />}
        <Field label={t('Temporary password (the one you just used)')} required error={err('current_password')}>
          <Input type="password" autoFocus value={form.current_password} onChange={set('current_password')} autoComplete="current-password" required />
        </Field>
        <Field label={t('New password')} required error={err('new_password')}>
          <Input type="password" value={form.new_password} onChange={set('new_password')} autoComplete="new-password" required />
          <PasswordRules value={form.new_password} />
        </Field>
        <Field label={t('Type new password again')} required error={err('new_password_confirmation')}>
          <Input type="password" value={form.new_password_confirmation} onChange={set('new_password_confirmation')} autoComplete="new-password" required />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="ghost" icon={LogOut} onClick={logout}>{t('Sign out')}</Button>
          <Button type="submit" size="lg" icon={KeyRound} loading={busy}>{t('Save my password')}</Button>
        </div>
      </form>
    </div>
  );
}
