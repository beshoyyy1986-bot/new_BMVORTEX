import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const OWNER_EMAIL = "beshoyyy1986@gmail.com";
const ALL_TOOL_TYPES = [
  "bm_meta_tool", "meta_ads_one_way", "mini_meta_2", "cc_from_bm", "bm_creator",
  "inviter_user_bm", "cc_tools", "vortex_meta_tools", "remove_payment", "add_funds_meta",
  "add_primary_cc", "switch_bm_old", "funds", "ads", "cards", "paypal", "gateway",
  "iban", "methods", "debug", "generator", "checker", "email", "social", "proxy", "smart_browser", "support",
];
const PLAN_DEFAULTS: Record<string, string[]> = {
  none: [],
  basic: ["funds"],
  pro: ["funds", "ads", "support"],
  enterprise: ALL_TOOL_TYPES,
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const adminClient = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function corsHeaders(origin: string | null) {
  const allowed = origin === "https://beshoy.pntr.dev" || origin === "http://localhost:5173";
  return {
    "Access-Control-Allow-Origin": allowed ? origin! : "https://beshoy.pntr.dev",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

async function requireAdmin(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Authorization header required");
  const { data: { user }, error } = await adminClient.auth.getUser(token);
  if (error || !user) throw new Error("Invalid or expired token");
  const { data: profile, error: profileError } = await adminClient
    .from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError) throw profileError;
  if (!profile || !["admin", "owner"].includes(profile.role)) throw new Error("Admin access required");
  return { user, role: profile.role };
}

function routePath(req: Request) {
  const pathname = new URL(req.url).pathname;
  const marker = pathname.indexOf("/admin-api");
  if (marker >= 0) return pathname.slice(marker + "/admin-api".length) || "/";
  return pathname.replace(/^\/(?:api\/admin|admin-api)/, "") || "/";
}

async function bodyJson(req: Request) {
  try { return await req.json(); } catch { return {}; }
}

async function handle(req: Request) {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  const { role } = await requireAdmin(req);
  const path = routePath(req);
  const method = req.method;

  if (method === "GET" && path === "/users") {
    const { data, error } = await adminClient.from("profiles").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return json({ ok: true, users: data || [] }, 200, origin);
  }
  if (method === "GET" && path === "/tickets") {
    const { data, error } = await adminClient.from("support_tickets").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return json({ ok: true, tickets: data || [] }, 200, origin);
  }

  const userMatch = path.match(/^\/user\/([^/]+)$/);
  if (userMatch && (method === "PATCH" || method === "DELETE")) {
    const id = userMatch[1];
    const { data: target, error: targetError } = await adminClient.from("profiles")
      .select("id,email,role").eq("id", id).maybeSingle();
    if (targetError) throw targetError;
    if (target?.email?.toLowerCase() === OWNER_EMAIL || target?.role === "owner")
      return json({ ok: false, error: "Owner account is protected and cannot be changed from the admin panel" }, 403, origin);
    if (method === "DELETE") {
      const { error } = await adminClient.from("profiles").delete().eq("id", id);
      if (error) throw error;
      await adminClient.auth.admin.deleteUser(id);
      return json({ ok: true }, 200, origin);
    }
    const input = await bodyJson(req);
    const patch: Record<string, unknown> = {};
    for (const key of ["plan", "allowed_types", "subscription_expires_at", "is_frozen", "current_session_id"]) {
      if (Object.prototype.hasOwnProperty.call(input, key)) patch[key] = input[key];
    }
    const rejected = Object.keys(input).filter((key) => !Object.keys(patch).includes(key));
    if (rejected.length) return json({ ok: false, error: `Field(s) not editable: ${rejected.join(", ")}` }, 400, origin);
    if (!Object.keys(patch).length) return json({ ok: false, error: "No editable fields supplied" }, 400, origin);
    // Never store an unparseable expiry: invalid dates crashed the admin UI
    // with "Invalid time value" whenever the user record was rendered/extended.
    if (Object.prototype.hasOwnProperty.call(patch, "subscription_expires_at")) {
      const raw = patch.subscription_expires_at;
      if (raw === null || raw === "") {
        patch.subscription_expires_at = null;
      } else {
        const d = new Date(String(raw));
        if (Number.isNaN(d.getTime()))
          return json({ ok: false, error: "subscription_expires_at is not a valid date" }, 400, origin);
        patch.subscription_expires_at = d.toISOString();
      }
    }
    const { error } = await adminClient.from("profiles").update(patch).eq("id", id);
    if (error) throw error;
    return json({ ok: true }, 200, origin);
  }

  const ticketMatch = path.match(/^\/ticket\/([^/]+)$/);
  if (ticketMatch && method === "PATCH") {
    const input = await bodyJson(req);
    const { error } = await adminClient.from("support_tickets").update(input).eq("id", ticketMatch[1]);
    if (error) throw error;
    return json({ ok: true }, 200, origin);
  }
  if (ticketMatch && method === "DELETE") {
    const { error } = await adminClient.from("support_tickets").delete().eq("id", ticketMatch[1]);
    if (error) throw error;
    return json({ ok: true }, 200, origin);
  }

  if (path === "/settings" && method === "GET") {
    let { data, error } = await adminClient.from("site_settings").select("*").eq("id", 1).maybeSingle();
    if (error) throw error;
    if (!data) {
      const seeded = { id: 1, mascot_enabled: true, mascot_size: 120, mascot_bottom: 50, mascot_right: 12 };
      const result = await adminClient.from("site_settings").upsert(seeded, { onConflict: "id" }).select("*").single();
      if (result.error) throw result.error;
      data = result.data;
    }
    return json({ ok: true, settings: data }, 200, origin);
  }
  if (path === "/settings" && method === "PATCH") {
    const input = await bodyJson(req);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof input.mascot_enabled === "boolean") patch.mascot_enabled = input.mascot_enabled;
    for (const key of ["mascot_size", "mascot_bottom", "mascot_right"]) {
      if (input[key] !== undefined) {
        const value = Math.round(Number(input[key]));
        if (!Number.isFinite(value) || value < 0 || value > 500) return json({ ok: false, error: `Invalid ${key}` }, 400, origin);
        if (key === "mascot_size" && value < 48) return json({ ok: false, error: "mascot_size must be 48–320" }, 400, origin);
        if (key === "mascot_size" && value > 320) return json({ ok: false, error: "mascot_size must be 48–320" }, 400, origin);
        patch[key] = value;
      }
    }
    if (Object.keys(patch).length === 1) return json({ ok: false, error: "No valid fields to update" }, 400, origin);
    const { data, error } = await adminClient.from("site_settings").upsert({ id: 1, ...patch }, { onConflict: "id" }).select("*").single();
    if (error) throw error;
    return json({ ok: true, settings: data }, 200, origin);
  }

  if (path === "/create-user" && method === "POST") {
    const input = await bodyJson(req);
    const email = String(input.email || "").trim();
    const password = String(input.password || "");
    const newRole = input.role || "user";
    const plan = input.plan || "basic";
    if (!email || !password) return json({ ok: false, error: "email and password are required" }, 400, origin);
    if (!["user", "admin"].includes(newRole)) return json({ ok: false, error: "role must be user or admin" }, 400, origin);
    if (newRole === "admin" && role !== "owner") return json({ ok: false, error: "Only the owner can create admins" }, 403, origin);
    const username = email.split("@")[0].toLowerCase();
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({ email, password, user_metadata: { username }, email_confirm: true });
    if (authError) throw authError;
    const allowed = newRole === "admin" ? ALL_TOOL_TYPES : (PLAN_DEFAULTS[plan] || []);
    const { error: profileError } = await adminClient.from("profiles").upsert({ id: authData.user.id, email: authData.user.email, username, role: newRole, plan, allowed_types: allowed }, { onConflict: "id" });
    if (profileError) throw profileError;
    return json({ ok: true, user: { id: authData.user.id, email: authData.user.email } }, 200, origin);
  }
  return json({ ok: false, error: "Not found" }, 404, origin);
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (error) {
    const origin = req.headers.get("Origin");
    const message = error instanceof Error ? error.message : "Unexpected server error";
    const status = /Authorization|token|access required/i.test(message) ? 401 : 500;
    return json({ ok: false, error: message }, status, origin);
  }
});
