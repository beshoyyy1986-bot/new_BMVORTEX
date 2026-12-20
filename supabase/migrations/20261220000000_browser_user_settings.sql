-- ============================================================
--  SMART BROWSER - per-user session setup
--  Date    : 2026-12-20
--  Safe to run multiple times (fully idempotent).
--
--  Lets each user save their own start page + cookies (like the
--  original desktop tool). When present, these take priority over
--  the admin-managed global defaults for that user's sessions.
--
--  Cookies are stored AES-256-GCM encrypted (same envelope as the
--  provider API keys: base64(iv).base64(ct||tag), key derived from
--  SB_KEYS_SECRET). Service-role only — RLS enabled, no policies.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.browser_user_settings (
  user_id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  start_url        text,
  cookies_encrypted text,
  cookies_hint     text,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.browser_user_settings ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.browser_user_settings IS
  'Per-user Smart Browser start page + encrypted cookies. Only the smart-browser Edge Function (service role) reads/writes this table.';
