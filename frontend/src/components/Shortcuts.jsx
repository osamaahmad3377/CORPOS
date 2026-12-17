// Keyboard shortcuts for the whole app, and the bar at the bottom that lists
// them. Menu pages open with Alt + a letter. Buttons opt in with
// data-shortcut="F6" (or "save"): the key clicks that button, so it can never
// do anything the button itself would not. While a dialog is open only the
// buttons inside it respond.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Keyboard } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useShop } from '../lib/shop';
import { useT } from '../lib/i18n';
import { Modal, useConfirm } from './ui';

const PAGE_KEYS = {
  '/': 'H', '/pos': 'S', '/sales': 'B', '/customers': 'C', '/quotations': 'Q', '/cash': 'D',
  '/products': 'I', '/categories': 'G', '/barcodes': 'L',
  '/purchases': 'P', '/inventory': 'K', '/suppliers': 'U',
  '/dashboard': 'T', '/expenses': 'E', '/offers': 'O', '/reports': 'R', '/users': 'F', '/activity': 'A', '/settings': 'X',
  '/kitchen': 'N', '/deliveries': 'V', '/reservations': 'J', '/waiters': 'W', '/riders': 'Y', '/kitchen-stock': 'M',
};

const mac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
const ALT = mac ? '⌥' : 'Alt';
const CTRL = mac ? '⌘' : 'Ctrl';

const POS_KEYS = [
  ['F2', 'Scan or search an item'],
  ['F4', 'Save for later'],
  ['F6', 'Saved bills'],
  ['F7', 'Choose customer'],
  ['F8', 'Take payment'],
  ['F9', 'Clear the bill'],
];

const visible = (el) => !el.disabled && el.getClientRects().length > 0;
const topModal = () => [...document.querySelectorAll('[data-modal-open="true"]')].at(-1);

function Key({ children }) {
  return <kbd dir="ltr" className="inline-block min-w-6 rounded-md border border-slate-900/15 bg-white px-1.5 text-center font-mono text-[11px] font-semibold leading-5 text-slate-700 shadow-sm">{children}</kbd>;
}

export default function Shortcuts({ sections }) {
  const t = useT();
  const { can } = useAuth();
  const shop = useShop();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const confirm = useConfirm();
  const [help, setHelp] = useState(false);

  const pages = sections.flatMap((s) => s.items)
    .filter((i) => PAGE_KEYS[i.to] && (!i.when || i.when(shop)))
    .filter((i) => !i.perm || [].concat(i.perm).some((p) => can(p)));

  useEffect(() => {
    const onKey = (e) => {
      // Ctrl+Enter is taken first: search boxes handle a plain Enter themselves
      const saveKey = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter';
      if (e.repeat || (e.defaultPrevented && !saveKey)) return;
      const modal = topModal();
      const root = modal || document.querySelector('main');
      const find = (sel) => [...(root?.querySelectorAll(sel) || [])].filter(visible);
      const press = (el) => { e.preventDefault(); el.click(); };

      if (e.key === 'F1') { e.preventDefault(); if (!modal) setHelp(true); return; }
      if (e.key === 'F3' && !modal) {
        const box = find('input:not([type]), input[type="text"], input[type="search"]')[0];
        if (box) { e.preventDefault(); box.focus(); box.select(); }
        return;
      }
      if (saveKey) {
        e.stopPropagation();
        const el = find('[data-shortcut="save"]')[0] || (modal && find('button.btn-jewel').at(-1));
        if (el) press(el);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !modal) {
        if (e.code === 'KeyZ') {
          const el = find('[data-page-actions] .btn-jewel').at(-1);
          if (el) press(el);
          return;
        }
        const page = pages.find((p) => e.code === `Key${PAGE_KEYS[p.to]}`);
        if (page) { e.preventDefault(); navigate(page.to); }
        return;
      }
      if (/^F\d+$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const el = find(`[data-shortcut="${e.key}"]`)[0];
        if (!el) return;
        if (el.dataset.shortcutConfirm) {
          e.preventDefault();
          confirm({ title: el.dataset.shortcutConfirm, danger: true, confirmLabel: t('Clear') }).then((ok) => { if (ok) el.click(); });
        } else press(el);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const common = [
    ['F3', 'Search on this page'],
    [`${ALT} Z`, 'Add new on this page'],
    [`${CTRL} Enter`, 'Save'],
    ['Esc', 'Close a window'],
    ['F1', 'All shortcuts'],
  ];
  const bar = pathname === '/pos'
    ? POS_KEYS
    : [...common.slice(0, 4), ...pages.filter((p) => ['/pos', '/products', '/purchases'].includes(p.to)).map((p) => [`${ALT} ${PAGE_KEYS[p.to]}`, p.label])];

  const group = (title, rows) => (
    <section>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      <ul className="divide-y divide-slate-900/5 rounded-2xl bg-slate-500/[0.05] px-3">
        {rows.map(([k, label]) => (
          <li key={k} className="flex items-center justify-between gap-3 py-2 text-sm text-slate-700"><span>{t(label)}</span><Key>{k}</Key></li>
        ))}
      </ul>
    </section>
  );

  return (
    <>
      <footer className="no-print hidden shrink-0 items-center gap-x-5 overflow-hidden whitespace-nowrap border-t border-[var(--glass-edge)] bg-[var(--glass-bg)] px-4 py-1.5 text-xs text-slate-500 md:flex">
        <button type="button" onClick={() => setHelp(true)} className="flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-0.5 font-semibold text-brand-700 hover:bg-brand-50">
          <Keyboard className="size-4" />{t('All shortcuts')}<Key>F1</Key>
        </button>
        {bar.map(([k, label]) => (
          <span key={k} className="flex items-center gap-1.5"><Key>{k}</Key>{t(label)}</span>
        ))}
      </footer>
      <Modal open={help} onClose={() => setHelp(false)} size="lg" title={t('Keyboard shortcuts')}>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-5">
            {group(t('Everywhere'), common)}
            {pages.some((p) => p.to === '/pos') && group(t('On the Sell screen'), POS_KEYS)}
          </div>
          {group(t('Open a page'), pages.map((p) => [`${ALT} ${PAGE_KEYS[p.to]}`, p.label]))}
        </div>
      </Modal>
    </>
  );
}
