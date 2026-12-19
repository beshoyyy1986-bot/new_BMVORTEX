import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";

// Neutral, provider-free session UI. All enforcement (keys, quotas,
// durations, hard stops) happens on the server — this component only
// starts/stops sessions and shows what the server tells it.

const SB_API_BASE = (
  import.meta.env.VITE_SMART_BROWSER_API_BASE ||
  "https://kzxsszdvhwoaasetauhj.supabase.co/functions/v1/smart-browser"
).replace(/\/$/, "");

const COUNTRIES = [
  ["us", "United States"], ["gb", "United Kingdom"], ["de", "Germany"], ["fr", "France"],
  ["nl", "Netherlands"], ["ca", "Canada"], ["au", "Australia"], ["ae", "U.A.E."],
  ["sa", "Saudi Arabia"], ["eg", "Egypt"], ["tr", "Turkey"], ["in", "India"],
  ["jp", "Japan"], ["sg", "Singapore"], ["br", "Brazil"], ["it", "Italy"],
  ["es", "Spain"], ["pt", "Portugal"], ["pl", "Poland"], ["se", "Sweden"],
  ["ma", "Morocco"], ["dz", "Algeria"], ["tn", "Tunisia"], ["ly", "Libya"],
  ["jo", "Jordan"], ["kw", "Kuwait"], ["qa", "Qatar"], ["iq", "Iraq"],
  ["lb", "Lebanon"], ["om", "Oman"], ["bh", "Bahrain"], ["ye", "Yemen"],
  ["sd", "Sudan"], ["ar", "Argentina"], ["mx", "Mexico"], ["za", "South Africa"],
  ["ng", "Nigeria"], ["ke", "Kenya"], ["id", "Indonesia"], ["my", "Malaysia"],
];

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
  const { supabase } = await import("../lib/supabaseClient.js");
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error("Not signed in — please log in again.");
  return { ...extra, Authorization: `Bearer ${token}` };
}

const api = {
  async get(path) {
    return parseResponse(await fetch(`${SB_API_BASE}${path}`, { headers: await authHeaders() }));
  },
  async post(path, body) {
    return parseResponse(await fetch(`${SB_API_BASE}${path}`, {
      method: "POST", headers: await authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(body ?? {}),
    }));
  },
};

function fmtRemaining(expiresAt) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return "00:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function Countdown({ expiresAt, onExpire }) {
  const [, setTick] = useState(0);
  const firedRef = useRef(false);
  useEffect(() => {
    const id = setInterval(() => {
      setTick((t) => t + 1);
      if (!firedRef.current && new Date(expiresAt).getTime() <= Date.now()) {
        firedRef.current = true;
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, onExpire]);
  const remaining = fmtRemaining(expiresAt);
  const low = new Date(expiresAt).getTime() - Date.now() < 5 * 60 * 1000;
  return (
    <span className={`font-mono text-sm font-bold ${low ? "text-red-400 animate-pulse" : "text-emerald-400"}`}>
      {remaining}
    </span>
  );
}
Countdown.propTypes = { expiresAt: PropTypes.string, onExpire: PropTypes.func };

export default function SmartBrowserModal({ onClose, closeLabel }) {
  const [loading, setLoading]   = useState(true);
  const [starting, setStarting] = useState(false);
  const [stoppingId, setStoppingId] = useState(null);
  const [error, setError]       = useState("");
  const [notice, setNotice]     = useState("");
  const [data, setData]         = useState(null);
  const [country, setCountry]   = useState("us");
  const [, setTick]             = useState(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const d = await api.get("/mine");
      setData(d);
      setError("");
    } catch (e) {
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Gentle auto-refresh so admin stops / expirations show up quickly.
  useEffect(() => {
    const id = setInterval(() => { setTick((t) => t + 1); load(true); }, 20_000);
    return () => clearInterval(id);
  }, [load]);

  const activeSessions = data?.sessions ?? [];
  const history = useMemo(() => (data?.history ?? []).slice(0, 8), [data]);
  const usage = data?.usage;
  const limits = data?.limits;

  const canStart = activeSessions.length < (limits?.max_concurrent ?? 1);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    setNotice("");
    // Open the viewer tab immediately so popup blockers allow it; it is
    // pointed at the session's live view once the server answers. The
    // preset start page, cookies and auto scripts are applied server-side.
    let popup = null;
    try { popup = window.open("", "_blank"); } catch { popup = null; }
    try {
      const res = await api.post("/start", { country });
      await load(true);
      const liveUrl = res?.session?.live_url;
      if (liveUrl && popup) {
        try { popup.opener = null; } catch { /* cross-origin */ }
        popup.location.href = liveUrl;
        setNotice("تم تشغيل الجلسة وفتحها في تبويب جديد ✓");
      } else {
        if (popup) { try { popup.close(); } catch { /* ignore */ } }
        setNotice(liveUrl ? "Session started ✓" : "Session started ✓ — اضغط ↗ فتح لعرض الشاشة");
      }
    } catch (e) {
      if (popup) { try { popup.close(); } catch { /* ignore */ } }
      setError(e.message);
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async (id) => {
    setStoppingId(id);
    setError("");
    try {
      await api.post("/stop", { id });
      await load(true);
      setNotice("Session stopped ✓");
    } catch (e) {
      setError(e.message);
    } finally {
      setStoppingId(null);
    }
  };

  return (
    <div dir="rtl" className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0f14] shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div>
          <h3 className="text-lg font-black text-white">Smart Browser</h3>
          <p className="text-[11px] text-slate-500">جلسات تشغيل آمنة داخل الموقع</p>
        </div>
        <button onClick={onClose}
          className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/10">
          {closeLabel || "Close"}
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {/* Messages */}
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300">
            {notice}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          </div>
        ) : !data?.enabled ? (
          <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-6 text-center text-sm font-semibold text-yellow-300">
            الأداة متوقفة مؤقتاً — تواصل مع الدعم.
          </div>
        ) : (
          <>
            {/* Usage summary */}
            {usage && limits && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["جلسات نشطة", `${usage.active_count} / ${limits.max_concurrent}`],
                  ["الحد للجلسة", `${limits.max_session_min} دقيقة`],
                  ["الرصيد المتاح", limits.quota_minutes === null ? "∞" : `${Math.floor(usage.quota_remaining ?? 0)} دقيقة`],
                  ["الانتهاء", limits.expires_at ? new Date(limits.expires_at).toLocaleDateString() : "—"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
                    <div className="mt-0.5 text-sm font-black text-slate-100">{value}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Start controls */}
            <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-4">
              <div className="min-w-[180px] flex-1">
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">الدولة</label>
                <select value={country} onChange={(e) => setCountry(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-emerald-500/40">
                  {COUNTRIES.map(([code, name]) => (
                    <option key={code} value={code}>{name} ({code.toUpperCase()})</option>
                  ))}
                </select>
              </div>
              <button onClick={handleStart} disabled={starting || !canStart}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-40">
                {starting ? "↻ جاري التشغيل…" : "▶ تشغيل جلسة"}
              </button>
              {!canStart && (
                <span className="text-[11px] font-semibold text-yellow-400">
                  وصلت للحد الأقصى ({limits?.max_concurrent}) — أوقف جلسة أولاً
                </span>
              )}
            </div>

            {/* Active sessions */}
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                الجلسات النشطة ({activeSessions.length})
              </h4>
              {activeSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-600">
                  مفيش جلسات شغالة دلوقتي
                </div>
              ) : (
                <div className="space-y-2">
                  {activeSessions.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400 opacity-60" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      </span>
                      <div className="min-w-[120px] flex-1">
                        <div className="text-sm font-bold text-slate-100">
                          {COUNTRIES.find(([c]) => c === s.country)?.[1] ?? s.country?.toUpperCase()}
                          <span className="ms-2 text-[11px] font-semibold text-slate-500">
                            {s.duration_min} دقيقة كحد أقصى
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          بدأت {new Date(s.started_at).toLocaleTimeString()}
                        </div>
                      </div>
                      <Countdown expiresAt={s.expires_at} onExpire={() => load(true)} />
                      {s.live_url && (
                        <button onClick={() => window.open(s.live_url, "_blank", "noopener,noreferrer")}
                          className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-bold text-blue-300 hover:bg-blue-500/20">
                          ↗ فتح
                        </button>
                      )}
                      <button onClick={() => handleStop(s.id)} disabled={stoppingId === s.id}
                        className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-40">
                        {stoppingId === s.id ? "…" : "■ إيقاف"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* History */}
            {history.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">آخر الجلسات</h4>
                <div className="space-y-1">
                  {history.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">
                      <span>
                        {s.country?.toUpperCase()} · {new Date(s.started_at).toLocaleString()} · {s.duration_min}د
                      </span>
                      <span className={s.status === "expired" ? "text-orange-400" : s.status === "error" ? "text-red-400" : "text-slate-500"}>
                        {s.status === "expired" ? "انتهت المدة" : s.status === "stopped" ? "أوقفتها" : s.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

SmartBrowserModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  closeLabel: PropTypes.string,
};