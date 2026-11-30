const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const ALLOWED_HOSTNAMES = new Set(["beshoy.pntr.dev", "bmvortex.pages.dev"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const { action, email, password, turnstileToken } = body || {};
    if (!["login", "signup"].includes(action) || typeof email !== "string" || typeof password !== "string" || typeof turnstileToken !== "string") {
      return json({ error: "Invalid authentication request." }, 400);
    }
    if (!env.TURNSTILE_SECRET_KEY || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      console.error("auth-gate is missing required environment variables");
      return json({ error: "Authentication is temporarily unavailable." }, 503);
    }

    const verifyBody = new FormData();
    verifyBody.append("secret", env.TURNSTILE_SECRET_KEY);
    verifyBody.append("response", turnstileToken);
    verifyBody.append("remoteip", request.headers.get("CF-Connecting-IP") || "");
    const verifyResponse = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body: verifyBody });
    const verification = await verifyResponse.json();
    if (!verification.success || (verification.hostname && !ALLOWED_HOSTNAMES.has(verification.hostname))) {
      return json({ error: "Security verification failed. Please try again." }, 403);
    }

    const authPath = action === "login" ? "/auth/v1/token?grant_type=password" : "/auth/v1/signup";
    const authResponse = await fetch(`${env.VITE_SUPABASE_URL}${authPath}`, {
      method: "POST",
      headers: { apikey: env.VITE_SUPABASE_ANON_KEY, "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const authBody = await authResponse.json();
    return json(authBody, authResponse.status);
  } catch (error) {
    console.error("auth-gate error", error);
    return json({ error: "Authentication is temporarily unavailable." }, 500);
  }
}
