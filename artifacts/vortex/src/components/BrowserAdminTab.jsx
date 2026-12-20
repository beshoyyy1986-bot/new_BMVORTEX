import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient.js';
import { dateInputValue, fmtDate, fmtDateTime, timeLeftMs, toIsoOrNull } from '../lib/dates.js';

// Admin control surface for the Smart Browser engine. Everything here
// talks to the `smart-browser` Edge Function with the admin's JWT;
// provider API keys never leave the server (they are stored encrypted).

const SB_API_BASE = (
  import.meta.env.VITE_SMART_BROWSER_API_BASE ||
  'https://kzxsszdvhwoaasetauhj.supabase.co/functions/v1/smart-browser'
).replace(/\/$/, '');

async function parseResponse(r) {
  const raw = await r.text();
  let d;
  try { d = JSON.parse(raw); } catch {
    throw new Error(`Server error (HTTP ${r.status}): ${raw.slice(0, 200) || r.statusText}`);
  }
  if (!r.ok || !d.ok) throw new Error(d.error || `Request failed (HTTP ${r.status})`);
  return d;
}

async function authHeaders(extra = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Not signed in — please log in again.');
  return { ...extra, Authorization: `Bearer ${token}` };
}

// fetch() rejects with a bare TypeError ("Failed to fetch") whenever the
// request never reaches a CORS-compliant server — typically because the
// `smart-browser` Edge Function is not deployed yet (a 404 on the OPTIONS
// preflight fails the whole request) or CORS blocks the origin. Turn that
// into an actionable message instead of a mystery.
async function safeFetch(path, options) {
  try {
    return await fetch(`${SB_API_BASE}${path}`, options);
  } catch (e) {
    const err = new Error(
      'تعذّر الاتصال بسيرفر Smart Browser (Failed to fetch) — الدالة smart-browser غالباً غير منشورة على Supabase أو إعدادات CORS مش سماح للدومين. راجع docs/smart-browser-setup.md ثم أعد المحاولة.'
    );
    err.cause = e;
    throw err;
  }
}

const api = {
  async get(path) {
    return parseResponse(await safeFetch(path, { headers: await authHeaders() }));
  },
  async post(path, body) {
    return parseResponse(await safeFetch(path, {
      method: 'POST', headers: await authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body ?? {}),
    }));
  },
  async put(path, body) {
    return parseResponse(await safeFetch(path, {
      method: 'PUT', headers: await authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body ?? {}),
    }));
  },
  async patch(path, body) {
    return parseResponse(await safeFetch(path, {
      method: 'PATCH', headers: await authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body ?? {}),
    }));
  },
  async del(path) {
    return parseResponse(await safeFetch(path, { method: 'DELETE', headers: await authHeaders() }));
  },
};

// Small shared UI bits ------------------------------------------------------
const inputCls = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-slate-200 outline-none focus:border-emerald-500/40';
const btnGreen = 'rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors';
const btnGhost = 'rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10 disabled:opacity-50 transition-colors';

function Section({ title, desc, children }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-5">
      <h3 className="text-sm font-black text-slate-100">{title}</h3>
      {desc && <p className="mb-3 mt-0.5 text-[11px] text-slate-500">{desc}</p>}
      <div className={desc ? '' : 'mt-3'}>{children}</div>
    </div>
  );
}

function ErrorBox({ message }) {
  if (!message) return null;
  return <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-300">{message}</div>;
}

// ── 1. Global settings ──────────────────────────────────────────────────────
function SettingsSection({ showToast }) {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.get('/admin/settings');
      setS(d.settings ?? { enabled: true, max_session_min: 120, max_total_sessions: 0, watchdog_url: '' });
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true); setError('');
    try {
      await api.put('/admin/settings', {
        enabled: !!s.enabled,
        max_session_min: Number(s.max_session_min),
        max_total_sessions: Number(s.max_total_sessions),
        watchdog_url: s.watchdog_url ?? '',
      });
      showToast('Browser settings saved ✓');
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  if (!s) return (
    <Section title="Global Settings">
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
        {error ? <span>تعذّر تحميل الإعدادات</span> : <span>Loading…</span>}
        {error && <button onClick={load} className={btnGhost}>↻ إعادة المحاولة</button>}
      </div>
      <ErrorBox message={error} />
    </Section>
  );

  return (
    <Section title="Global Settings" desc="أقصى مدة للجلسة والحد الأقصى للجلسات على الموقع كله.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-slate-200">
          <input type="checkbox" checked={!!s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          الأداة مفعّلة
        </label>
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-500">أقصى مدة للجلسة (دقيقة)</label>
          <input type="number" min={1} value={s.max_session_min}
            onChange={(e) => setS({ ...s, max_session_min: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-500">أقصى جلسات شغالة (0 = بلا حد)</label>
          <input type="number" min={0} value={s.max_total_sessions}
            onChange={(e) => setS({ ...s, max_total_sessions: e.target.value })} className={inputCls} />
        </div>
      </div>
      <div className="mt-3">
        <label className="mb-1 block text-[11px] font-bold text-slate-500">Watchdog URL (لإيقاف الجلسات المنتهية تلقائياً حتى لو اليوزر قفل الصفحة)</label>
        <input type="text" placeholder="https://<project>.supabase.co/functions/v1/smart-browser/sweep"
          value={s.watchdog_url ?? ''} onChange={(e) => setS({ ...s, watchdog_url: e.target.value })} className={inputCls} />
        <p className="mt-1 text-[10px] text-slate-600">
          بعد ما تحفظ، شغّل جوب pg_cron الموضحة في docs/smart-browser-setup.md لاستخدام هذا الرابط.
        </p>
      </div>
      <button onClick={save} disabled={saving} className={`mt-3 ${btnGreen}`}>{saving ? '↻ Saving…' : '💾 Save Settings'}</button>
      <ErrorBox message={error} />
    </Section>
  );
}

// ── 1b. Session setup — preset page, cookies, auto-run scripts ─────────────
function SessionSetupSection({ showToast }) {
  const [startUrl, setStartUrl] = useState('');
  const [hasCookies, setHasCookies] = useState(false);
  const [cookiesHint, setCookiesHint] = useState('');
  const [cookiesInput, setCookiesInput] = useState('');
  const [scripts, setScripts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [editing, setEditing] = useState(null); // { id, name, code }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get('/admin/setup');
      setStartUrl(d.setup?.start_url ?? '');
      setHasCookies(!!d.setup?.has_cookies);
      setCookiesHint(d.setup?.cookies_hint ?? '');
      setScripts(d.setup?.scripts ?? []);
      setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveSetup = async () => {
    setSaving(true); setError('');
    try {
      await api.put('/admin/setup', {
        start_url: startUrl.trim(),
        ...(cookiesInput.trim() ? { cookies: cookiesInput.trim() } : {}),
      });
      setCookiesInput('');
      showToast('Session setup saved ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const clearCookies = async () => {
    if (!confirm('Remove the stored cookies? Sessions will open without them.')) return;
    try { await api.put('/admin/setup', { clear_cookies: true }); showToast('Cookies removed'); load(); }
    catch (e) { setError(e.message); }
  };

  const addScript = async () => {
    setBusy(true); setError('');
    try {
      await api.post('/admin/scripts', { name: newName.trim() || 'script', code: newCode });
      setNewName(''); setNewCode('');
      showToast('Script added — runs on every new page ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const saveScript = async (s) => {
    setBusy(true); setError('');
    try {
      await api.patch(`/admin/scripts/${s.id}`, { name: editing.name, code: editing.code, is_enabled: s.is_enabled });
      setEditing(null);
      showToast('Script saved ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const toggleScript = async (s) => {
    try { await api.patch(`/admin/scripts/${s.id}`, { is_enabled: !s.is_enabled }); load(); }
    catch (e) { setError(e.message); }
  };

  const removeScript = async (s) => {
    if (!confirm(`Delete script "${s.name}"?`)) return;
    try { await api.del(`/admin/scripts/${s.id}`); showToast('Script deleted'); load(); }
    catch (e) { setError(e.message); }
  };

  const areaCls = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-[12px] leading-relaxed text-slate-200 outline-none focus:border-emerald-500/40';

  return (
    <Section title="Session Setup (Auto)" desc="ده الإعداد الافتراضي لكل الجلسات. لو المستخدم حفظ رابط/كوكيز خاصة بيه من اللوحة الجانبية في الأداة، بتاخد الأولوية عليه — وسكربتات JS بتفضل بتطبق على الجميع.">
      {/* Start page */}
      <div>
        <label className="mb-1 block text-[11px] font-bold text-slate-500">الصفحة اللي تفتح تلقائياً في كل جلسة (Start URL)</label>
        <input type="text" value={startUrl} placeholder="https://example.com"
          onChange={(e) => setStartUrl(e.target.value)} className={inputCls} dir="ltr" />
      </div>

      {/* Cookies */}
      <div className="mt-3">
        <label className="mb-1 flex items-center gap-2 text-[11px] font-bold text-slate-500">
          الكوكيز (Cookie JSON من Cookie-Editor أو صيغة a=1; b=2)
          {hasCookies && <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">محفوظة ومشفرة ✓ {cookiesHint}</span>}
        </label>
        <textarea rows={3} value={cookiesInput} dir="ltr"
          onChange={(e) => setCookiesInput(e.target.value)} className={areaCls}
          placeholder={hasCookies ? 'اتركه فاضي للإبقاء على المحفوظ — او الصق كوكيز جديدة للاستبدال' : 'الصق الكوكيز هنا (هتتطبق تلقائياً على كل جلسة)'} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={saveSetup} disabled={saving} className={btnGreen}>{saving ? '↻ Saving…' : '💾 Save Setup'}</button>
          {hasCookies && (
            <button onClick={clearCookies} className="rounded-xl border border-red-500/25 bg-red-500/8 px-3 py-2 text-sm text-red-400 hover:bg-red-500/15">
              مسح الكوكيز
            </button>
          )}
        </div>
      </div>

      {/* Auto scripts */}
      <div className="mt-5 border-t border-white/8 pt-4">
        <h4 className="text-[12px] font-black text-slate-200">أكواد الأدوات التلقائية (JS)</h4>
        <p className="mb-2 mt-0.5 text-[11px] text-slate-500">
          كل سكربت هنا بيتحقن في كل صفحة جديدة في كل جلسة — زي أدوات الـ bookmarklet. المتغير <code className="text-emerald-400">return</code> مسموح.
        </p>

        <div className="space-y-2">
          {scripts.map((s) => {
            const isEditing = editing?.id === s.id;
            return (
              <div key={s.id} className={`rounded-xl border px-3 py-2.5 ${
                s.is_enabled ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-white/8 bg-white/[0.02] opacity-75'
              }`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${s.is_enabled ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span className="min-w-[100px] flex-1 text-sm font-bold text-slate-100">{s.name}</span>
                  <button onClick={() => toggleScript(s)} className={btnGhost}>{s.is_enabled ? '⏸ Disable' : '▶ Enable'}</button>
                  <button onClick={() => setEditing(isEditing ? null : { id: s.id, name: s.name, code: s.code })} className={btnGhost}>
                    {isEditing ? 'Cancel' : '✎ Edit'}
                  </button>
                  <button onClick={() => removeScript(s)} className="rounded-xl border border-red-500/25 bg-red-500/8 px-3 py-2 text-sm text-red-400 hover:bg-red-500/15">🗑</button>
                </div>
                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className={inputCls} placeholder="اسم السكربت" />
                    <textarea rows={5} dir="ltr" value={editing.code}
                      onChange={(e) => setEditing({ ...editing, code: e.target.value })} className={areaCls} />
                    <button onClick={() => saveScript(s)} disabled={busy} className={btnGreen}>
                      {busy ? '↻ Saving…' : '💾 Save Script'}
                    </button>
                  </div>
                ) : (
                  <pre className="mt-1.5 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 px-2 py-1.5 font-mono text-[11px] text-slate-400" dir="ltr">{s.code}</pre>
                )}
              </div>
            );
          })}
          {scripts.length === 0 && (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-4 text-center text-xs text-slate-600">
              مفيش أكواد تلقائية لسه.
            </div>
          )}
        </div>

        <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
          <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} className={inputCls} placeholder="اسم السكربت" />
            <textarea rows={4} dir="ltr" value={newCode} onChange={(e) => setNewCode(e.target.value)}
              className={areaCls} placeholder="// JS يتشغل في كل صفحة جديدة&#10;document.body.style.zoom = '0.9';" />
          </div>
          <button onClick={addScript} disabled={busy || !newCode.trim()} className={`mt-2 ${btnGreen}`}>
            {busy ? '…' : '➕ Add Script'}
          </button>
        </div>
      </div>

      <ErrorBox message={error} />
    </Section>
  );
}

// ── 2. API keys ─────────────────────────────────────────────────────────────
function KeysSection({ showToast }) {
  const [keys, setKeys] = useState([]);
  const [label, setLabel] = useState('');
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.get('/admin/keys');
      setKeys(d.keys ?? []);
      setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setSaving(true); setError('');
    try {
      await api.post('/admin/keys', { label: label.trim() || 'key', key: key.trim() });
      setLabel(''); setKey('');
      showToast('Key added (encrypted) ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const toggle = async (k) => {
    try {
      await api.patch(`/admin/keys/${k.id}`, { is_active: !k.is_active });
      load();
      showToast(k.is_active ? 'Key disabled' : 'Key enabled ✓');
    } catch (e) { setError(e.message); }
  };

  const remove = async (k) => {
    if (!confirm(`Delete key "${k.label}"? Sessions using it will fall back to other keys.`)) return;
    try {
      await api.del(`/admin/keys/${k.id}`);
      load();
      showToast('Key deleted');
    } catch (e) { setError(e.message); }
  };

  const clearError = async (k) => {
    try { await api.patch(`/admin/keys/${k.id}`, { clear_error: true }); load(); }
    catch (e) { setError(e.message); }
  };

  return (
    <Section title="API Keys" desc="مفاتيح مشفرة على السيرفر. السيرفر بيوزع الجلسات على أقل مفتاح ضغطاً — لو واحد اتحظر أو خلص رصيده، التاني بياخد مكانه.">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[140px] flex-1">
          <label className="mb-1 block text-[11px] font-bold text-slate-500">Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. main / backup" className={inputCls} />
        </div>
        <div className="min-w-[220px] flex-[2]">
          <label className="mb-1 block text-[11px] font-bold text-slate-500">Key</label>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="••••••••••••" className={inputCls} />
        </div>
        <button onClick={add} disabled={saving || !key.trim()} className={btnGreen}>{saving ? '…' : '➕ Add Key'}</button>
      </div>

      <div className="mt-4 space-y-2">
        {keys.length === 0 && <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-slate-600">No keys yet — add one above.</div>}
        {keys.map((k) => (
          <div key={k.id} className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5 ${
            k.is_active ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-white/8 bg-white/[0.02] opacity-70'
          }`}>
            <span className={`h-2 w-2 rounded-full ${k.is_active ? 'bg-emerald-400' : 'bg-slate-600'}`} />
            <div className="min-w-[120px] flex-1">
              <div className="text-sm font-bold text-slate-100">{k.label} <span className="font-mono text-[11px] text-slate-500">{k.key_hint}</span></div>
              {k.last_error && (
                <div className="text-[10px] text-red-400">⚠ {k.last_error}</div>
              )}
            </div>
            <span className="text-[10px] text-slate-600">
              {k.last_used_at ? `last used ${fmtDateTime(k.last_used_at)}` : 'never used'}
            </span>
            <button onClick={() => toggle(k)} className={btnGhost}>{k.is_active ? '⏸ Disable' : '▶ Enable'}</button>
            {k.last_error && <button onClick={() => clearError(k)} className={btnGhost}>Clear error</button>}
            <button onClick={() => remove(k)} className="rounded-xl border border-red-500/25 bg-red-500/8 px-3 py-2 text-sm text-red-400 hover:bg-red-500/15">🗑</button>
          </div>
        ))}
      </div>
      <ErrorBox message={error} />
    </Section>
  );
}

// ── 3. Plans ────────────────────────────────────────────────────────────────
const emptyPlan = { name: '', max_concurrent: '', max_session_min: '', quota_minutes: '', quota_period: 'monthly', max_sessions_period: '', allowed_countries: '' };

function PlansSection({ showToast }) {
  const [plans, setPlans] = useState([]);
  const [form, setForm] = useState({ ...emptyPlan });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api.get('/admin/plans');
      setPlans(d.plans ?? []);
      setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const editPlan = (p) => setForm({
    name: p.name,
    max_concurrent: p.max_concurrent ?? '',
    max_session_min: p.max_session_min ?? '',
    quota_minutes: p.quota_minutes ?? '',
    quota_period: p.quota_period ?? 'monthly',
    max_sessions_period: p.max_sessions_period ?? '',
    allowed_countries: (p.allowed_countries ?? []).join(','),
  });

  const save = async () => {
    setSaving(true); setError('');
    const numOrNull = (v) => (v === '' || v === null ? null : Number(v));
    try {
      await api.post('/admin/plans', {
        name: form.name.trim().toLowerCase(),
        max_concurrent: numOrNull(form.max_concurrent),
        max_session_min: numOrNull(form.max_session_min),
        quota_minutes: numOrNull(form.quota_minutes),
        quota_period: form.quota_period || null,
        max_sessions_period: numOrNull(form.max_sessions_period),
        allowed_countries: form.allowed_countries.trim()
          ? form.allowed_countries.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean)
          : null,
      });
      showToast(`Plan "${form.name}" saved ✓`);
      setForm({ ...emptyPlan });
      load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const remove = async (name) => {
    if (!confirm(`Delete plan "${name}"? Users on it fall back to global limits.`)) return;
    try { await api.del(`/admin/plans/${encodeURIComponent(name)}`); load(); showToast('Plan deleted'); }
    catch (e) { setError(e.message); }
  };

  const field = (key, label, type = 'number') => (
    <div>
      <label className="mb-1 block text-[11px] font-bold text-slate-500">{label}</label>
      <input type={type} value={form[key]} placeholder="—"
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={inputCls} />
    </div>
  );

  return (
    <Section title="Plans" desc="قوالب جاهزة للحدود. أي حقل فاضي = بياخد القيمة العامة.">
      <div className="space-y-2">
        {plans.map((p) => (
          <div key={p.name} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-4 py-2.5">
            <span className="rounded-lg bg-blue-500/15 px-2 py-0.5 text-xs font-black text-blue-300">{p.name}</span>
            <span className="flex-1 text-[11px] text-slate-400">
              {p.max_concurrent ?? '—'} جلسة متزامنة · {p.max_session_min ?? '—'}د/جلسة ·
              {' '}{p.quota_minutes === null ? '∞' : p.quota_minutes}د/{p.quota_period ?? '—'} ·
              {' '}{p.max_sessions_period ?? '—'} جلسة/فترة ·
              {' '}دول: {p.allowed_countries ? p.allowed_countries.join(', ') : 'الكل'}
            </span>
            <button onClick={() => editPlan(p)} className={btnGhost}>✎ Edit</button>
            <button onClick={() => remove(p.name)} className="rounded-xl border border-red-500/25 bg-red-500/8 px-3 py-2 text-sm text-red-400 hover:bg-red-500/15">🗑</button>
          </div>
        ))}
        {plans.length === 0 && <div className="text-xs text-slate-600">No plans defined.</div>}
      </div>

      <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {field('name', 'Plan name', 'text')}
          {field('max_concurrent', 'جلسات متزامنة')}
          {field('max_session_min', 'دقيقة/جلسة')}
          {field('quota_minutes', 'دقيقة الكوتا')}
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-500">فترة الكوتا</label>
            <select value={form.quota_period} onChange={(e) => setForm({ ...form, quota_period: e.target.value })} className={inputCls}>
              <option value="daily">يومي</option>
              <option value="monthly">شهري</option>
              <option value="once">مرة واحدة (الإجمالي)</option>
            </select>
          </div>
          {field('max_sessions_period', 'جلسات/فترة')}
          <div className="col-span-2">
            <label className="mb-1 block text-[11px] font-bold text-slate-500">دول مسموحة (فاصل = , ) — فاضي = الكل</label>
            <input value={form.allowed_countries} placeholder="eg,sa,ae"
              onChange={(e) => setForm({ ...form, allowed_countries: e.target.value })} className={inputCls} />
          </div>
        </div>
        <button onClick={save} disabled={saving || !form.name.trim()} className={`mt-3 ${btnGreen}`}>
          {saving ? '↻ Saving…' : '💾 Save Plan'}
        </button>
      </div>
      <ErrorBox message={error} />
    </Section>
  );
}

// ── 4. Per-user limits (plan + manual overrides) ────────────────────────────
function LimitsSection({ showToast }) {
  const [users, setUsers] = useState([]);
  const [plans, setPlans] = useState([]);
  const [limits, setLimits] = useState([]);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [u, p, l] = await Promise.all([api.get('/admin/users'), api.get('/admin/plans'), api.get('/admin/limits')]);
      setUsers(u.users ?? []);
      setPlans(p.plans ?? []);
      setLimits(l.limits ?? []);
      setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!selected) { setForm(null); return; }
    const existing = limits.find((l) => l.user_id === selected);
    setForm({
      plan_name: existing?.plan_name ?? '',
      o_max_concurrent: existing?.o_max_concurrent ?? '',
      o_max_session_min: existing?.o_max_session_min ?? '',
      o_quota_minutes: existing?.o_quota_minutes ?? '',
      o_quota_period: existing?.o_quota_period ?? '',
      o_max_sessions_period: existing?.o_max_sessions_period ?? '',
      o_allowed_countries: (existing?.o_allowed_countries ?? []).join(','),
      expires_at: dateInputValue(existing?.expires_at),
    });
  }, [selected, limits]);

  const save = async () => {
    if (!form) return;
    setSaving(true); setError('');
    const numOrNull = (v) => (v === '' || v === null ? null : Number(v));
    try {
      await api.put(`/admin/limits/${selected}`, {
        plan_name: form.plan_name || null,
        o_max_concurrent: numOrNull(form.o_max_concurrent),
        o_max_session_min: numOrNull(form.o_max_session_min),
        o_quota_minutes: numOrNull(form.o_quota_minutes),
        o_quota_period: form.o_quota_period || null,
        o_max_sessions_period: numOrNull(form.o_max_sessions_period),
        o_allowed_countries: form.o_allowed_countries.trim()
          ? form.o_allowed_countries.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean)
          : null,
        expires_at: toIsoOrNull(form.expires_at),
      });
      showToast('Limits saved ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  };

  const reset = async () => {
    if (!selected) return;
    if (!confirm('Remove all custom limits for this user? They fall back to their plan / global settings.')) return;
    try { await api.del(`/admin/limits/${selected}`); setSelected(''); load(); showToast('Custom limits removed'); }
    catch (e) { setError(e.message); }
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Section title="Per-User Limits" desc="اختار المستخدم وحدد خطة أو اكتب قيم يدوية. أي حقل فاضي = قيمة الخطة، والخطة الفاضية = القيمة العامة.">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-[11px] font-bold text-slate-500">المستخدم</label>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className={inputCls}>
            <option value="">— choose a user —</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.email || u.username || u.id}</option>
            ))}
          </select>
        </div>
        {selected && (
          <button onClick={reset} className={btnGhost}>↺ Remove custom limits</button>
        )}
      </div>

      {form && (
        <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500">الخطة</label>
              <select value={form.plan_name} onChange={(e) => set('plan_name', e.target.value)} className={inputCls}>
                <option value="">— بدون خطة —</option>
                {plans.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            </div>
            {[
              ['o_max_concurrent', 'جلسات متزامنة'],
              ['o_max_session_min', 'دقيقة/جلسة'],
              ['o_quota_minutes', 'دقيقة الكوتا'],
              ['o_max_sessions_period', 'جلسات/فترة'],
            ].map(([k, label]) => (
              <div key={k}>
                <label className="mb-1 block text-[11px] font-bold text-slate-500">{label}</label>
                <input type="number" value={form[k]} placeholder="auto"
                  onChange={(e) => set(k, e.target.value)} className={inputCls} />
              </div>
            ))}
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500">فترة الكوتا</label>
              <select value={form.o_quota_period} onChange={(e) => set('o_quota_period', e.target.value)} className={inputCls}>
                <option value="">auto</option>
                <option value="daily">يومي</option>
                <option value="monthly">شهري</option>
                <option value="once">مرة واحدة</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500">انتهاء الاشتراك</label>
              {/* Text input, not the native date picker: typed values in
                  DD/MM/YYYY or YYYY-MM-DD always register (the picker silently
                  drops typed text in many browsers/locales). */}
              <input type="text" dir="ltr" inputMode="numeric" placeholder="YYYY-MM-DD أو 31/12/2026"
                value={form.expires_at} onChange={(e) => set('expires_at', e.target.value)} className={inputCls} />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-slate-500">دول مسموحة (فاصل = , ) — فاضي = الكل</label>
              <input value={form.o_allowed_countries} placeholder="eg,sa"
                onChange={(e) => set('o_allowed_countries', e.target.value)} className={inputCls} />
            </div>
          </div>
          <button onClick={save} disabled={saving} className={`mt-3 ${btnGreen}`}>{saving ? '↻ Saving…' : '💾 Save Limits'}</button>
        </div>
      )}

      {limits.length > 0 && (
        <div className="mt-4 space-y-1">
          {limits.map((l) => {
            const u = users.find((x) => x.id === l.user_id);
            return (
              <button key={l.user_id} onClick={() => setSelected(l.user_id)}
                className="flex w-full items-center gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-left text-[11px] text-slate-400 hover:bg-white/[0.05]">
                <span className="font-semibold text-slate-300">{u?.email || l.user_id.slice(0, 8)}</span>
                <span>خطة: {l.plan_name || '—'}</span>
                {l.o_max_concurrent != null && <span>· {l.o_max_concurrent} جلسة</span>}
                {l.o_max_session_min != null && <span>· {l.o_max_session_min}د</span>}
                {l.expires_at && <span>· ينتهي {fmtDate(l.expires_at)}</span>}
              </button>
            );
          })}
        </div>
      )}
      <ErrorBox message={error} />
    </Section>
  );
}

// ── 5. Live sessions ────────────────────────────────────────────────────────
function SessionsSection({ showToast }) {
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  const [stoppingId, setStoppingId] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api.get('/admin/sessions');
      setSessions(d.sessions ?? []);
      setError('');
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, [load]);

  const stop = async (s) => {
    setStoppingId(s.id);
    try {
      await api.post(`/admin/sessions/${s.id}/stop`, {});
      showToast('Session stopped ✓');
      load();
    } catch (e) { setError(e.message); }
    finally { setStoppingId(null); }
  };

  const active = sessions.filter((s) => s.status === 'active');
  const recent = sessions.filter((s) => s.status !== 'active').slice(0, 20);

  const row = (s, isActive) => {
    const remaining = isActive
      ? Math.max(0, Math.round(timeLeftMs(s.expires_at) / 60000))
      : null;
    return (
      <div key={s.id} className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5 ${
        isActive ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-white/5 bg-white/[0.02]'
      }`}>
        <div className="min-w-[160px] flex-1">
          <div className="text-sm font-bold text-slate-100">{s.user_label}</div>
          <div className="text-[10px] text-slate-500">
            {s.country?.toUpperCase()} · مفتاح: {s.key_label || '—'} · بدأت {fmtDateTime(s.started_at)}
          </div>
        </div>
        {isActive ? (
          <>
            <span className="text-xs font-bold text-emerald-400">⏱ باقي {remaining} دقيقة</span>
            <button onClick={() => stop(s)} disabled={stoppingId === s.id}
              className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-40">
              {stoppingId === s.id ? '…' : '■ إيقاف'}
            </button>
          </>
        ) : (
          <span className={`text-[11px] font-bold ${s.status === 'expired' ? 'text-orange-400' : s.status === 'error' ? 'text-red-400' : 'text-slate-500'}`}>
            {s.status}{s.stop_reason ? ` (${s.stop_reason})` : ''}
          </span>
        )}
      </div>
    );
  };

  return (
    <Section title="Live Sessions" desc="كل الجلسات الشغالة دلوقتي — تقدر توقف أي واحدة بضغطة. بيتحدث تلقائياً كل 15 ثانية.">
      <div className="mb-2 text-xs font-bold text-slate-400">نشطة: {active.length}</div>
      <div className="space-y-2">
        {active.length === 0 && <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-slate-600">مفيش جلسات شغالة.</div>}
        {active.map((s) => row(s, true))}
      </div>
      {recent.length > 0 && (
        <>
          <div className="mb-2 mt-4 text-xs font-bold text-slate-500">آخر المنتهية</div>
          <div className="space-y-1">{recent.map((s) => row(s, false))}</div>
        </>
      )}
      <ErrorBox message={error} />
    </Section>
  );
}

// ── Main tab ────────────────────────────────────────────────────────────────
export default function BrowserAdminTab({ showToast }) {
  return (
    <div className="space-y-5">
      <SettingsSection showToast={showToast} />
      <SessionSetupSection showToast={showToast} />
      <KeysSection showToast={showToast} />
      <PlansSection showToast={showToast} />
      <LimitsSection showToast={showToast} />
      <SessionsSection showToast={showToast} />
    </div>
  );
}