import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { supabase } from "../lib/supabaseClient.js";
import { fmtDate, fmtDateTime, fmtTime, parseDate, timeLeftMs } from "../lib/dates.js";

// Neutral, provider-free Smart Browser page.
// Layout: the live browser takes two thirds of the page with a control panel
// on the side; the browser can be expanded to the full page and shrunk back.
// The panel also holds the user's own cookies, saved encrypted on the
// server and applied automatically on every new session. Every session
// opens on Meta Business Suite (fixed server-side) with BM Tools running.
//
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

const countryLabel = (code) =>
  COUNTRIES.find(([c]) => c === code)?.[1] ?? String(code || "").toUpperCase();

// Full-view (expanded) live view: hide the provider chrome (tabs + toolbar)
// and fit the remote browser to the embed area. Applied only to the session
// live_url returned at creation — never to a dashboard or CDP URL. Existing
// query params on the live_url are preserved.
function fullViewUrl(url) {
  try {
    const u = new URL(url);
    u.searchParams.set("ui", "false");
    u.searchParams.set("fit", "1");
    return u.toString();
  } catch {
    return url;
  }
}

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
  async put(path, body) {
    return parseResponse(await fetch(`${SB_API_BASE}${path}`, {
      method: "PUT",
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
    <span className={`font-mono text-xs font-black tabular-nums ${low ? "text-red-400 animate-pulse" : "text-emerald-400"}`}>
      {remaining}
    </span>
  );
}
Countdown.propTypes = { expiresAt: PropTypes.string, onExpire: PropTypes.func };

const panelCard = "rounded-xl border border-white/10 bg-white/[0.03] p-2.5";
const panelTitle = "mb-2 text-[11px] font-black uppercase tracking-wider text-[#f2da95]";

export default function SmartBrowserPage({ onClose, closeLabel }) {
  const [loading, setLoading]       = useState(true);
  const [starting, setStarting]     = useState(false);
  const [stoppingId, setStoppingId] = useState(null);
  const [error, setError]           = useState("");
  const [notice, setNotice]         = useState("");
  const [data, setData]             = useState(null);
  const [country, setCountry]       = useState("us");
  const [viewSessionId, setViewSessionId] = useState(null);
  const [expanded, setExpanded]     = useState(false);   // full-page browser mode

  // User's own cookies, applied automatically on every new session.
  const [myCookies, setMyCookies]   = useState("");
  const [hasCookies, setHasCookies] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg]       = useState("");
  const settingsInitRef = useRef(false);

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
      if (d.my_settings && !settingsInitRef.current) {
        settingsInitRef.current = true;
        setHasCookies(!!d.my_settings.has_cookies);
      }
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
  const history = useMemo(() => (data?.history ?? []).slice(0, 5), [data]);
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
      setExpanded(false);
      return;
    }
    setViewSessionId((cur) => (cur && activeSessions.some((s) => s.id === cur) ? cur : activeSessions[0].id));
  }, [activeSessions]);

  const viewed = activeSessions.find((s) => s.id === viewSessionId) || activeSessions[0] || null;

  // Expanded = Full View: same session live_url plus ui=false&fit=1, filling
  // the whole browser area. Normal mode keeps the provider UI as-is.
  const displayLiveUrl = viewed?.live_url
    ? (expanded ? fullViewUrl(viewed.live_url) : viewed.live_url)
    : null;

  // Keep the in-browser tools alive across navigations. Server-side CDP
  // script registrations do not survive page changes or new tabs, so
  // while a session is being viewed we ask the server every few seconds
  // to re-apply whichever tool is missing from the current document
  // (tool code and the CDP connection stay server-side; this page never
  // sees them). Fire-and-forget: failures retry on the next tick.
  const viewedId = viewed?.id ?? null;
  useEffect(() => {
    if (!viewedId) return;
    let alive = true;
    const kick = () => {
      if (!alive || document.hidden) return;
      api.post("/reinject", { id: viewedId }).catch(() => {});
    };
    kick();
    const interval = setInterval(kick, 10_000);
    const onVisible = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [viewedId]);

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

  // ── User cookies ─────────────────────────────────────────────────
  // Saves to the server (encrypted at rest). An empty cookies box
  // NEVER wipes saved cookies — clearing is an explicit button.
  // The start page is fixed (Meta Business) server-side; no link input.
  const persistSettings = async () => {
    const cookies = myCookies.trim();
    setSavingSettings(true);
    try {
      const body = {};
      if (cookies) body.cookies = cookies;
      await api.put("/my-settings", body);
      if (cookies) { setMyCookies(""); setHasCookies(true); }
      setSettingsMsg("تم حفظ الإعدادات ✓");
      return true;
    } finally {
      setSavingSettings(false);
    }
  };

  const saveSettings = async () => {
    if (!myCookies.trim()) {
      setSettingsMsg("الصق الكوكيز الأول");
      return;
    }
    setSettingsMsg("");
    try { await persistSettings(); }
    catch (e) { setSettingsMsg(e.message || "فشل الحفظ"); }
  };

  const clearCookies = async () => {
    setSavingSettings(true);
    setSettingsMsg("");
    try {
      await api.put("/my-settings", { clear_cookies: true });
      setHasCookies(false);
      setSettingsMsg("تم مسح الكوكيز المحفوظة ✓");
    } catch (e) { setSettingsMsg(e.message || "فشل المسح"); }
    finally { setSavingSettings(false); }
  };

  const handleStart = async () => {
    setStarting(true);
    setError("");
    setNotice("");
    try {
      // Auto-save any unsaved cookies first, then open (Meta Business).
      if (myCookies.trim()) await persistSettings();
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
    ["نشطة", `${usage.active_count}/${limits.max_concurrent}`],
    ["للجلسة", `${limits.max_session_min}د`],
    ["الرصيد", limits.quota_minutes === null ? "∞" : `${Math.floor(usage.quota_remaining ?? 0)}د`],
    ["انتهاء", limits.expires_at ? fmtDate(limits.expires_at) : "—"],
  ] : [];

  return (
    <div dir="rtl" className="flex h-[100dvh] w-full flex-col overflow-hidden">

      {/* ── Compact top bar ── */}
      <header className="vx-header-dark z-10 flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 sm:px-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#d9a521]/40 bg-[#d9a521]/10 text-sm text-[#f2da95]">
          ◈
        </span>
        <h1 className="text-sm font-black tracking-tight text-white sm:text-base">Smart Browser</h1>

        {viewed && (
          <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
            </span>
            <span className="text-[10px] font-bold text-slate-400">باقي</span>
            <Countdown expiresAt={viewed.expires_at} onExpire={() => load(true)} />
          </span>
        )}

        <div className="ms-auto flex items-center gap-1.5">
          {activeSessions.length > 0 && (
            <button onClick={() => setExpanded((v) => !v)}
              title={expanded ? "تصغير المتصفح" : "تكبير المتصفح لملء الشاشة"}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/10">
              {expanded ? "⤡ تصغير" : "⛶ تكبير"}
            </button>
          )}
          <button onClick={onClose}
            className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/10">
            ← {closeLabel || "رجوع"}
          </button>
        </div>
      </header>

      {/* ── Body: browser (2/3) + side panel (1/3) ── */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row lg:gap-2.5 lg:p-2.5">

        {/* Browser area */}
        <section className={`relative min-h-0 overflow-hidden rounded-xl border border-white/15 bg-[#05070a] shadow-[0_10px_40px_-14px_rgba(0,0,0,0.9)] ${
          expanded
            ? "flex-1"
            : "h-[46vh] shrink-0 lg:h-auto lg:shrink lg:flex-[2]"
        }`}>
          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
            </div>
          ) : viewed?.live_url ? (
            <iframe
              key={displayLiveUrl}
              src={displayLiveUrl}
              title="Smart Browser live view"
              className="absolute inset-0 h-full w-full border-0"
              allow="clipboard-read; clipboard-write; fullscreen"
              allowFullScreen
              referrerPolicy="no-referrer"
            />
          ) : viewed ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
              <p className="text-xs font-bold text-slate-300">العرض الحي بيتجهّز…</p>
              <div className="flex gap-2">
                <button onClick={() => load(true)}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/10">
                  ↻ تحديث
                </button>
                <button onClick={() => handleStop(viewed.id)} disabled={stoppingId === viewed.id}
                  className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-[11px] font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-40">
                  ■ إيقاف
                </button>
              </div>
            </div>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#d9a521]/30 bg-[#d9a521]/5 text-2xl text-[#f2da95]/70">
                ◈
              </span>
              <p className="text-sm font-black text-slate-300">مفيش جلسة نشطة</p>
              <p className="max-w-[260px] text-[11px] leading-relaxed text-slate-500">
                اختار الدولة من لوحة التحكم واضغط «تشغيل» — وهتفتح هنا مباشرة.
              </p>
            </div>
          )}
        </section>

        {/* Side panel */}
        {!expanded && (
          <aside className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-xl border border-white/10 bg-black/70 p-2.5 lg:flex-1">

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] font-semibold text-red-300">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-300">
                {notice}
              </div>
            )}

            {!data?.enabled && !loading && (
              <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-3 py-2.5 text-center text-[11px] font-semibold text-yellow-300">
                الأداة متوقفة مؤقتاً — تواصل مع الدعم.
              </div>
            )}

            {/* Session tabs + start/stop */}
            <div className={panelCard}>
              <h3 className={panelTitle}>التحكم</h3>

              {activeSessions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {activeSessions.map((s) => (
                    <button key={s.id} onClick={() => setViewSessionId(s.id)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        viewed?.id === s.id
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                          : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}>
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="absolute inline-flex h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400 opacity-60" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      </span>
                      {countryLabel(s.country)}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex gap-1.5">
                <select value={country} onChange={(e) => setCountry(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs">
                  {COUNTRIES.map(([code, name]) => (
                    <option key={code} value={code}>{name} ({code.toUpperCase()})</option>
                  ))}
                </select>
                <button onClick={handleStart} disabled={starting || !canStart || loading || !data?.enabled}
                  className="shrink-0 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-black text-white shadow-[0_6px_18px_-8px_rgba(16,185,129,0.8)] hover:bg-emerald-500 disabled:opacity-40">
                  {starting ? "↻ …" : "▶ تشغيل"}
                </button>
              </div>

              {viewed && (
                <button onClick={() => handleStop(viewed.id)} disabled={stoppingId === viewed.id}
                  className="mt-1.5 w-full rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-[11px] font-black text-red-200 hover:bg-red-500/25 disabled:opacity-40">
                  {stoppingId === viewed.id ? "…" : `■ إيقاف جلسة ${countryLabel(viewed.country)}`}
                </button>
              )}

              {!canStart && (
                <p className="mt-1.5 text-[10px] font-semibold text-yellow-400">
                  وصلت للحد الأقصى ({limits?.max_concurrent}) — أوقف جلسة أولاً
                </p>
              )}
            </div>

            {/* User cookies — every session opens fixed on Meta Business */}
            <div className={panelCard}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className={`${panelTitle} mb-0`}>الكوكيز</h3>
                {hasCookies && (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black text-emerald-300">
                    كوكيز محفوظة ✓
                  </span>
                )}
              </div>

              <p className="mb-2 rounded-lg border border-[#d9a521]/25 bg-[#d9a521]/5 px-2.5 py-1.5 text-[10px] leading-relaxed text-[#f2da95]">
                المتصفح بيفتح تلقائياً على Meta Business
                <span dir="ltr" className="font-mono"> (business.facebook.com)</span>
                وأداة BM Tools بتكون شغّالة على الصفحة.
              </p>

              <label className="mb-1 block text-[11px] font-bold text-slate-400">
                الكوكيز <span className="font-normal text-slate-500">(اختياري)</span>
              </label>
              <textarea dir="ltr" rows={3}
                placeholder={hasCookies
                  ? "محفوظة ✓ — الصق هنا لو عايز تستبدلها"
                  : "name=value; name2=value2   أو   JSON من Cookie-Editor"}
                value={myCookies} onChange={(e) => setMyCookies(e.target.value)}
                className="mb-2 w-full resize-none rounded-lg px-2.5 py-1.5 text-[11px]" />

              <div className="flex gap-1.5">
                <button onClick={saveSettings} disabled={savingSettings}
                  className="flex-1 rounded-lg bg-[#d9a521] px-3 py-1.5 text-xs font-black text-black hover:bg-[#e8b93a] disabled:opacity-50">
                  {savingSettings ? "…" : "حفظ الإعدادات"}
                </button>
                {hasCookies && (
                  <button onClick={clearCookies} disabled={savingSettings}
                    className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-50">
                    مسح الكوكيز
                  </button>
                )}
              </div>

              {settingsMsg && (
                <p className={`mt-1.5 text-[11px] font-semibold ${settingsMsg.includes("✓") ? "text-emerald-400" : "text-yellow-400"}`}>
                  {settingsMsg}
                </p>
              )}
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                حط الكوكيز واضغط «تشغيل» — الجلسة الجديدة هتفتح على Meta Business بالكوكيز دي وBM Tools شغّالة تلقائياً. الكوكيز بتتشفّر عند الحفظ وبتتطبق تلقائياً في كل جلسة.
              </p>
            </div>

            {/* Compact stats */}
            {statCards.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                {statCards.map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
                    <div className="text-xs font-black text-slate-100">{value}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Compact history */}
            {history.length > 0 && (
              <div className={panelCard}>
                <h3 className={panelTitle}>آخر الجلسات</h3>
                <div className="space-y-1">
                  {history.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-md border border-white/5 bg-white/[0.02] px-2 py-1 text-[10px] text-slate-400">
                      <span className="truncate">
                        {String(s.country || "").toUpperCase()} · {fmtDateTime(s.started_at)} · {s.duration_min}د
                      </span>
                      <span className={`shrink-0 ps-2 ${s.status === "expired" ? "text-orange-400" : s.status === "error" ? "text-red-400" : "text-slate-500"}`}>
                        {s.status === "expired" ? "انتهت" : s.status === "stopped" ? "إيقاف" : s.status === "error" ? "خطأ" : s.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {viewed && (
              <p className="px-1 text-center text-[10px] text-slate-600">
                بدأت {fmtTime(viewed.started_at)}
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

SmartBrowserPage.propTypes = {
  onClose: PropTypes.func.isRequired,
  closeLabel: PropTypes.string,
};
