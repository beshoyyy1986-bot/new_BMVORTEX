import { useState } from 'react';
import PropTypes from 'prop-types';

/**
 * Shared "connect via BM Capture extension" panel.
 *
 * Replaces every old cookies-paste textarea. The user:
 *   1. opens business.facebook.com, clicks the BM Capture extension icon,
 *      which copies one JSON "snapshot" object to the clipboard,
 *   2. comes back here and presses "لصق من الإضافة" (Paste from extension),
 *   3. this component sends that snapshot to /api/meta-session/resolve,
 *      which returns the user's Business Managers + ad accounts in one shot.
 *
 * No cookies are typed by hand, no Business/Account ID is typed by hand, and
 * the server never launches a browser — it's a plain fetch to Graph API with
 * the access token the extension already pulled out of the live page.
 *
 * Renders the connect UI itself and, once resolved, exposes the result via
 * onResolved({ snapshot, businesses, adAccounts, userName }) so the parent
 * tool can fill its own "pick a business" / "pick an ad account" selects.
 */

const C = {
  panel: '#171c25', input: '#232a38', border: '#3d4757',
  gold: '#f59e0b', goldH: '#d97706', goldGlow: 'rgba(245,158,11,0.18)',
  green: '#22c55e', red: '#ef4444', cyan: '#22d3ee', warn: '#f59e0b',
  text: '#eef2f8', textSub: '#c3cddd', textMuted: '#99a5ba',
};
const labelCls = { fontSize: 12.5, fontWeight: 700, color: C.textSub, display: 'block', marginBottom: 5, fontFamily: "'Share Tech Mono',monospace", letterSpacing: '.06em' };

function StatusLine({ type = 'info', children }) {
  const clr = type === 'success' ? C.green : type === 'error' ? C.red : type === 'warn' ? C.warn : C.cyan;
  return (
    <div style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${clr}33`, background: `${clr}11`, fontSize: 12, color: clr, fontFamily: "'Share Tech Mono',monospace", lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      {children}
    </div>
  );
}
StatusLine.propTypes = { type: PropTypes.string, children: PropTypes.node };

export default function SnapshotCapture({ onResolved, label = 'مصدر البيانات' }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [connected, setConnected] = useState(null); // { userName, bizCount, accCount }

  async function handlePaste() {
    setLoading(true);
    setStatus({ type: 'info', msg: '⟳ جاري القراءة من الحافظة...' });
    let snapshot;
    try {
      const text = await navigator.clipboard.readText();
      snapshot = JSON.parse(text);
    } catch {
      setStatus({ type: 'error', msg: '✗ الحافظة لا تحتوي على بيانات صالحة — افتح business.facebook.com واضغط أيقونة BM Capture أولاً، ثم ارجع هنا واضغط الزر' });
      setLoading(false);
      return;
    }
    if (!snapshot?.token && !snapshot?.dtsg) {
      setStatus({ type: 'error', msg: '✗ البيانات الملصوقة ليست سنابشوت BM Capture صالح' });
      setLoading(false);
      return;
    }

    setStatus({ type: 'info', msg: '⟳ جاري جلب الحافظات والحسابات...' });
    try {
      const r = await fetch('/api/meta-session/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot }),
      });
      const d = await r.json();
      if (!d.ok) {
        setStatus({ type: 'error', msg: '✗ ' + d.reason });
        setConnected(null);
        setLoading(false);
        return;
      }
      setConnected({ userName: d.userName, bizCount: d.businesses.length, accCount: d.adAccounts.length });
      setStatus({ type: 'success', msg: `✓ متصل${d.userName ? ' — ' + d.userName : ''} · ${d.businesses.length} حافظة · ${d.adAccounts.length} حساب إعلاني` });
      onResolved({ snapshot, businesses: d.businesses, adAccounts: d.adAccounts, userName: d.userName });
    } catch (e) {
      setStatus({ type: 'error', msg: '✗ ' + e.message });
      setConnected(null);
    }
    setLoading(false);
  }

  return (
    <div style={{ background: C.panel, border: `1px solid rgba(245,158,11,0.45)`, borderRadius: 12, padding: 14, boxShadow: '0 1px 2px rgba(0,0,0,0.45), 0 6px 18px -8px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.05)' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.gold, letterSpacing: '.08em', marginBottom: 6, fontFamily: "'Share Tech Mono',monospace" }}>◈ {label}</div>
      <label style={labelCls}>
        1) افتح business.facebook.com وسجّل دخولك · 2) اضغط أيقونة إضافة BM Capture · 3) ارجع هنا واضغط الزر تحت
      </label>
      <button onClick={handlePaste} disabled={loading} style={{ width: '100%', padding: '9px', borderRadius: 8, border: 'none', background: `linear-gradient(135deg,${C.gold},${C.goldH})`, color: '#111', fontWeight: 800, fontSize: 12.5, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1, boxShadow: `0 2px 14px ${C.goldGlow}` }}>
        {loading ? '⟳ جاري الاتصال...' : connected ? '🔄 إعادة اللصق من الإضافة' : '📋 لصق من إضافة BM Capture'}
      </button>
      {status && <div style={{ marginTop: 8 }}><StatusLine type={status.type}>{status.msg}</StatusLine></div>}
    </div>
  );
}
SnapshotCapture.propTypes = { onResolved: PropTypes.func.isRequired, label: PropTypes.string };
