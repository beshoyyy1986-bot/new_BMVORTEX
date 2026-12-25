// ============================================================
//  SMART BROWSER — session engine (Supabase Edge Function)
//
//  All provider interaction happens here, server-side. The
//  frontend only ever sees a session id + live view URL.
//
//  Required environment secrets:
//    SB_KEYS_SECRET      — passphrase used to encrypt API keys at rest
//    SB_WATCHDOG_SECRET  — shared secret for the scheduled watchdog call
//  Optional:
//    BROWSER_USE_API_BASE — defaults to https://api.browser-use.com/api/v4
//
//  Routes (all under /smart-browser):
//    POST   /start                    user: start a session
//    POST   /reinject  {id}           user: re-apply missing in-page tools
//    POST   /stop      {id}           user/admin: stop a session
//    GET    /mine                     user: own sessions + quota summary
//    PUT    /my-settings              user: save own start page + cookies
//    POST   /sweep                    watchdog (x-watchdog-secret header)
//    GET    /admin/keys               admin: list keys (encrypted, masked)
//    POST   /admin/keys               admin: add {label, key}
//    PATCH  /admin/keys/{id}          admin: {is_active?, label?}
//    DELETE /admin/keys/{id}          admin: remove key
//    GET    /admin/settings           admin: global settings
//    PUT    /admin/settings           admin: update global settings
//    GET    /admin/plans              admin: list plans
//    POST   /admin/plans              admin: upsert plan
//    DELETE /admin/plans/{name}       admin: remove plan
//    GET    /admin/limits             admin: per-user limits
//    PUT    /admin/limits/{userId}    admin: upsert user limits/overrides
//    DELETE /admin/limits/{userId}    admin: remove user limits row
//    GET    /admin/sessions           admin: live + recent sessions
//    POST   /admin/sessions/{id}/stop admin: force stop any session
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { BM_TOOLS_JS } from "./bm-tools.ts";
import { EXT_TOOLS_JS } from "./ext-tools.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEYS_SECRET = Deno.env.get("SB_KEYS_SECRET") ?? "";
const WATCHDOG_SECRET = Deno.env.get("SB_WATCHDOG_SECRET") ?? "";
const PROVIDER_BASE = (Deno.env.get("BROWSER_USE_API_BASE") ?? "https://api.browser-use.com/api/v4").replace(/\/$/, "");

// Every session opens fixed on Meta Business Suite, whatever link may have
// been saved before (per-user or global). The user only supplies cookies.
const FIXED_START_URL = "https://business.facebook.com/latest";

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ── HTTP helpers ────────────────────────────────────────────────
function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
    // Production site + any subdomain, plus Cloudflare preview deployments.
    return host === "pntr.dev" || host.endsWith(".pntr.dev")
      || host.endsWith(".pages.dev") || host.endsWith(".workers.dev");
  } catch {
    return false;
  }
}

function corsHeaders(origin: string | null) {
  const allowed = isAllowedOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin! : "https://beshoy.pntr.dev",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-watchdog-secret",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(data: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function routePath(req: Request) {
  const pathname = new URL(req.url).pathname;
  const marker = pathname.indexOf("/smart-browser");
  if (marker >= 0) return pathname.slice(marker + "/smart-browser".length) || "/";
  return pathname;
}

async function bodyJson(req: Request): Promise<Record<string, unknown>> {
  try { return await req.json(); } catch { return {}; }
}

// ── Auth ────────────────────────────────────────────────────────
async function requireUser(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Authorization header required");
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) throw new Error("Invalid or expired token");
  const { data: profile } = await admin.from("profiles").select("role, is_frozen").eq("id", user.id).maybeSingle();
  return { user, profile };
}

async function requireAdmin(req: Request) {
  const { user, profile } = await requireUser(req);
  if (!profile || !["admin", "owner"].includes(profile.role)) throw new Error("Admin access required");
  return { user, role: profile.role };
}

function requireWatchdog(req: Request) {
  const secret = req.headers.get("x-watchdog-secret") ?? "";
  if (!WATCHDOG_SECRET || secret !== WATCHDOG_SECRET) throw new Error("Watchdog authentication failed");
}

// ── Key encryption (AES-256-GCM) ────────────────────────────────
async function aesKey(): Promise<CryptoKey> {
  if (!KEYS_SECRET) throw new Error("SB_KEYS_SECRET is not configured on the server");
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(KEYS_SECRET));
  return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptKey(plain: string): Promise<string> {
  const k = await aesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(plain));
  const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  return `${b64(iv.buffer)}.${b64(ct)}`;
}

async function decryptKey(stored: string): Promise<string> {
  const k = await aesKey();
  const [ivPart, ctPart] = stored.split(".");
  if (!ivPart || !ctPart) throw new Error("Corrupt encrypted key record");
  const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(ivPart) }, k, unb64(ctPart).buffer as ArrayBuffer);
  return new TextDecoder().decode(plain);
}

// ── Provider API ────────────────────────────────────────────────
type ProviderBrowser = { id: string; live_url?: string; cdp_url?: string };

async function providerCreate(apiKey: string, opts: { country: string; timeoutMin: number }): Promise<ProviderBrowser> {
  const res = await fetch(`${PROVIDER_BASE}/browsers`, {
    method: "POST",
    headers: { "X-Browser-Use-API-Key": apiKey, "Content-Type": "application/json" },
    // REST v4 fields are camelCase (the desktop SDK accepted snake_case
    // kwargs and converted them; raw REST does not). Timeout is minutes,
    // 1..240 max per the provider API.
    body: JSON.stringify({
      proxyCountryCode: opts.country,
      timeout: Math.min(240, Math.max(1, Math.round(opts.timeoutMin))),
      allowResizing: true,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Provider create failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  const data = JSON.parse(text);
  const id = String(data.id ?? data.browser_id ?? "");
  if (!id) throw new Error("Provider returned no session id");
  // The provider API uses camelCase; accept snake_case too for safety.
  const browser: ProviderBrowser = {
    id,
    live_url: data.liveUrl ?? data.live_url ?? null,
    cdp_url: data.cdpUrl ?? data.cdp_url ?? undefined,
  };
  // Restricted API keys get no live view (liveUrl: null). Without it the
  // user would see an endless "preparing" spinner, so stop the just-created
  // browser (avoid orphan billing) and fail this key — the caller falls
  // through to the next key and marks the error for the admin.
  if (!browser.live_url) {
    await providerStop(apiKey, id).catch(() => {});
    const err = new Error("Provider returned no live view URL — this API key appears restricted; a full-access key is required");
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  return browser;
}

async function providerStop(apiKey: string, providerId: string): Promise<boolean> {
  try {
    const res = await fetch(`${PROVIDER_BASE}/browsers/${encodeURIComponent(providerId)}`, {
      method: "PATCH",
      headers: { "X-Browser-Use-API-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop" }),
    });
    return res.ok || [404, 409, 410].includes(res.status);
  } catch {
    return false;
  }
}

// ── Session setup (URL + cookies + auto scripts) via CDP ────────
// Applied once right after the provider creates the browser, server-side.
// The user never sees or types any of this.
type SessionSetup = { startUrl: string | null; cookieRaw: string | null; adminScripts: string[] };

async function getSessionSetup(): Promise<SessionSetup> {
  const { data } = await admin.from("browser_settings")
    .select("start_url, cookies_encrypted").eq("id", 1).maybeSingle();
  const { data: scripts } = await admin.from("browser_auto_scripts")
    .select("code").eq("is_enabled", true).order("created_at", { ascending: true });
  let cookieRaw: string | null = null;
  if (data?.cookies_encrypted) {
    try { cookieRaw = await decryptKey(data.cookies_encrypted); } catch { cookieRaw = null; }
  }
  return {
    startUrl: data?.start_url?.trim() || null,
    cookieRaw,
    scripts: (scripts ?? []).map((s: { code: string }) => s.code).filter((c) => typeof c === "string" && c.trim()),
  };
}

// Per-user setup (start page + cookies saved by the user themselves in the
// side panel). Same encryption envelope as the provider keys. When present,
// a user's values take priority over the admin-managed global defaults for
// that user's own sessions.
async function getUserSetup(userId: string): Promise<{ startUrl: string | null; cookieRaw: string | null }> {
  const { data } = await admin.from("browser_user_settings")
    .select("start_url, cookies_encrypted").eq("user_id", userId).maybeSingle();
  let cookieRaw: string | null = null;
  if (data?.cookies_encrypted) {
    try { cookieRaw = await decryptKey(data.cookies_encrypted); } catch { cookieRaw = null; }
  }
  return {
    startUrl: data?.start_url?.trim() || null,
    cookieRaw: cookieRaw?.trim() || null,
  };
}

type CdpCookie = Record<string, unknown>;

function normalizeCookies(raw: string, url: string): CdpCookie[] {
  raw = (raw || "").trim();
  if (!raw) return [];
  const out: CdpCookie[] = [];
  const sameSiteMap: Record<string, string> = {
    no_restriction: "None", none: "None", lax: "Lax", strict: "Strict", unspecified: "Lax",
  };
  if (raw[0] === "[" || raw[0] === "{") {
    let data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) data = (data as { cookies?: unknown })?.cookies ?? [data];
    for (const c of (data as Array<Record<string, unknown>>)) {
      if (!c || !c.name) continue;
      const ck: CdpCookie = { name: String(c.name), value: String(c.value ?? "") };
      if (c.domain) {
        ck.domain = String(c.domain);
        ck.path = typeof c.path === "string" && c.path ? c.path : "/";
      } else if (url) {
        ck.url = url;
      } else {
        continue; // no domain and no start page to bind the cookie to
      }
      const exp = c.expires ?? c.expirationDate;
      if (typeof exp === "number" && exp > 0) ck.expires = exp;
      if ("httpOnly" in c) ck.httpOnly = Boolean(c.httpOnly);
      if ("secure" in c) ck.secure = Boolean(c.secure);
      const ss = String(c.sameSite ?? "").toLowerCase();
      if (sameSiteMap[ss]) ck.sameSite = sameSiteMap[ss];
      out.push(ck);
    }
  } else {
    for (const part of raw.split(";")) {
      const i = part.indexOf("=");
      if (i > 0) {
        const name = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        if (!name) continue;
        const ck: CdpCookie = { name, value };
        if (url) ck.url = url; else continue;
        out.push(ck);
      }
    }
  }
  return out;
}

// Mirror the desktop tool's auto_js wrapper: top frame only, run at
// DOMContentLoaded (scripts like BM Tools touch the DOM and must not
// execute raw at document-start), errors logged not fatal.
function wrapScript(source: string): string {
  return (
    `(()=>{if(window.top!==window)return;const run=()=>{try{(async()=>{\n${source}\n})().catch(e=>console.error(e))}catch(e){console.error(e)}};` +
    `if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();})();`
  );
}

type CdpConn = {
  send: (method: string, params?: Record<string, unknown>, sessionId?: string, timeoutMs?: number) => Promise<Record<string, any>>;
  onEvent: (cb: (msg: Record<string, any>) => void) => void;
  close: () => void;
};

// One short-lived CDP connection. cdpUrl may be an http(s) discovery
// endpoint (Playwright/Puppeteer fetch /json/version first) or a direct
// wss endpoint. Resolve accordingly — opening a WebSocket to an https URL
// fails immediately, which previously meant cookies/start page/scripts
// were silently never applied.
async function connectCdp(cdpUrl: string): Promise<CdpConn> {
  let wsUrl = cdpUrl;
  if (/^https?:\/\//i.test(cdpUrl)) {
    const res = await fetch(`${cdpUrl.replace(/\/$/, "")}/json/version`);
    if (!res.ok) throw new Error(`CDP discovery failed (HTTP ${res.status})`);
    const ver = await res.json();
    wsUrl = String(ver?.webSocketDebuggerUrl ?? "");
    if (!wsUrl) throw new Error("CDP discovery returned no websocket URL");
  }
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("CDP connect timeout")), 12_000);
    ws.onopen = () => { clearTimeout(t); resolve(); };
    ws.onerror = () => { clearTimeout(t); reject(new Error("CDP connection failed")); };
  });
  let seq = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const listeners: Array<(msg: Record<string, any>) => void> = [];
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg?.id && pending.has(msg.id)) {
        const p = pending.get(msg.id)!;
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message ?? "CDP error"));
        else p.resolve(msg.result);
      } else if (msg?.method) {
        for (const cb of listeners) { try { cb(msg); } catch { /* ignore */ } }
      }
    } catch { /* ignore non-JSON frames */ }
  };
  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 10_000) =>
    new Promise<Record<string, any>>((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      try {
        ws.send(JSON.stringify(payload));
      } catch (e) {
        pending.delete(id);
        reject(e instanceof Error ? e : new Error("CDP send failed"));
        return;
      }
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error(`CDP ${method} timeout`));
      }, timeoutMs);
    });
  return {
    send,
    onEvent: (cb) => { listeners.push(cb); },
    close: () => { try { ws.close(); } catch { /* already closed */ } },
  };
}

async function evalWrapped(conn: CdpConn, sessionId: string, source: string, label: string): Promise<boolean> {
  try {
    const r = await conn.send("Runtime.evaluate", { expression: wrapScript(source), returnByValue: true }, sessionId, 30_000);
    if (r.exceptionDetails) {
      console.error(`smart-browser: evaluate ${label} exception:`, r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "unknown");
      return false;
    }
    return true;
  } catch (e) {
    console.error(`smart-browser: evaluate ${label} failed:`, e instanceof Error ? e.message : String(e));
    return false;
  }
}

async function applySessionSetup(cdpUrl: string | undefined, setup: SessionSetup): Promise<void> {
  const bundled = [EXT_TOOLS_JS, BM_TOOLS_JS];
  const allScripts = [...setup.adminScripts, ...bundled];
  const wantsWork = !!setup.startUrl || !!setup.cookieRaw?.trim() || allScripts.length > 0;
  if (!wantsWork || !cdpUrl) return;
  const conn = await connectCdp(cdpUrl);
  try {
    const targets = await conn.send("Target.getTargets");
    let targetId = (targets.targetInfos ?? []).find((t: { type?: string }) => t.type === "page")?.targetId;
    if (!targetId) {
      const created = await conn.send("Target.createTarget", { url: "about:blank" });
      targetId = created.targetId;
    }
    const { sessionId } = await conn.send("Target.attachToTarget", { targetId, flatten: true });
    await conn.send("Page.enable", {}, sessionId).catch(() => {});
    await conn.send("Runtime.enable", {}, sessionId).catch(() => {});
    const startUrl = setup.startUrl ?? "";
    const cookies = normalizeCookies(setup.cookieRaw ?? "", startUrl);
    if (cookies.length) {
      await conn.send("Network.enable", {}, sessionId).catch(() => {});
      await conn.send("Network.setCookies", { cookies }, sessionId);
    }
    // Register for future documents while this connection lives. In
    // Chromium these registrations are scoped to the CDP session that made
    // them and are dropped when the socket closes (verified locally), and
    // they never cover other tabs — so they are only a best-effort bonus.
    // The direct evaluates below, plus the /reinject endpoint the page
    // polls for the life of the session, are what keep the tools present
    // across navigations.
    for (let i = 0; i < allScripts.length; i++) {
      try {
        await conn.send("Page.addScriptToEvaluateOnNewDocument", { source: wrapScript(allScripts[i]) }, sessionId);
      } catch (e) {
        console.error(`smart-browser: addScriptToEvaluateOnNewDocument #${i} failed:`, e instanceof Error ? e.message : String(e));
      }
    }
    if (startUrl) {
      const loaded = new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 15_000);
        conn.onEvent((msg) => {
          if (msg.method === "Page.loadEventFired" && msg.sessionId === sessionId) { clearTimeout(t); resolve(); }
        });
      });
      await conn.send("Page.navigate", { url: startUrl }, sessionId);
      await loaded;
      // Run the bundled tools right away on the loaded document. Both are
      // safe to run again (BM Tools destroys its previous instance; the
      // ext shim guards itself), so this cannot double-apply them.
      for (const src of bundled) await evalWrapped(conn, sessionId, src, "bundled tool");
    }
  } finally {
    conn.close();
  }
}

// Probe executed in the page: is BM Tools (#bmt) present, is the ext
// console version present (its side trigger #bm-trigger)?
const TOOL_PROBE =
  "(()=>({url:location.href,bm:!!document.getElementById('bmt'),ext:!!document.getElementById('bm-trigger')}))()";

function isFacebookUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.hostname === "facebook.com" || u.hostname.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

// Re-apply whichever bundled tool is missing from every open Facebook
// page target. Called repeatedly by the Smart Browser page while a
// session is open, because a one-time CDP registration does not survive
// socket close or page changes (new documents, new tabs, SPA routes
// that replace the document). Only missing tools are evaluated, so a
// document that already has both is left untouched.
async function reinjectSessionTools(cdpUrl: string, adminScripts: string[]) {
  const conn = await connectCdp(cdpUrl);
  const summary = { targets: 0, present: 0, injected: 0, skipped: 0 };
  try {
    const { targetInfos } = await conn.send("Target.getTargets");
    const pages = (targetInfos ?? []).filter((t: { type?: string }) => t.type === "page");
    summary.targets = pages.length;
    for (const t of pages) {
      if (!isFacebookUrl(String(t.url ?? ""))) { summary.skipped++; continue; }
      let sessionId: string | undefined;
      try {
        ({ sessionId } = await conn.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }));
        await conn.send("Page.enable", {}, sessionId).catch(() => {});
        await conn.send("Runtime.enable", {}, sessionId).catch(() => {});
        // Probe twice: a navigation may be mid-flight and destroy the
        // execution context between attach and evaluate.
        let probe: Record<string, any> | null = null;
        for (let attempt = 0; attempt < 2 && !probe; attempt++) {
          try {
            const r = await conn.send("Runtime.evaluate", { expression: TOOL_PROBE, returnByValue: true }, sessionId, 8_000);
            if (!r.exceptionDetails) probe = r.result?.value ?? null;
          } catch { /* retry below */ }
          if (!probe) await new Promise((r2) => setTimeout(r2, 700));
        }
        if (!probe || !isFacebookUrl(String(probe.url ?? ""))) { summary.skipped++; continue; }
        if (probe.bm && probe.ext) { summary.present++; continue; }
        const toRun: Array<{ src: string; label: string }> = [];
        // Admin auto-scripts have no presence marker; re-run them only on a
        // document where neither bundled tool is present (a fresh document
        // where nothing has run yet).
        if (!probe.bm && !probe.ext) for (const src of adminScripts) toRun.push({ src, label: "admin script" });
        if (!probe.ext) toRun.push({ src: EXT_TOOLS_JS, label: "ext tools" });
        if (!probe.bm) toRun.push({ src: BM_TOOLS_JS, label: "bm tools" });
        for (const item of toRun) await evalWrapped(conn, sessionId, item.src, item.label);
        summary.injected++;
      } catch (e) {
        console.error("smart-browser: reinject target failed:", e instanceof Error ? e.message : String(e));
        summary.skipped++;
      }
    }
  } finally {
    conn.close();
  }
  console.log("smart-browser: reinject", JSON.stringify(summary));
  return summary;
}

// Fallback for sessions created before cdp_url was stored encrypted:
// ask the provider for the browser's current CDP URL.
async function providerGetCdpUrl(apiKey: string, providerId: string): Promise<string | null> {
  try {
    const res = await fetch(`${PROVIDER_BASE}/browsers/${encodeURIComponent(providerId)}`, {
      headers: { "X-Browser-Use-API-Key": apiKey },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return String(data.cdpUrl ?? data.cdp_url ?? "") || null;
  } catch {
    return null;
  }
}

// ── Settings / limits resolution ────────────────────────────────
type GlobalSettings = { enabled: boolean; max_session_min: number; max_total_sessions: number };

async function getSettings(): Promise<GlobalSettings> {
  const { data, error } = await admin.from("browser_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  return {
    enabled: data?.enabled ?? true,
    max_session_min: Number(data?.max_session_min ?? 120),
    max_total_sessions: Number(data?.max_total_sessions ?? 0),
  };
}

type EffectiveLimits = {
  max_concurrent: number;
  max_session_min: number;
  quota_minutes: number | null;   // null = unlimited
  quota_period: "daily" | "monthly" | "once";
  max_sessions_period: number | null;
  allowed_countries: string[] | null;
  expires_at: string | null;
};

function periodStart(period: "daily" | "monthly" | "once"): string | null {
  const now = new Date();
  if (period === "daily") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  if (period === "monthly") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  return null; // "once" = all time
}

async function resolveLimits(userId: string, settings: GlobalSettings): Promise<EffectiveLimits> {
  const { data: ul } = await admin.from("user_browser_limits").select("*").eq("user_id", userId).maybeSingle();
  let plan: Record<string, unknown> | null = null;
  if (ul?.plan_name) {
    const { data } = await admin.from("browser_plans").select("*").eq("name", ul.plan_name).maybeSingle();
    plan = data ?? null;
  }
  const pick = (override: unknown, planVal: unknown, fallback: unknown) => {
    if (override !== null && override !== undefined && override !== "") return override;
    if (planVal !== null && planVal !== undefined && planVal !== "") return planVal;
    return fallback;
  };
  const num = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isFinite(n) && v !== null && v !== undefined && v !== "" ? n : null;
  };
  return {
    max_concurrent: Number(pick(ul?.o_max_concurrent, plan?.max_concurrent, 1)),
    max_session_min: Number(pick(ul?.o_max_session_min, plan?.max_session_min, settings.max_session_min)),
    quota_minutes: num(pick(ul?.o_quota_minutes, plan?.quota_minutes, null)),
    quota_period: (pick(ul?.o_quota_period, plan?.quota_period, "monthly") as "daily" | "monthly" | "once") ?? "monthly",
    max_sessions_period: num(pick(ul?.o_max_sessions_period, plan?.max_sessions_period, null)),
    allowed_countries: (pick(ul?.o_allowed_countries, plan?.allowed_countries, null) as string[] | null) ?? null,
    expires_at: ul?.expires_at ?? null,
  };
}

async function usageSummary(userId: string, limits: EffectiveLimits) {
  const start = periodStart(limits.quota_period);
  let q = admin.from("browser_session_usage").select("minutes").eq("user_id", userId);
  if (start) q = q.gte("created_at", start);
  const { data: usage } = await q;
  const usedMinutes = (usage ?? []).reduce((s, r) => s + Number(r.minutes ?? 0), 0);

  let sq = admin.from("browser_sessions").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (start) sq = sq.gte("started_at", start);
  const { count: sessionsInPeriod } = await sq;

  const { count: activeCount } = await admin
    .from("browser_sessions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("status", "active").gt("expires_at", new Date().toISOString());

  const quotaRemaining = limits.quota_minutes === null ? null : Math.max(0, limits.quota_minutes - usedMinutes);
  return { used_minutes: Math.round(usedMinutes * 100) / 100, quota_remaining: quotaRemaining,
           sessions_in_period: sessionsInPeriod ?? 0, active_count: activeCount ?? 0 };
}

// ── Watchdog: platform-side stop for finished-but-not-stopped ──
async function runSweep() {
  await admin.rpc("sweep_expired_browser_sessions");

  // Stop provider browsers for rows we marked finished but never confirmed.
  const { data: pending } = await admin
    .from("browser_sessions")
    .select("id, provider_id, api_key_id")
    .eq("provider_stopped", false)
    .not("provider_id", "is", null)
    .in("status", ["expired", "stopped", "error"])
    .limit(50);
  if (!pending?.length) return { stopped: 0 };

  let stopped = 0;
  for (const row of pending) {
    let ok = false;
    if (row.api_key_id) {
      const { data: keyRow } = await admin.from("browser_api_keys").select("key_encrypted").eq("id", row.api_key_id).maybeSingle();
      if (keyRow?.key_encrypted) {
        try { ok = await providerStop(await decryptKey(keyRow.key_encrypted), row.provider_id); } catch { ok = false; }
      }
    }
    if (!ok) {
      // Key missing/decryption failed: try every active key as a fallback.
      const { data: keys } = await admin.from("browser_api_keys").select("key_encrypted").eq("is_active", true);
      for (const k of keys ?? []) {
        try { if (await providerStop(await decryptKey(k.key_encrypted), row.provider_id)) { ok = true; break; } } catch { /* next */ }
      }
    }
    if (ok) {
      await admin.from("browser_sessions").update({ provider_stopped: true }).eq("id", row.id);
      stopped += 1;
    }
  }
  return { stopped };
}

// ── Least-loaded key selection ──────────────────────────────────
async function pickKeys(): Promise<Array<{ id: string; plain: string }>> {
  const { data: keys, error } = await admin
    .from("browser_api_keys").select("id, key_encrypted").eq("is_active", true);
  if (error) throw error;
  if (!keys?.length) throw new Error("No active keys configured. Contact support.");

  // Count active sessions per key; ascending = least loaded first.
  const { data: sessions } = await admin
    .from("browser_sessions").select("api_key_id").eq("status", "active").gt("expires_at", new Date().toISOString());
  const load = new Map<string, number>();
  for (const s of sessions ?? []) if (s.api_key_id) load.set(s.api_key_id, (load.get(s.api_key_id) ?? 0) + 1);

  const sorted = [...keys].sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0));
  const out: Array<{ id: string; plain: string }> = [];
  // One undecryptable key (e.g. stored under a different SB_KEYS_SECRET)
  // must not block the healthy keys — skip it, mark it, keep going. Only
  // when NO key decrypts do we fail, surfacing the underlying reason
  // (missing/mismatched SB_KEYS_SECRET) to the caller.
  let firstDecryptError = "";
  for (const k of sorted) {
    try {
      out.push({ id: k.id, plain: await decryptKey(k.key_encrypted) });
    } catch (e) {
      const msg = `Stored key could not be decrypted: ${e instanceof Error ? e.message : String(e)}`;
      if (!firstDecryptError) firstDecryptError = msg;
      await markKeyError(k.id, msg).catch(() => {});
    }
  }
  if (!out.length) throw new Error(firstDecryptError || "No active keys configured. Contact support.");
  return out;
}

async function markKeyError(keyId: string, message: string) {
  await admin.from("browser_api_keys")
    .update({ last_error: message.slice(0, 300), updated_at: new Date().toISOString() })
    .eq("id", keyId);
}

// ── Start a session (full server-side enforcement) ─────────────
async function startSession(userId: string, input: Record<string, unknown>) {
  const settings = await getSettings();
  if (!settings.enabled) throw new Error("This tool is temporarily disabled");

  const { data: profile } = await admin.from("profiles").select("is_frozen, role, allowed_types").eq("id", userId).maybeSingle();
  if (profile?.is_frozen) throw new Error("Your account is frozen");
  const role = profile?.role;
  const allowedTools = Array.isArray(profile?.allowed_types) ? profile.allowed_types : [];
  if (role !== "admin" && role !== "owner" && !allowedTools.includes("smart_browser"))
    throw new Error("Smart Browser is not enabled for your account");

  const country = String(input.country ?? "us").toLowerCase().slice(0, 2);
  if (!/^[a-z]{2}$/.test(country)) throw new Error("Invalid country code");

  const limits = await resolveLimits(userId, settings);

  if (limits.expires_at && new Date(limits.expires_at) <= new Date())
    throw new Error("Your subscription has expired");

  if (limits.allowed_countries && !limits.allowed_countries.map((c) => c.toLowerCase()).includes(country))
    throw new Error("This location is not included in your plan");

  const summary = await usageSummary(userId, limits);
  if (summary.active_count >= limits.max_concurrent)
    throw new Error(`You already have ${limits.max_concurrent} session(s) running. Stop one first.`);

  if (settings.max_total_sessions > 0) {
    const { count: totalActive } = await admin
      .from("browser_sessions").select("id", { count: "exact", head: true })
      .eq("status", "active").gt("expires_at", new Date().toISOString());
    if ((totalActive ?? 0) >= settings.max_total_sessions)
      throw new Error("The service is at capacity right now. Try again shortly.");
  }

  if (limits.max_sessions_period !== null && summary.sessions_in_period >= limits.max_sessions_period)
    throw new Error("You reached the session limit for this period");

  if (summary.quota_remaining !== null && summary.quota_remaining < 1)
    throw new Error("You used all the minutes available for this period");

  // Duration = min(per-user cap, global cap, remaining quota).
  // NOTE: the remaining quota lives on `summary` (usageSummary), not on
  // `limits` — reading limits.quota_remaining yielded undefined → NaN →
  // an invalid expiry Date that crashed with "Invalid time value".
  let durationMin = Math.min(limits.max_session_min, settings.max_session_min);
  if (summary.quota_remaining !== null && Number.isFinite(summary.quota_remaining))
    durationMin = Math.min(durationMin, Math.floor(summary.quota_remaining));
  durationMin = Math.max(1, Math.floor(durationMin));
  if (!Number.isFinite(durationMin) || durationMin < 1) durationMin = 1;

  // Create on the platform, trying the least-loaded key first; on a
  // key-level failure (auth/quota/blocked) mark it and fall to the next.
  const keys = await pickKeys();
  let browser: ProviderBrowser | null = null;
  let usedKeyId: string | null = null;
  let lastErr = "";
  for (const key of keys) {
    try {
      browser = await providerCreate(key.plain, { country, timeoutMin: durationMin });
      usedKeyId = key.id;
      break;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      const status = (e as Error & { status?: number }).status;
      await markKeyError(key.id, lastErr);
      // Hard key problems (auth/quota) → skip to next key. Other errors → also try next.
      if (status && status < 500 && status !== 429) continue;
    }
  }
  if (!browser) throw new Error(`Could not start a session: ${lastErr || "no usable keys"}`);

  // Apply the session setup automatically. The start page is FIXED to Meta
  // Business (any previously saved link is ignored); the user's own saved
  // cookies win over the admin-managed global defaults; global auto-run JS
  // scripts (BM Tools) always apply. Best-effort — a setup hiccup must
  // never block the user's session from starting.
  try {
    const [adminSetup, userSetup] = await Promise.all([getSessionSetup(), getUserSetup(userId)]);
    await applySessionSetup(browser.cdp_url, {
      startUrl: FIXED_START_URL,
      cookieRaw: userSetup.cookieRaw ?? adminSetup.cookieRaw,
      // Admin-managed auto scripts first, then the bundled BM TOOLS console
      // version (ext.json), then BM Tools Pro last so its hooks/panel install
      // on top. BM Tools destroys any prior instance of itself, so this also
      // covers a stale copy left in the DB scripts; the ext console shim
      // guards itself against re-injection (window.__BM_CONSOLE_SHIM__).
      adminScripts: adminSetup.scripts,
    });
  } catch (e) {
    console.error("smart-browser setup failed:", e instanceof Error ? e.message : String(e));
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + durationMin * 60_000);
  if (Number.isNaN(expiresAt.getTime())) {
    // Never leave an orphan provider browser behind on a calculation bug.
    // NOTE: keys[].plain is already decrypted — do not decryptKey() it again.
    const plainKey = keys.find((k) => k.id === usedKeyId)?.plain;
    if (plainKey) await providerStop(plainKey, browser.id).catch(() => {});
    throw new Error("Session duration could not be calculated — contact support");
  }
  const { data: session, error } = await admin.from("browser_sessions").insert({
    user_id: userId,
    provider_id: browser.id,
    api_key_id: usedKeyId,
    // Stored encrypted, server-side only (never selected for the user):
    // lets /reinject reconnect over CDP to keep the tools present while
    // the user navigates. Best-effort — a failure must not block the
    // session; /reinject then falls back to asking the provider.
    cdp_url_encrypted: browser.cdp_url ? await encryptKey(browser.cdp_url).catch(() => null) : null,
    live_url: browser.live_url ?? null,
    country,
    status: "active",
    duration_min: durationMin,
    started_at: startsAt.toISOString(),
    expires_at: expiresAt.toISOString(),
  }).select("*").single();
  if (error) {
    // The provider browser exists but we have no row to track it — stop it
    // right away so it cannot run unattended. (plain is already decrypted.)
    try {
      const plainKey = keys.find((k) => k.id === usedKeyId)?.plain;
      if (plainKey) await providerStop(plainKey, browser.id);
    } catch { /* best effort */ }
    throw error;
  }

  await admin.from("browser_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", usedKeyId);

  // cdp_url stays server-side; the user only gets the live view link.
  return {
    id: session.id,
    live_url: browser.live_url ?? null,
    country,
    duration_min: durationMin,
    started_at: session.started_at,
    expires_at: session.expires_at,
  };
}

// ── Stop a session + record usage ───────────────────────────────
async function stopSession(sessionId: string, userId: string, isAdmin: boolean, reason: string) {
  const { data: session } = await admin.from("browser_sessions").select("*").eq("id", sessionId).maybeSingle();
  if (!session) throw new Error("Session not found");
  if (session.user_id !== userId && !isAdmin) throw new Error("This is not your session");
  if (session.status !== "active") return { ok: true, already: true };

  // Platform-side stop (best effort; watchdog retries if this fails).
  let stoppedOnPlatform = false;
  if (session.provider_id && session.api_key_id) {
    const { data: keyRow } = await admin.from("browser_api_keys").select("key_encrypted").eq("id", session.api_key_id).maybeSingle();
    if (keyRow?.key_encrypted) {
      try { stoppedOnPlatform = await providerStop(await decryptKey(keyRow.key_encrypted), session.provider_id); } catch { /* watchdog will retry */ }
    }
  }

  const now = new Date();
  const elapsedMin = Math.max(0, (now.getTime() - new Date(session.started_at).getTime()) / 60_000);
  const minutes = Math.round(Math.min(elapsedMin, session.duration_min) * 100) / 100;

  await admin.from("browser_sessions").update({
    status: reason === "timeout" ? "expired" : "stopped",
    stopped_at: now.toISOString(),
    stop_reason: reason,
    provider_stopped: stoppedOnPlatform,
  }).eq("id", sessionId);

  await admin.from("browser_session_usage").insert({
    user_id: session.user_id, session_id: sessionId, minutes,
  });

  return { ok: true, minutes };
}

// ── Main handler ────────────────────────────────────────────────
async function handle(req: Request) {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });

  const path = routePath(req);
  const method = req.method;

  // Health probe — lets the admin panel / deployment check confirm the
  // function is live without needing any credentials.
  if (path === "/health" && method === "GET") {
    return json({ ok: true, service: "smart-browser" }, 200, origin);
  }

  // Watchdog route — shared-secret auth, no user JWT.
  if (path === "/sweep" && method === "POST") {
    requireWatchdog(req);
    const result = await runSweep();
    return json({ ok: true, ...result }, 200, origin);
  }

  // ── Admin routes ──
  if (path.startsWith("/admin")) {
    const { user, role } = await requireAdmin(req);

    // USERS (for the per-user limits picker)
    if (path === "/admin/users" && method === "GET") {
      const { data, error } = await admin.from("profiles")
        .select("id, email, username, role").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ ok: true, users: data ?? [] }, 200, origin);
    }

    // KEYS
    if (path === "/admin/keys" && method === "GET") {
      const { data, error } = await admin.from("browser_api_keys")
        .select("id, label, key_hint, is_active, last_error, last_used_at, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json({ ok: true, keys: data ?? [] }, 200, origin);
    }
    if (path === "/admin/keys" && method === "POST") {
      const input = await bodyJson(req);
      const key = String(input.key ?? "").trim();
      const label = String(input.label ?? "").trim() || "key";
      if (!key) return json({ ok: false, error: "key is required" }, 400, origin);
      const encrypted = await encryptKey(key);
      const hint = `…${key.slice(-4)}`;
      const { data, error } = await admin.from("browser_api_keys")
        .insert({ label, key_encrypted: encrypted, key_hint: hint }).select("id, label, key_hint, is_active").single();
      if (error) throw error;
      return json({ ok: true, key: data }, 200, origin);
    }
    const keyMatch = path.match(/^\/admin\/keys\/([^/]+)$/);
    if (keyMatch) {
      const id = keyMatch[1];
      if (method === "PATCH") {
        const input = await bodyJson(req);
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof input.is_active === "boolean") patch.is_active = input.is_active;
        if (typeof input.label === "string") patch.label = input.label.slice(0, 80);
        if (input.clear_error === true) patch.last_error = null;
        if (Object.keys(patch).length === 1) return json({ ok: false, error: "Nothing to update" }, 400, origin);
        const { error } = await admin.from("browser_api_keys").update(patch).eq("id", id);
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
      if (method === "DELETE") {
        const { error } = await admin.from("browser_api_keys").delete().eq("id", id);
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
    }

    // GLOBAL SETTINGS
    if (path === "/admin/settings") {
      if (method === "GET") {
        const { data, error } = await admin.from("browser_settings").select("*").eq("id", 1).maybeSingle();
        if (error) throw error;
        return json({ ok: true, settings: data }, 200, origin);
      }
      if (method === "PUT") {
        const input = await bodyJson(req);
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof input.enabled === "boolean") patch.enabled = input.enabled;
        for (const key of ["max_session_min", "max_total_sessions"]) {
          if (input[key] !== undefined) {
            const v = Math.round(Number(input[key]));
            if (!Number.isFinite(v) || v < 0 || v > 100000) return json({ ok: false, error: `Invalid ${key}` }, 400, origin);
            patch[key] = v;
          }
        }
        if (typeof input.watchdog_url === "string") patch.watchdog_url = input.watchdog_url.trim() || null;
        if (Object.keys(patch).length === 1) return json({ ok: false, error: "Nothing to update" }, 400, origin);
        const { data, error } = await admin.from("browser_settings").upsert({ id: 1, ...patch }, { onConflict: "id" }).select("*").single();
        if (error) throw error;
        return json({ ok: true, settings: data }, 200, origin);
      }
    }

    // SESSION SETUP — preset start page, cookies and auto-run scripts.
    // Cookies are write-only from the admin panel (encrypted at rest);
    // the GET only reports whether cookies exist and a short hint.
    if (path === "/admin/setup" && method === "GET") {
      const { data, error } = await admin.from("browser_settings")
        .select("start_url, cookies_encrypted, cookies_hint").eq("id", 1).maybeSingle();
      if (error) throw error;
      const { data: scripts, error: se } = await admin.from("browser_auto_scripts")
        .select("id, name, code, is_enabled, created_at, updated_at").order("created_at", { ascending: true });
      if (se) throw se;
      return json({
        ok: true,
        setup: {
          start_url: data?.start_url ?? "",
          has_cookies: !!data?.cookies_encrypted,
          cookies_hint: data?.cookies_hint ?? "",
          scripts: scripts ?? [],
        },
      }, 200, origin);
    }
    if (path === "/admin/setup" && method === "PUT") {
      const input = await bodyJson(req);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof input.start_url === "string") {
        const u = input.start_url.trim();
        if (u && !/^https?:\/\/\S+$/i.test(u)) return json({ ok: false, error: "start_url must start with http:// or https://" }, 400, origin);
        patch.start_url = u || null;
      }
      if (typeof input.cookies === "string") {
        const c = input.cookies.trim();
        if (c) {
          patch.cookies_encrypted = await encryptKey(c);
          patch.cookies_hint = `${c.length} chars saved`;
        } else {
          patch.cookies_encrypted = null;
          patch.cookies_hint = null;
        }
      }
      if (input.clear_cookies === true) {
        patch.cookies_encrypted = null;
        patch.cookies_hint = null;
      }
      if (Object.keys(patch).length === 1) return json({ ok: false, error: "Nothing to update" }, 400, origin);
      const { error } = await admin.from("browser_settings").upsert({ id: 1, ...patch }, { onConflict: "id" });
      if (error) throw error;
      return json({ ok: true }, 200, origin);
    }

    // AUTO SCRIPTS — JS injected into every new page of every session
    if (path === "/admin/scripts" && method === "GET") {
      const { data, error } = await admin.from("browser_auto_scripts")
        .select("id, name, code, is_enabled, created_at, updated_at").order("created_at", { ascending: true });
      if (error) throw error;
      return json({ ok: true, scripts: data ?? [] }, 200, origin);
    }
    if (path === "/admin/scripts" && method === "POST") {
      const input = await bodyJson(req);
      const code = String(input.code ?? "").trim();
      const name = String(input.name ?? "").trim() || "script";
      if (!code) return json({ ok: false, error: "code is required" }, 400, origin);
      const { data, error } = await admin.from("browser_auto_scripts")
        .insert({ name: name.slice(0, 80), code, is_enabled: input.is_enabled !== false })
        .select("id, name, code, is_enabled").single();
      if (error) throw error;
      return json({ ok: true, script: data }, 200, origin);
    }
    const scriptMatch = path.match(/^\/admin\/scripts\/([^/]+)$/);
    if (scriptMatch) {
      const id = scriptMatch[1];
      if (method === "PUT" || method === "PATCH") {
        const input = await bodyJson(req);
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof input.name === "string") patch.name = input.name.trim().slice(0, 80) || "script";
        if (typeof input.code === "string") {
          if (!input.code.trim()) return json({ ok: false, error: "code cannot be empty" }, 400, origin);
          patch.code = input.code.trim();
        }
        if (typeof input.is_enabled === "boolean") patch.is_enabled = input.is_enabled;
        if (Object.keys(patch).length === 1) return json({ ok: false, error: "Nothing to update" }, 400, origin);
        const { error } = await admin.from("browser_auto_scripts").update(patch).eq("id", id);
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
      if (method === "DELETE") {
        const { error } = await admin.from("browser_auto_scripts").delete().eq("id", id);
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
    }

    // PLANS
    if (path === "/admin/plans" && method === "GET") {
      const { data, error } = await admin.from("browser_plans").select("*").order("name");
      if (error) throw error;
      return json({ ok: true, plans: data ?? [] }, 200, origin);
    }
    if (path === "/admin/plans" && method === "POST") {
      const input = await bodyJson(req);
      const name = String(input.name ?? "").trim().toLowerCase();
      if (!/^[a-z0-9_-]{1,40}$/.test(name)) return json({ ok: false, error: "Plan name must be 1-40 chars (letters, numbers, -, _)" }, 400, origin);
      const row = {
        name,
        max_concurrent: input.max_concurrent ?? null,
        max_session_min: input.max_session_min ?? null,
        quota_minutes: input.quota_minutes ?? null,
        quota_period: input.quota_period ?? null,
        max_sessions_period: input.max_sessions_period ?? null,
        allowed_countries: Array.isArray(input.allowed_countries) ? input.allowed_countries : null,
      };
      const { data, error } = await admin.from("browser_plans").upsert(row, { onConflict: "name" }).select("*").single();
      if (error) throw error;
      return json({ ok: true, plan: data }, 200, origin);
    }
    const planMatch = path.match(/^\/admin\/plans\/([^/]+)$/);
    if (planMatch && method === "DELETE") {
      const { error } = await admin.from("browser_plans").delete().eq("name", planMatch[1]);
      if (error) throw error;
      return json({ ok: true }, 200, origin);
    }

    // PER-USER LIMITS
    if (path === "/admin/limits" && method === "GET") {
      const { data, error } = await admin.from("user_browser_limits").select("*").order("updated_at", { ascending: false });
      if (error) throw error;
      return json({ ok: true, limits: data ?? [] }, 200, origin);
    }
    const limitMatch = path.match(/^\/admin\/limits\/([^/]+)$/);
    if (limitMatch) {
      const userId = limitMatch[1];
      if (method === "PUT") {
        const input = await bodyJson(req);
        const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
        const fields: Array<[string, string]> = [
          ["plan_name", "plan_name"],
          ["o_max_concurrent", "o_max_concurrent"],
          ["o_max_session_min", "o_max_session_min"],
          ["o_quota_minutes", "o_quota_minutes"],
          ["o_quota_period", "o_quota_period"],
          ["o_max_sessions_period", "o_max_sessions_period"],
          ["o_allowed_countries", "o_allowed_countries"],
          ["expires_at", "expires_at"],
        ];
        for (const [inputKey, dbKey] of fields) {
          if (Object.prototype.hasOwnProperty.call(input, inputKey)) row[dbKey] = input[inputKey] ?? null;
        }
        if (row.expires_at !== undefined && row.expires_at !== null && row.expires_at !== "") {
          const d = new Date(String(row.expires_at));
          if (Number.isNaN(d.getTime()))
            return json({ ok: false, error: "expires_at is not a valid date" }, 400, origin);
          row.expires_at = d.toISOString();
        } else if (row.expires_at === "") {
          row.expires_at = null;
        }
        if (row.o_quota_period !== undefined && row.o_quota_period !== null &&
            !["daily", "monthly", "once"].includes(String(row.o_quota_period)))
          return json({ ok: false, error: "quota_period must be daily, monthly or once" }, 400, origin);
        const { data, error } = await admin.from("user_browser_limits").upsert(row, { onConflict: "user_id" }).select("*").single();
        if (error) throw error;
        return json({ ok: true, limits: data }, 200, origin);
      }
      if (method === "DELETE") {
        const { error } = await admin.from("user_browser_limits").delete().eq("user_id", userId);
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
    }

    // SESSIONS
    if (path === "/admin/sessions" && method === "GET") {
      const { data, error } = await admin.from("browser_sessions")
        .select("*").order("started_at", { ascending: false }).limit(200);
      if (error) throw error;
      // Attach emails + key labels for the admin view.
      const userIds = [...new Set((data ?? []).map((s) => s.user_id).filter(Boolean))];
      const keyIds = [...new Set((data ?? []).map((s) => s.api_key_id).filter(Boolean))];
      const [{ data: profiles }, { data: keys }] = await Promise.all([
        userIds.length ? admin.from("profiles").select("id, email, username").in("id", userIds) : Promise.resolve({ data: [] as unknown[] }),
        keyIds.length ? admin.from("browser_api_keys").select("id, label").in("id", keyIds) : Promise.resolve({ data: [] as unknown[] }),
      ]);
      const emailOf = new Map((profiles ?? []).map((p: { id: string; email?: string; username?: string }) => [p.id, p.email || p.username || p.id.slice(0, 8)]));
      const keyLabel = new Map((keys ?? []).map((k: { id: string; label: string }) => [k.id, k.label]));
      const sessions = (data ?? []).map((s) => ({ ...s, user_label: emailOf.get(s.user_id) ?? s.user_id, key_label: s.api_key_id ? keyLabel.get(s.api_key_id) ?? null : null }));
      return json({ ok: true, sessions }, 200, origin);
    }
    const stopMatch = path.match(/^\/admin\/sessions\/([^/]+)\/stop$/);
    if (stopMatch && method === "POST") {
      const result = await stopSession(stopMatch[1], user.id, true, "admin");
      return json({ ok: true, ...result }, 200, origin);
    }

    return json({ ok: false, error: "Not found" }, 404, origin);
  }

  // /stop also works from navigator.sendBeacon during page unload, where
  // custom Authorization headers cannot be set. Accept the access token in
  // the body as a fallback and verify it exactly like the header.
  if (path === "/stop" && method === "POST") {
    const input = await bodyJson(req);
    const id = String(input.id ?? "");
    if (!id) return json({ ok: false, error: "id is required" }, 400, origin);
    const headerToken = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    const token = headerToken || (typeof input.token === "string" ? input.token : "");
    if (!token) return json({ ok: false, error: "Authorization header required" }, 401, origin);
    const { data: { user: stopUser }, error: authError } = await admin.auth.getUser(token);
    if (authError || !stopUser) return json({ ok: false, error: "Invalid or expired token" }, 401, origin);
    const { data: stopProfile } = await admin.from("profiles").select("role").eq("id", stopUser.id).maybeSingle();
    await runSweep().catch(() => {});
    const result = await stopSession(id, stopUser.id, stopProfile?.role === "admin" || stopProfile?.role === "owner", "user");
    return json({ ok: true, ...result }, 200, origin);
  }

  // ── User routes ──
  const { user, profile } = await requireUser(req);

  if (path === "/start" && method === "POST") {
    const input = await bodyJson(req);
    const result = await startSession(user.id, input);
    return json({ ok: true, session: result }, 200, origin);
  }

  // ── REINJECT — keep the bundled tools present while the user navigates.
  // CDP script registrations die with the socket that created them and
  // never cover other tabs, so the page polls this while a session is
  // open; each call reconnects over CDP, probes every Facebook page
  // target, and evaluates whichever tool is missing from that document.
  // Tool code and the CDP URL stay server-side.
  if (path === "/reinject" && method === "POST") {
    const input = await bodyJson(req);
    const id = String(input.id ?? "");
    if (!id) return json({ ok: false, error: "id is required" }, 400, origin);
    const { data: session } = await admin.from("browser_sessions")
      .select("user_id, status, expires_at, provider_id, api_key_id, cdp_url_encrypted")
      .eq("id", id).maybeSingle();
    if (!session) throw new Error("Session not found");
    const isAdmin = profile?.role === "admin" || profile?.role === "owner";
    if (session.user_id !== user.id && !isAdmin) throw new Error("This is not your session");
    if (session.status !== "active" || new Date(session.expires_at) <= new Date())
      return json({ ok: false, error: "Session is not active", inactive: true }, 200, origin);
    let cdpUrl: string | null = null;
    if (session.cdp_url_encrypted) {
      try { cdpUrl = await decryptKey(session.cdp_url_encrypted); } catch { cdpUrl = null; }
    }
    if (!cdpUrl && session.provider_id && session.api_key_id) {
      try {
        const { data: keyRow } = await admin.from("browser_api_keys").select("key_encrypted").eq("id", session.api_key_id).maybeSingle();
        if (keyRow?.key_encrypted) {
          cdpUrl = await providerGetCdpUrl(await decryptKey(keyRow.key_encrypted), session.provider_id);
        }
      } catch { cdpUrl = null; }
    }
    if (!cdpUrl) throw new Error("Session connection info unavailable — please start a new session");
    const adminSetup = await getSessionSetup();
    const summary = await reinjectSessionTools(cdpUrl, adminSetup.scripts);
    return json({ ok: true, ...summary }, 200, origin);
  }

  // ── MY SETUP — the user's own start page + cookies (side panel).
  // Cookies are write-only (encrypted at rest); GET only reports whether
  // cookies exist and a short hint, never the values.
  if (path === "/my-settings" && method === "PUT") {
    const input = await bodyJson(req);
    const row: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
    let touched = false;
    // The start page is fixed (Meta Business) — any saved link is replaced
    // so a stale URL from an older panel can never open a different site.
    row.start_url = FIXED_START_URL;
    touched = true;
    if (typeof input.cookies === "string") {
      const c = input.cookies.trim();
      if (c) {
        if (c.length > 200_000) return json({ ok: false, error: "الكوكيز طويلة جداً" }, 400, origin);
        row.cookies_encrypted = await encryptKey(c);
        row.cookies_hint = `${c.length} chars saved`;
      } else {
        // Empty string = remove saved cookies (explicit clear from the panel).
        row.cookies_encrypted = null;
        row.cookies_hint = null;
      }
      touched = true;
    }
    if (input.clear_cookies === true) {
      row.cookies_encrypted = null;
      row.cookies_hint = null;
      touched = true;
    }
    if (!touched) return json({ ok: false, error: "Nothing to update" }, 400, origin);
    const { error } = await admin.from("browser_user_settings").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    return json({ ok: true }, 200, origin);
  }

  if (path === "/mine" && method === "GET") {
    await runSweep().catch(() => {});
    const settings = await getSettings();
    const limits = await resolveLimits(user.id, settings);
    const summary = await usageSummary(user.id, limits);
    const [{ data: sessions }, { data: mySettings }] = await Promise.all([
      admin.from("browser_sessions")
        .select("id, country, status, duration_min, started_at, expires_at, stopped_at, stop_reason, live_url")
        .eq("user_id", user.id).order("started_at", { ascending: false }).limit(50),
      admin.from("browser_user_settings")
        .select("start_url, cookies_encrypted, cookies_hint").eq("user_id", user.id).maybeSingle(),
    ]);

    // Provider ids stay server-side; the user only needs the stored live view link.
    const safe = (sessions ?? []).map(({ id, country, status, duration_min, started_at, expires_at, stopped_at, stop_reason, live_url }) => ({
      id, country, status, duration_min, started_at, expires_at, stopped_at, stop_reason, live_url,
    }));

    return json({
      ok: true,
      enabled: settings.enabled,
      limits: {
        max_concurrent: limits.max_concurrent,
        max_session_min: Math.min(limits.max_session_min, settings.max_session_min),
        quota_minutes: limits.quota_minutes,
        quota_period: limits.quota_period,
        expires_at: limits.expires_at,
      },
      usage: summary,
      my_settings: {
        start_url: FIXED_START_URL,
        has_cookies: !!mySettings?.cookies_encrypted,
        cookies_hint: mySettings?.cookies_hint ?? "",
      },
      sessions: safe.filter((s) => s.status === "active"),
      history: safe.filter((s) => s.status !== "active"),
    }, 200, origin);
  }

  return json({ ok: false, error: "Not found" }, 404, origin);
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (error) {
    const origin = req.headers.get("Origin");
    const message = error instanceof Error ? error.message : "Unexpected server error";
    const status = /Authorization|token|access required|Watchdog/i.test(message) ? 401 : 400;
    return json({ ok: false, error: message }, status, origin);
  }
});