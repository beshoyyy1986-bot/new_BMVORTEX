import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabaseClient.js";
import { fmtDate, fmtDateTime, fmtTime, parseDate, timeLeftMs } from "../lib/dates.js";

// Neutral, provider-free Smart Browser page.
// All enforcement (keys, quotas, durations, hard stops) happens on the server.
// This page starts/stops sessions, embeds the live view in-page, and asks the
// server to stop every active session the moment the user leaves the page
// (Back button, in-app navigation, tab close or browser close).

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
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body ?? {}),
    }));
  },
};

function fmtRemaining(expiresAt) {
  const ms = timeLeftMs(expiresAt);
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
    firedRef.current = false;
    const id = setInterval(() => {
      setTick((t) => t + 1);
      const ms = timeLeftMs(expiresAt);
      if (!firedRef.current && parseDate(expiresAt) && ms <= 0) {
        firedRef.current = true;
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, onExpire]);
  const remaining = fmtRemaining(expiresAt);
  const low = timeLeftMs(expiresAt) < 5 * 60 * 1000;
  return (
    <span className={`font-mono text-sm font-black tabular-nums ${low ? "text-red-400 animate-pulse" : "text-emerald-400"}`}>
      {remaining}
    </span>
  );
}
Countdown.propTypes = { expiresAt: PropTypes.string, onExpire: PropTypes.func };

export default function SmartBrowserPage({ onClose, closeLabel }) {
  const [loading, setLoading]     = useState(true);
  const [starting, setStarting]   = useState(false);
  const [stoppingId, setStoppingId] = useState(null);
  const [error, setError]         = useState("");
  const [notice, setNotice]       = useState("");
  const [data, setData]           = useState(null);
  const [country, setCountry]     = useState("us");
  const [viewSessionId, setViewSessionId] = useState(null);

  const tokenRef = useRef("");
  const activeIdsRef = useRef(new Set());

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      tokenRef.current = session?.access_token || "";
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
    const id = setInterval(() => load(true), 15_000);
    return () => clearInterval(id);
  }, [load]);

  const activeSessions = useMemo(() => data?.sessions ?? [], [data]);
  const history = useMemo(() => (data?.history ?? []).slice(0, 10), [data]);
  const usage = data?.usage;
  const limits = data?.limits;

  // Keep the set of "sessions this page is responsible for" in sync.
  useEffect(() => {
    activeIdsRef.current = new Set(activeSessions.map((s) => s.id));
  }, [activeSessions]);

  // Pick a session to display whenever the active set changes.
  useEffect(() => {
    if (!activeSessions.length) {
      setViewSessionId(null);
      return;
    }
    setViewSessionId((cur) => (cur && activeSessions.some((s) => s.id === cur) ? cur : activeSessions[0].id));
  }, [activeSessions]);

  const viewed = activeSessions.find((s) => s.id === viewSessionId) || activeSessions[0] || null;

  // Stop one session even while the page is unloading. sendBeacon cannot set
  // an Authorization header, so the access token travels in the body (the
  // Edge Function accepts either header or body token for /stop).
  const stopOnExit = useCallback((id) => {
    if (!id) return;
    const token = tokenRef.current || "";
    const payload = JSON.stringify({ id, token });
    let beaconOk = false;
    try {
      if (navigator.sendBeacon) {
        beaconOk = navigator.sendBeacon(`${SB_API_BASE}/stop`, new Blob([payload], { type: "text/plain" }));
      }
    } catch { beaconOk = false; }
    if (!beaconOk) {
      try {
        // Token already travels in the body, so this stays a CORS "simple"
        // request with no preflight that an unloading page could drop.
        fetch(`${SB_API_BASE}/stop`, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "text/plain" },
          body: payload,
        }).catch(() => {});
      } catch { /* unload race - watchdog also covers it */ }
    }
  }, []);

  const stopAllOnExit = useCallback(() => {
    const ids = Array.from(activeIdsRef.current);
    if (!ids.length) return;
    activeIdsRef.current = new Set();
    for (const id of ids) stopOnExit(id);
  }, [stopOnExit]);

  // Stop immediately when the tab/window closes or navigates away, and when
  // this page unmounts because the user pressed Back or left the route.
  useEffect(() => {
    const onExit = () => stopAllOnExit();
    window.addEventListener("pagehide", onExit);
    window.addEventListener("beforeunload", onExit);
    return () => {
      window.removeEventListener("pagehide", onExit);
      window.removeEventListener("beforeunload", onExit);
      stopAllOnExit();
    };
  }, [stopAllOnExit]);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    setNotice("");
    try {
      const res = await api.post("/start", { country });
      const started = res?.session;
      if (started?.id) {
        activeIdsRef.current.add(started.id);
        setData((prev) => prev ? {
          ...prev,
          sessions: [{ ...started, status: "active" }, ...(prev.sessions ?? []).filter((s) => s.id !== started.id)],
        } : prev);
        setViewSessionId(started.id);
      }
      setNotice("تم تشغيل الجلسة وفتح العرض الحي ✓");
      await load(true);
    } catch (e) {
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
      activeIdsRef.current.delete(id);
      setViewSessionId((cur) => (cur === id ? null : cur));
      await load(true);
      setNotice("تم إيقاف الجلسة ✓");
    } catch (e) {
      setError(e.message);
    } finally {
      setStoppingId(null);
    }
  };

  const canStart = activeSessions.length < (limits?.max_concurrent ?? 1);

  const statCards = usage && limits ? [
    ["جلسات نشطة", `${usage.active_count} / ${limits.max_concurrent}`],
    ["الحد للجلسة", `${limits.max_session_min} دقيقة`],
    ["الرصيد المتاح", limits.quota_minutes === null ? "∞" : `${Math.floor(usage.quota_remaining ?? 0)} دقيقة`],
    ["الانتهاء", limits.expires_at ? fmtDate(limits.expires_at) : "—"],
  ] : [];

  return (
    <div dir="rtl" className="flex min-h-screen w-full flex-col">
      <div className="mx-auto flex w-full max-w-[1500px] flex-1 flex-col gap-4 p-3 sm:p-5">

        {/* Page header */}
        <header className="vx-header-dark flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-b-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#d9a521]/40 bg-[#d9a521]/10 text-lg text-[#f2da95]">
              ◈
            </span>
            <div>
              <h1 className="text-xl font-black tracking-tight text-white">Smart Browser</h1>
              <p className="text-xs text-slate-400">جلسات تشغيل آمنة داخل الموقع — العرض الحي يفتح هنا مباشرة</p>
            </div>
          </div>
          <button onClick={onClose}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-bold text-slate-200 hover:bg-white/10">
            ← {closeLabel || "رجوع"}
          </button>
        </header>

        {/* Messages */}
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-300">
            {notice}
          </div>
        )}

        {loading ? (
          <div className="flex flex-1 items-center justify-center py-24">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          </div>
        ) : !data?.enabled ? (
          <div className="rounded-2xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-10 text-center text-sm font-semibold text-yellow-300">
            الأداة متوقفة مؤقتاً — تواصل مع الدعم.
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-4">

            {/* Usage summary */}
            {statCards.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {statCards.map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-white/10 bg-black/45 px-3 py-2.5 text-center backdrop-blur-sm">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
                    <div className="mt-0.5 text-sm font-black text-slate-100">{value}</div>
                  </div>
                ))}
              </div>
            )}

            {activeSessions.length === 0 ? (
              /* ── Start panel (no active session) ── */
              <>
                <div className="rounded-2xl border border-white/10 bg-black/45 p-5 backdrop-blur-sm">
                  <div className="mb-4 border-b border-white/10 pb-3">
                    <h2 className="text-base font-black text-slate-100">تشغيل جلسة جديدة</h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      اختار الدولة ثم اضغط تشغيل — صفحة البداية والإعدادات تُطبَّق تلقائياً بدون أي إدخال منك.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[200px] flex-1">
                      <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-400">الدولة</label>
                      <select value={country} onChange={(e) => setCountry(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-500/50">
                        {COUNTRIES.map(([code, name]) => (
                          <option key={code} value={code}>{name} ({code.toUpperCase()})</option>
                        ))}
                      </select>
                    </div>
                    <button onClick={handleStart} disabled={starting || !canStart}
                      className="rounded-xl bg-emerald-600 px-8 py-2.5 text-sm font-black text-white shadow-[0_8px_24px_-8px_rgba(16,185,129,0.8)] hover:bg-emerald-500 disabled:opacity-40">
                      {starting ? "↻ جاري التشغيل…" : "▶ تشغيل جلسة"}
                    </button>
                    {!canStart && (
                      <span className="text-xs font-semibold text-yellow-400">
                        وصلت للحد الأقصى ({limits?.max_concurrent}) — أوقف جلسة أولاً
                      </span>
                    )}
                  </div>
                </div>

                {history.length > 0 && (
                  <div className="rounded-2xl border border-white/10 bg-black/40 p-4 backdrop-blur-sm">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">آخر الجلسات</h3>
                    <div className="space-y-1">
                      {history.map((s) => (
                        <div key={s.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-[12px] text-slate-400">
                          <span>
                            {String(s.country || "").toUpperCase()} · {fmtDateTime(s.started_at)} · {s.duration_min}د
                          </span>
                          <span className={s.status === "expired" ? "text-orange-400" : s.status === "error" ? "text-red-400" : "text-slate-400"}>
                            {s.status === "expired" ? "انتهت المدة" : s.status === "stopped" ? "تم الإيقاف" : s.status === "error" ? "خطأ" : s.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* ── Live workspace ── */
              <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-white/15 bg-black/70 shadow-[0_10px_50px_-12px_rgba(0,0,0,0.9)] backdrop-blur-sm">
                {/* Session strip */}
                <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-black/60 px-4 py-2.5">
                  {activeSessions.map((s) => (
                    <button key={s.id} onClick={() => setViewSessionId(s.id)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        viewed?.id === s.id
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                          : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}>
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-2 w-2 animate-ping rounded-full bg-emerald-400 opacity-60" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                      </span>
                      {COUNTRIES.find(([c]) => c === s.country)?.[1] ?? String(s.country || "").toUpperCase()}
                    </button>
                  ))}

                  {viewed && (
                    <>
                      <span className="ms-auto flex items-center gap-2 text-xs text-slate-400">
                        باقي
                        <Countdown expiresAt={viewed.expires_at} onExpire={() => load(true)} />
                      </span>
                      <span className="hidden text-[11px] text-slate-500 sm:inline">
                        بدأت {fmtTime(viewed.started_at)}
                      </span>
                      <button onClick={() => handleStop(viewed.id)} disabled={stoppingId === viewed.id}
                        className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-black text-red-200 hover:bg-red-500/25 disabled:opacity-40">
                        {stoppingId === viewed.id ? "…" : "■ إيقاف الجلسة"}
                      </button>
                    </>
                  )}
                </div>

                {/* Live view: embedded directly, no popup and no exposed URL */}
                <div className="relative min-h-[70vh] flex-1 bg-[#05070a]">
                  {viewed?.live_url ? (
                    <iframe
                      key={viewed.live_url}
                      src={viewed.live_url}
                      title="Smart Browser live view"
                      className="absolute inset-0 h-full w-full border-0"
                      allow="clipboard-read; clipboard-write; fullscreen"
                      allowFullScreen
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                      <p className="text-sm font-bold text-slate-300">الجلسة شغالة لكن العرض الحي غير متاح حالياً.</p>
                      <button onClick={() => viewed && handleStop(viewed.id)} disabled={!viewed || stoppingId === viewed.id}
                        className="rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2 text-sm font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-40">
                        إيقاف الجلسة
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

SmartBrowserPage.propTypes = {
  onClose: PropTypes.func.isRequired,
  closeLabel: PropTypes.string,
};
