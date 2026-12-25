// BM Creator API for Cloudflare Pages Functions.
// This mirrors artifacts/api-server/src/routes/legacy/bmCreator.js, but uses
// only Web APIs so it can run on the same origin as the published frontend.

const FB_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const BM_NAMES = [
  "Nexora Soluções Digitais", "Vortex Mídia Online", "Conecta Marketing Digital",
  "Impulso Publicidade", "Pixel Criativo Studio", "Radar Digital", "Orbita Comunicações",
  "Zenith Soluções Web", "Lumina Digital", "Praxis Consultoria", "Sigma Mídia Group",
  "Apex Marketing", "Delta Comunicação", "Nova Mídia Interativa", "Prime Digital",
  "Vector Publicidade", "Fusion Media", "Catalyst Marketing", "Horizon Digital",
  "Elevate Digital", "Pulse Comunicações", "CoreTech Marketing", "Synergy Digital",
];

const PROFILE_IMAGES = [
  "https://i.postimg.cc/c1TKxNRp/Chat-GPT-Image-Jul-31-2026-08-30-00-PM.png",
  "https://i.postimg.cc/5yZW40n7/Chat-GPT-Image-Jul-29-2026-09-42-50-AM.png",
  "https://i.postimg.cc/DyLwWkLX/Chat-GPT-Image-Jul-31-2026-08-36-55-PM.png",
  "https://i.postimg.cc/VLQYPGpw/Chat-GPT-Image-Jul-31-2026-08-35-20-PM.png",
  "https://i.postimg.cc/mD4gNd4B/Chat-GPT-Image-Jul-31-2026-08-57-07-PM.png",
];

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function fail(reason, status = 200, extra = {}) {
  return jsonResponse({ ok: false, reason: String(reason || "Error"), ...extra }, status);
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error || "Error");
}

export async function readJsonBody(request) {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    const error = new Error("Invalid JSON request body");
    error.status = 400;
    throw error;
  }
}

// ── Cookie parsing ─────────────────────────────────────────────────────────
// Accepts a raw Cookie header (with or without the "Cookie:" prefix), a
// semicolon/newline separated string, a JSON array/object, JSON lines, or a
// Netscape cookies.txt export.

function validCookieName(name) {
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
}

function cleanCookieValue(value) {
  let text = String(value ?? "").trim();
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      text = text.slice(1, -1).trim();
    }
  }
  return text;
}

function addCookie(map, name, value) {
  const cleanName = String(name ?? "").trim().replace(/:$/, "");
  if (!validCookieName(cleanName) || value == null) return;
  map.set(cleanName, cleanCookieValue(value));
}

function collectCookies(value, map, depth = 0) {
  if (value == null || depth > 6) return;

  if (typeof value === "string") {
    parseCookieText(value, map, depth + 1);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectCookies(item, map, depth + 1);
    return;
  }

  if (typeof value !== "object") return;

  if ("name" in value && "value" in value) {
    addCookie(map, value.name, value.value);
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    if (entry == null) continue;
    if (["string", "number", "boolean"].includes(typeof entry)) {
      addCookie(map, key, entry);
    } else {
      collectCookies(entry, map, depth + 1);
    }
  }
}

function collectNameValuePairs(text, map) {
  const pattern =
    /name\s*["']?\s*:\s*["']([^"']+)["'][\s\S]{0,400}?value\s*["']?\s*:\s*["']([^"']*)["']/gi;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    addCookie(map, match[1], match[2]);
  }
}

function collectJsonLines(text, map) {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim().replace(/,$/, "");
    if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) continue;
    try {
      collectCookies(JSON.parse(trimmed), map, 1);
    } catch (_) {
      try {
        collectCookies(JSON.parse(trimmed.replace(/,\s*([}\]])/g, "$1")), map, 1);
      } catch (_) {}
    }
  }
}

function collectNetscapeCookies(text, map) {
  let found = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || (line.startsWith("#") && !line.startsWith("#HttpOnly_"))) continue;
    const parts = line.split("\t");
    if (parts.length < 7) continue;
    addCookie(map, parts[5], parts.slice(6).join("\t"));
    found = true;
  }
  return found;
}

function parseCookieText(text, map, depth = 0) {
  if (typeof text !== "string" || depth > 4) return;

  let value = text.replace(/^\uFEFF/, "").trim();
  value = value.replace(/^cookie\s*:\s*/i, "");
  if (!value) return;

  if (value.startsWith("[") || value.startsWith("{")) {
    try {
      collectCookies(JSON.parse(value), map, depth + 1);
      if (map.size) return;
    } catch (_) {}

    const repaired = value.replace(/,\s*([}\]])/g, "$1");
    if (repaired !== value) {
      try {
        collectCookies(JSON.parse(repaired), map, depth + 1);
        if (map.size) return;
      } catch (_) {}
    }

    const before = map.size;
    collectNameValuePairs(value, map);
    if (map.size > before) return;
    collectJsonLines(value, map);
    if (map.size > before) return;
  }

  if (collectNetscapeCookies(value, map)) return;

  for (const rawSegment of value.split(/;|\r?\n/)) {
    const segment = rawSegment.trim().replace(/^cookie\s*:\s*/i, "");
    const eq = segment.indexOf("=");
    if (eq <= 0) continue;
    addCookie(map, segment.slice(0, eq), segment.slice(eq + 1));
  }
}

export function buildCookieHeader(raw) {
  if (raw == null) return "";
  const map = new Map();
  if (Array.isArray(raw) || (raw && typeof raw === "object")) {
    collectCookies(raw, map);
  } else if (typeof raw === "string") {
    parseCookieText(raw, map);
  } else {
    return "";
  }
  return [...map.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

function extractFromCookieStr(cookieStr) {
  const get = (name) => {
    const match = String(cookieStr || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (!match) return null;
    try {
      return decodeURIComponent(match[1].trim());
    } catch (_) {
      return match[1].trim();
    }
  };
  return {
    cUser: get("c_user"),
    xs: get("xs"),
    fbDtsgCookie: get("fb_dtsg") || get("dtsg_ag") || get("dtsg"),
    igUserId: get("ds_user_id"),
  };
}

function firstMatch(text, patterns, filter = null) {
  if (!text) return null;
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const value = match[1].trim();
      if (!filter || filter(value)) return value;
    }
  }
  return null;
}

function extractFromHtml(html) {
  if (!html) {
    return { fbDtsg: null, lsd: null, accessToken: null, userId: null, bizId: null, igUserId: null, spinR: null, spinB: null, spinT: null };
  }

  const notEaa = (value) => value && !value.startsWith("EAA");
  const fbDtsg = firstMatch(html, [
    /DTSGInitialData[^}]{0,300}"token"\s*:\s*"([^"]{8,100})"/,
    /"DTSGInitialData"[^}]{0,300}"token"\s*:\s*"([^"]{8,100})"/,
    /"dtsg"\s*:\s*\{\s*"token"\s*:\s*"([^"]+)"/,
    /name="fb_dtsg"\s+value="([^"]+)"/,
    /name="fb_dtsg"\s+value='([^']+)'/,
    /"fb_dtsg"\s*,\s*"[^"]*"\s*,\s*"([^"]+)"/,
    /"s"\s*:\s*"fb_dtsg"\s*,\s*"v"\s*:\s*"([^"]+)"/,
    /"token"\s*:\s*"(NAf[A-Za-z0-9_-]+)"/,
    /"token"\s*:\s*"(NACP[A-Za-z0-9_-]+)"/,
    /"token"\s*:\s*"(NAfw[A-Za-z0-9_-]+)"/,
    /"token"\s*:\s*"(NAcP[A-Za-z0-9_-]+)"/,
    /"token"\s*:\s*"(NAbb[A-Za-z0-9_-]+)"/,
    /"fb_dtsg"\s*:\s*"([A-Za-z0-9_-]{8,})"/,
    /__DTSG\s*=\s*['"]([A-Za-z0-9_-]+)['"]/,
    /"token"\s*:\s*"([A-Za-z0-9_-]{12,80})"/,
  ], notEaa);

  const lsd = firstMatch(html, [
    /"LSD",\[\d+\],\{"token":"([^"]+)"\}/,
    /"LSD",\[\d+\],\{token:"([^"]+)"\}/,
    /"lsd"\s*:\s*"([^"]+)"/,
    /name="lsd"\s+value="([^"]+)"/,
    /"lsdToken"\s*:\s*"([^"]+)"/,
    /\["LSD",[^\]]*,"([A-Za-z0-9_-]{4,20})"\]/,
  ]);

  const accessToken = firstMatch(html, [
    /"accessToken"\s*:\s*"(EAA[A-Za-z0-9]+)"/,
    /"access_token"\s*:\s*"(EAA[A-Za-z0-9]+)"/,
    /"act_access_token"\s*:\s*"(EAA[A-Za-z0-9]+)"/,
    /"token"\s*:\s*"(EAA[A-Za-z0-9]{40,})"/,
    /(EAA[Bb][A-Za-z0-9]{60,})/,
    /(EAAG[A-Za-z0-9]{60,})/,
  ]);

  const userId = firstMatch(html, [
    /"actorID"\s*:\s*"(\d{6,})"/,
    /"userID"\s*:\s*"(\d{6,})"/,
    /"USER_ID"\s*:\s*"(\d{6,})"/,
    /"viewer_actor_id"\s*:\s*"(\d{6,})"/,
    /"uid"\s*:\s*(\d{6,})/,
    /"uid"\s*:\s*"(\d{6,})"/,
    /"profile_owner"\s*:\s*\{[^}]{0,200}"id"\s*:\s*"(\d{6,})"/,
    /"viewer"\s*:\s*\{[^}]{0,200}"id"\s*:\s*"(\d{6,})"/,
  ]);

  const bizId = firstMatch(html, [
    /"business_id"\s*:\s*"(\d{6,})"/,
    /"businessID"\s*:\s*"(\d{6,})"/,
    /"current_business_id"\s*:\s*"(\d{6,})"/,
    /"biz_id"\s*:\s*"(\d{6,})"/,
    /"selectedBusinessId"\s*:\s*"(\d{6,})"/,
    /[?&]business_id=(\d{6,})/,
  ]);

  const igUserId = firstMatch(html, [
    /"viewerId"\s*:\s*"(\d{6,})"/,
    /"ids"\s*:\s*\{\s*"(\d{6,})"/,
    /"ds_user_id"\s*:\s*"(\d{6,})"/,
    /"userId"\s*:\s*(\d{6,})/,
  ]);

  const spinR = firstMatch(html, [
    /"__spin_r"\s*:\s*(\d{6,})/,
    /__spin_r=(\d{6,})/,
  ]);
  const spinB = firstMatch(html, [
    /"__spin_b"\s*:\s*"([^"]+)"/,
  ]);
  const spinT = firstMatch(html, [
    /"__spin_t"\s*:\s*(\d{10,})/,
    /__spin_t=(\d{10,})/,
  ]);

  return { fbDtsg, lsd, accessToken, userId, bizId, igUserId, spinR, spinB, spinT };
}

export function extractBusinessId(input) {
  if (input == null) return null;
  if (typeof input === "number") {
    const text = String(input);
    return /^\d{6,}$/.test(text) ? text : null;
  }
  if (typeof input !== "string") return null;

  const text = input.trim();
  if (/^\d{6,}$/.test(text)) return text;

  const patterns = [
    /"business_id"\s*:\s*"(\d{6,})"/,
    /"biz_id"\s*:\s*"(\d{6,})"/,
    /"selectedBusinessId"\s*:\s*"(\d{6,})"/,
    /[?&]business_id=(\d{6,})/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }

  try {
    const url = new URL(text.startsWith("http") ? text : `https://x.com/?${text}`);
    for (const name of ["business_id", "biz_id", "bid", "bm_id", "businessId"]) {
      const value = url.searchParams.get(name);
      const digits = value?.replace(/[^0-9]/g, "");
      if (digits && digits.length >= 6) return digits;
    }
  } catch (_) {}

  for (const name of ["business_id", "biz_id", "bid", "bm_id", "businessId"]) {
    const match = text.match(new RegExp(`${name}[_=](\\d{6,})`, "i"));
    if (match) return match[1];
  }

  return text.match(/\d{8,}/)?.[0] || null;
}

function normBiz(value) {
  if (value == null || value === "") return "";
  return extractBusinessId(value) || String(value).trim();
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getSession(cookieHeader) {
  const urls = [
    "https://business.facebook.com/",
    "https://www.facebook.com/",
    "https://www.facebook.com/adsmanager/manage/campaigns",
    "https://adsmanager.facebook.com/adsmanager/",
  ];

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, {
        headers: {
          Cookie: cookieHeader,
          "User-Agent": FB_UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ar,en-US;q=0.7,en;q=0.3",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Site": "none",
          "Upgrade-Insecure-Requests": "1",
        },
        redirect: "follow",
      });

      if (/login|checkpoint/i.test(res.url || "")) continue;
      const html = await res.text();
      const fromHtml = extractFromHtml(html);
      const dtsg = fromHtml.fbDtsg;
      if (!dtsg) continue;

      const fromCookie = extractFromCookieStr(cookieHeader);
      return {
        dtsg,
        lsd: fromHtml.lsd || "",
        accessToken: fromHtml.accessToken || null,
        // c_user cookie first — same priority as the proven Node harvester
        // (IN_PAGE_HARVEST reads c_user before any HTML regex). Regex uid
        // patterns can match page/business ids instead of the logged-in user.
        userId: fromCookie.cUser || fromHtml.userId || fromCookie.igUserId,
        bizId: fromHtml.bizId || null,
        igUserId: fromHtml.igUserId || fromCookie.igUserId || null,
        spinR: fromHtml.spinR || "",
        spinB: fromHtml.spinB || "trunk",
        spinT: fromHtml.spinT || "",
        origin: new URL(res.url || url).origin,
      };
    } catch (_) {}
  }

  const fromCookie = extractFromCookieStr(cookieHeader);
  if (fromCookie.fbDtsgCookie && (fromCookie.cUser || fromCookie.igUserId)) {
    return {
      dtsg: fromCookie.fbDtsgCookie,
      lsd: "",
      accessToken: null,
      userId: fromCookie.cUser || fromCookie.igUserId,
      bizId: null,
      igUserId: fromCookie.igUserId,
      spinR: "",
      spinB: "trunk",
      spinT: "",
      origin: "https://business.facebook.com",
    };
  }

  return null;
}

// ── Session from BM Capture extension snapshot (Playwright-free) ──────────
// The extension reads fb_dtsg/lsd/user id + an access token out of an
// already logged-in business.facebook.com tab and bundles them with the
// session cookies into one JSON snapshot. This mirrors sessionFromSnapshot()
// in artifacts/api-server/src/utils/metaTokens.js and returns the same auth
// shape getSession() returns, so every handler below works unchanged.
export function sessionFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error("سنابشوت غير صالح — التقطه من الإضافة تاني");
  }
  const { token, dtsg, lsd, user, cookies, spin_r, spin_b, spin_t, tokenOwner } = snapshot;

  if (!dtsg || !user) {
    throw new Error("السنابشوت ناقص fb_dtsg أو user id — افتح Business Settings خلّيها تحمّل كامل والتقط تاني");
  }

  const cookieHeader = buildCookieHeader(cookies);
  const fromCookie = extractFromCookieStr(cookieHeader);
  if (!fromCookie.cUser || !fromCookie.xs) {
    throw new Error("السنابشوت من غير كوكيز تسجيل دخول صالحة (c_user/xs) — سجّل دخولك في فيسبوك والتقط تاني");
  }

  return {
    dtsg,
    lsd: lsd || "",
    accessToken: token || null,
    userId: String(user),
    bizId: null,
    igUserId: fromCookie.igUserId || null,
    cookieHeader,
    origin: "https://business.facebook.com",
    platform: "facebook",
    viaBrowser: false,
    strategy: "extension_snapshot",
    tokenOwnerName: tokenOwner?.name || tokenOwner?.id || null,
    spinR: spin_r ? String(spin_r) : "",
    spin_r: spin_r || undefined,
    spinB: spin_b || "trunk",
    spin_b: spin_b || undefined,
    spinT: spin_t ? String(spin_t) : "",
    spin_t: spin_t || undefined,
  };
}

// Businesses + ad accounts for the snapshot's access token (pure Graph API).
export async function listBusinessesAndAccounts(accessToken) {
  if (!accessToken) throw new Error("لا يوجد access token في السنابشوت");
  const GRAPH = "https://graph.facebook.com/v21.0";
  const qs = (extra) => `access_token=${encodeURIComponent(accessToken)}${extra || ""}`;

  const [bizRes, accRes] = await Promise.all([
    fetch(`${GRAPH}/me/businesses?fields=id,name,verification_status&limit=100&${qs()}`)
      .then((r) => r.json()).catch(() => null),
    fetch(`${GRAPH}/me/adaccounts?fields=id,name,account_status,currency,business&limit=200&${qs()}`)
      .then((r) => r.json()).catch(() => null),
  ]);

  if (bizRes?.error && accRes?.error) {
    throw new Error(bizRes.error.message || accRes.error.message || "توكن غير صالح أو منتهي");
  }

  const businesses = Array.isArray(bizRes?.data) ? bizRes.data : [];
  const adAccounts = Array.isArray(accRes?.data)
    ? accRes.data.map((a) => ({
        id: String(a.id || "").replace("act_", ""),
        name: a.name || "",
        account_status: a.account_status,
        currency: a.currency,
        business_id: a.business?.id || null,
      }))
    : [];

  return { businesses, adAccounts };
}

// Resolve auth from a snapshot (preferred, no network/Playwright) or, for
// back-compat, from raw cookies via the HTTP-regex getSession().
export async function resolveAuth(body) {
  if (body?.snapshot) {
    try {
      const auth = sessionFromSnapshot(body.snapshot);
      return { cookieStr: auth.cookieHeader, auth };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  }
  const cookieStr = buildCookieHeader(body?.cookies);
  if (!cookieStr) return { error: "No cookies/snapshot provided" };
  const auth = await getSession(cookieStr);
  if (!auth?.dtsg) return { error: "No valid Facebook session found" };
  return { cookieStr, auth };
}

async function requireAuth(body) {
  const checked = await resolveAuth(body);
  if (checked.error === "No cookies/snapshot provided") {
    return { error: "No valid cookies found in the provided input" };
  }
  return checked;
}

export async function fbJson(fbRes) {
  const text = await fbRes.text().catch(() => "");
  if (!text) return { json: null, text };
  const cleaned = text
    .replace(/^\s*for\s*\(;;\);\s*/, "")
    .replace(/^\s*\)\]\}'?,?\s*/, "");
  try {
    return { json: JSON.parse(cleaned), text };
  } catch (_) {
    return { json: null, text };
  }
}

export function jazoestFor(dtsg) {
  let sum = 0;
  for (const ch of String(dtsg || "")) sum += ch.charCodeAt(0);
  return "2" + sum;
}

// Finds a GraphQL/Meta error message anywhere in a response object —
// top-level `errors`, nested field errors, or errorSummary payloads.
export function findDeepError(node, depth = 0) {
  if (!node || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findDeepError(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node !== "object") return null;
  if (Array.isArray(node.errors) && node.errors.length) {
    const first = node.errors[0];
    return first?.message || "Facebook returned an error";
  }
  if (typeof node.errorSummary === "string" && node.errorSummary) return node.errorSummary;
  if (node.error && typeof node.error === "object" && typeof node.error.message === "string") {
    return node.error.message;
  }
  if (typeof node.error === "string" && node.error) return node.error;
  for (const value of Object.values(node)) {
    const found = findDeepError(value, depth + 1);
    if (found) return found;
  }
  return null;
}

function pickName() {
  const base = BM_NAMES[Math.floor(Math.random() * BM_NAMES.length)];
  return `${base} ${Math.floor(Math.random() * 900) + 100}`;
}

function findAccountId(node, depth = 0) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findAccountId(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node !== "object") return null;

  for (const key of ["account_id", "accountID", "adAccountID", "ad_account_id"]) {
    const value = node[key];
    if (typeof value === "string" || typeof value === "number") {
      const digits = String(value).replace(/^act_/, "");
      if (/^\d{6,}$/.test(digits)) return digits;
    }
  }
  if (typeof node.id === "string" && /^act_\d{6,}$/.test(node.id)) {
    return node.id.replace("act_", "");
  }
  for (const value of Object.values(node)) {
    const found = findAccountId(value, depth + 1);
    if (found) return found;
  }
  return null;
}

async function listBusinessAdAccounts(auth, cookieStr, bmId) {
  if (!auth.accessToken) return null;
  try {
    const url =
      `https://graph.facebook.com/v19.0/${encodeURIComponent(bmId)}/owned_ad_accounts` +
      `?fields=account_id,name&limit=200&access_token=${encodeURIComponent(auth.accessToken)}`;
    const res = await fetch(url, {
      headers: { Cookie: cookieStr, "User-Agent": FB_UA },
    });
    const { json } = await fbJson(res);
    if (!Array.isArray(json?.data)) return null;
    return json.data.map((account) => ({
      id: String(account.account_id || "").replace("act_", ""),
      name: account.name || "",
    }));
  } catch (_) {
    return null;
  }
}

function facebookFormHeaders(cookieStr) {
  return {
    Cookie: cookieStr,
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": FB_UA,
  };
}

// Re-reads the Business settings page and checks whether the target
// business profile is actually visible there after an update.
async function businessProfileVisible(auth, cookieStr, bmId) {
  try {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const res = await fetchWithTimeout(
      `${auth.origin}/settings/info?business_id=${encodeURIComponent(bmId)}`,
      {
        headers: {
          Cookie: cookieStr,
          "User-Agent": FB_UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        redirect: "follow",
      },
      15000,
    );
    const html = await res.text();
    return html.includes("CONSELHO ESCOLAR VICE") || html.includes("00658805000127");
  } catch (_) {
    return false;
  }
}

// Non-secret summary of the extracted session, attached to failure
// responses so request rejections can be diagnosed from the tool log.
function sessionSummary(auth) {
  if (!auth) return null;
  return {
    origin: auth.origin || null,
    userId: auth.userId || null,
    dtsgLen: auth.dtsg ? String(auth.dtsg).length : 0,
    lsdLen: auth.lsd ? String(auth.lsd).length : 0,
    spinRFound: !!auth.spinR,
    spinTFound: !!auth.spinT,
  };
}

// POST /api/meta-session/resolve — turns a pasted BM Capture snapshot into
// the user's businesses + ad accounts so the UI can offer dropdowns.
export async function handleMetaSessionResolve(request) {
  try {
    const body = await readJsonBody(request);
    const snapshot = body?.snapshot;
    if (!snapshot) {
      return fail("لا توجد بيانات من الإضافة — التقط البيانات من BM Capture أولاً");
    }

    let auth;
    try {
      auth = sessionFromSnapshot(snapshot);
    } catch (error) {
      return fail(errorMessage(error));
    }

    if (!auth?.accessToken) {
      return fail("السنابشوت بدون توكن صالح — افتح Business Settings وسيبها تحمّل، وجرّب تاني");
    }

    try {
      const { businesses, adAccounts } = await listBusinessesAndAccounts(auth.accessToken);
      return jsonResponse({
        ok: true,
        userId: auth.userId,
        userName: auth.tokenOwnerName || null,
        businesses,
        adAccounts,
      });
    } catch (error) {
      return fail(errorMessage(error) || "تعذر جلب الحافظات والحسابات");
    }
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

export async function handleCreateBm(request) {
  try {
    const body = await readJsonBody(request);
    const checked = await requireAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const bmName = body.name || pickName();
    const email = `${Math.random().toString(36).substring(2, 10)}@mailto.plus`;
    const formBody = new URLSearchParams({
      brand_name: bmName,
      first_name: "Carlos",
      last_name: "Silva",
      email,
      timezone_id: String(body.timezone_id ?? "1"),
      business_category: "ADVERTISING",
      is_b2b: "false",
      __a: "1",
      fb_dtsg: auth.dtsg,
    }).toString();

    const fbRes = await fetch(`${auth.origin}/business/create_account`, {
      method: "POST",
      headers: facebookFormHeaders(cookieStr),
      body: formBody,
    });
    const { json } = await fbJson(fbRes);
    const payload = json?.payload;
    let bmId = null;

    if (payload && typeof payload === "string" && payload.includes("business.facebook.com")) {
      bmId = payload.match(/[?&](?:bid|business_id|id)=(\d+)/)?.[1] || null;
    } else if (payload?.id) {
      bmId = payload.id;
    } else if (payload?.business_id) {
      bmId = payload.business_id;
    } else if (payload?.business?.id) {
      bmId = payload.business.id;
    } else if (json?.business_id) {
      bmId = json.business_id;
    }

    if (bmId) return jsonResponse({ ok: true, bm_id: bmId, name: bmName });
    const reason =
      json?.errorSummary ||
      json?.error?.message ||
      (fbRes.ok ? "Unknown error" : `Facebook rejected the request (HTTP ${fbRes.status})`);
    return fail(reason);
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

export async function handleCreateAdAcc(request) {
  try {
    const body = await readJsonBody(request);
    const checked = await requireAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const bmId = normBiz(body.bm_id) || auth.bizId;
    if (!bmId) return fail("Business ID not found — enter manually");
    if (!auth.userId) return fail("Facebook user ID not found in session");

    const accName =
      body.name || `BM AD ACC ${Math.floor(Math.random() * 9000) + 1000}`;
    const variables = {
      businessID: bmId,
      adAccountName: accName,
      timezoneID: "1",
      currency: body.currency || "USD",
      endAdvertiserID: bmId,
    };
    const formBody = new URLSearchParams({
      av: String(auth.userId),
      __user: String(auth.userId),
      __a: "1",
      fb_dtsg: auth.dtsg,
      fb_api_caller_class: "RelayModern",
      fb_api_req_friendly_name: "BizKitSettingsCreateAdAccountMutation",
      server_timestamps: "true",
      variables: JSON.stringify(variables),
      doc_id: "9236789956426634",
    }).toString();

    const fbRes = await fetch(`${auth.origin}/api/graphql/`, {
      method: "POST",
      headers: facebookFormHeaders(cookieStr),
      body: formBody,
    });
    const { json } = await fbJson(fbRes);
    const accId = findAccountId(json?.data);
    if (accId) return jsonResponse({ ok: true, acc_id: accId, name: accName });

    const errMsg = json?.errors?.[0]?.message || json?.errorSummary || "";
    if (/limit|permission|not allowed|disabled|restricted|denied|verify/i.test(errMsg)) {
      return fail(errMsg);
    }

    await new Promise((resolve) => setTimeout(resolve, 2500));
    const accounts = await listBusinessAdAccounts(auth, cookieStr, bmId);
    const match = accounts?.find((account) => account.name === accName);
    if (match) {
      return jsonResponse({ ok: true, acc_id: match.id, name: accName, verified: true });
    }

    return fail(errMsg || "Unknown response — check Ad Accounts");
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

export async function handleUploadPicture(request) {
  try {
    const body = await readJsonBody(request);
    const bmId = normBiz(body.bm_id);
    if (!bmId) return fail("Business ID required");

    const checked = await requireAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;
    if (!auth.userId) return fail("Facebook user ID not found in session");

    const order = PROFILE_IMAGES
      .map((url) => ({ url, key: Math.random() }))
      .sort((a, b) => a.key - b.key)
      .map((item) => item.url);

    let imageBuffer = null;
    let usedUrl = null;
    let contentType = "image/png";
    for (const url of order) {
      try {
        const imageRes = await fetch(url, { headers: { "User-Agent": FB_UA } });
        if (!imageRes.ok) continue;
        const buffer = await imageRes.arrayBuffer();
        if (buffer.byteLength < 1024) continue;
        imageBuffer = buffer;
        usedUrl = url;
        contentType =
          imageRes.headers.get("content-type") ||
          (url.endsWith(".jpg") ? "image/jpeg" : "image/png");
        break;
      } catch (_) {}
    }
    if (!imageBuffer) return fail("Could not fetch any profile image");

    const extension = contentType.includes("jpeg") ? "jpg" : "png";
    // Node-proven shape (legacy bmCreator.js upload-picture): multipart POST
    // to the profile-picture upload endpoint with only fb_dtsg/av/__user/__a.
    // This exact request worked with the Playwright-harvested session; the
    // GraphQL-mutation variant is proven only in-page, not from Workers.
    const form = new FormData();
    form.append("fb_dtsg", auth.dtsg);
    form.append("av", String(auth.userId));
    form.append("__user", String(auth.userId));
    form.append("__a", "1");
    form.append("business_id", String(bmId));
    form.append(
      "profile_picture",
      new Blob([imageBuffer], { type: contentType }),
      `photo.${extension}`,
    );

    const fbRes = await fetch(
      `${auth.origin}/business/profile_picture/upload/?business_id=${encodeURIComponent(bmId)}`,
      {
        method: "POST",
        headers: {
          Cookie: cookieStr,
          "User-Agent": FB_UA,
          "x-requested-with": "XMLHttpRequest",
          referer: `${auth.origin}/settings/info?business_id=${encodeURIComponent(bmId)}`,
        },
        body: form,
      },
    );
    const { json, text } = await fbJson(fbRes);
    const errMsg = findDeepError(json);
    if (fbRes.ok && json && !errMsg) {
      return jsonResponse({ ok: true, image: usedUrl });
    }
    return fail(errMsg || `Upload rejected (HTTP ${fbRes.status})`, 200, {
      detail: text.slice(0, 200),
      session: sessionSummary(auth),
    });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

export async function handleUpdateInfo(request) {
  try {
    const body = await readJsonBody(request);
    const bmId = normBiz(body.bm_id);
    if (!bmId) return fail("Business ID required");

    const checked = await requireAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;
    if (!auth.userId) return fail("Facebook user ID not found in session");

    const variables = {
      input: {
        actor_id: auth.userId,
        client_mutation_id: "8",
        business_id: bmId,
        business_profile: {
          legal_name: "CONSELHO ESCOLAR VICE",
          address: {
            street1: "S/N CENTRO",
            street2: "RUA AQUILINO CORREA E SILVA",
            city: "Guarani",
            state: "Goiás",
            postal_code: "73910000",
            country: "BR",
          },
          phone_number: "(62) 98765-4321",
          website_url: `https://www.facebook.com/profile.php?id=${auth.userId}`,
          tax_id_number: "00658805000127",
        },
      },
    };
    // Node-proven minimal body (legacy bmCreator.js sent exactly this and it
    // worked with the Playwright-harvested session). Extra integrity params
    // (av/spin/jazoest/lsd) with regex-extracted values risk Meta's generic
    // rejection and are intentionally not sent.
    const formBody = new URLSearchParams({
      variables: JSON.stringify(variables),
      doc_id: "10022067921177501",
      fb_dtsg: auth.dtsg,
      fb_api_caller_class: "RelayModern",
      fb_api_req_friendly_name: "BizKitSettingsUpdateBusinessDetailsMutation",
      server_timestamps: "true",
    }).toString();

    const fbRes = await fetch(`${auth.origin}/api/graphql/`, {
      method: "POST",
      headers: facebookFormHeaders(cookieStr),
      body: formBody,
    });
    const { json, text } = await fbJson(fbRes);
    if (!json || typeof json !== "object") {
      return fail(`Unexpected response from Facebook (HTTP ${fbRes.status}) — not JSON`, 200, {
        detail: text.slice(0, 200),
        session: sessionSummary(auth),
      });
    }
    const errMsg = findDeepError(json);
    if (errMsg) return fail(errMsg, 200, { session: sessionSummary(auth) });
    if (!fbRes.ok) {
      return fail(`Facebook rejected the request (HTTP ${fbRes.status})`, 200, {
        detail: text.slice(0, 200),
        session: sessionSummary(auth),
      });
    }
    const hasData =
      json.data && typeof json.data === "object" && Object.keys(json.data).length > 0;
    if (!hasData) {
      return fail("Facebook returned no data — nothing was updated", 200, {
        detail: text.slice(0, 200),
        session: sessionSummary(auth),
      });
    }

    // Only claim verified success when the change is actually observable:
    // either the mutation response echoes the new profile, or the Business
    // settings page shows it afterwards.
    const echoed =
      text.includes("CONSELHO ESCOLAR VICE") || text.includes("00658805000127");
    const verified = echoed || (await businessProfileVisible(auth, cookieStr, bmId));
    if (verified) return jsonResponse({ ok: true, verified: true });
    return jsonResponse({
      ok: true,
      verified: false,
      detail: text.slice(0, 200),
    });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}
