-- ============================================================
--  SMART BROWSER — session engine schema
--  Date    : 2026-12-19
--  Safe to run multiple times (fully idempotent).
--
--  HOW TO APPLY:
--    1. Open your Supabase project → SQL Editor
--    2. Paste this entire file and click "Run".
--
--  Everything here is service-role only (RLS enabled with no
--  public policies). All reads/writes go through the
--  `smart-browser` Edge Function, which holds the provider
--  API keys server-side. The frontend never sees a key.
-- ============================================================


-- ══════════════════════════════════════════════════════════════
--  1. API KEYS — encrypted at rest, admin-managed, load-balanced
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.browser_api_keys (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  label         text        NOT NULL DEFAULT '',
  key_encrypted text        NOT NULL,              -- base64(iv).base64(ciphertext), AES-256-GCM
  key_hint      text        NOT NULL DEFAULT '',   -- last 4 chars, for admin display only
  is_active     boolean     NOT NULL DEFAULT true,
  last_error    text,
  last_used_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.browser_api_keys ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  2. GLOBAL SETTINGS — singleton row (id = 1)
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.browser_settings (
  id                 int  PRIMARY KEY DEFAULT 1
    CONSTRAINT browser_settings_singleton CHECK (id = 1),
  enabled            boolean NOT NULL DEFAULT true,   -- master switch for the tool
  max_session_min    int     NOT NULL DEFAULT 120,    -- global cap per session (minutes)
  max_total_sessions int     NOT NULL DEFAULT 0,      -- 0 = unlimited; site-wide concurrent cap
  watchdog_url       text,                            -- edge function URL for the pg_net watchdog job
  updated_at         timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.browser_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.browser_settings ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  3. PLANS — ready-made limit presets (Basic / Pro / …)
--     NULL field = "not set at this level".
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.browser_plans (
  name                text  PRIMARY KEY,
  max_concurrent      int,                            -- concurrent sessions allowed
  max_session_min     int,                            -- per-session duration cap (minutes)
  quota_minutes       int,                            -- total minutes allowed in the period
  quota_period        text  CHECK (quota_period IN ('daily','monthly','once')),
  max_sessions_period int,                            -- sessions started within the period
  allowed_countries   text[],                         -- NULL = all countries; else ISO-3166-1 alpha-2 list
  created_at          timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.browser_plans (name, max_concurrent, max_session_min, quota_minutes, quota_period, max_sessions_period)
VALUES
  ('basic', 1, 60, 600, 'monthly', 100),
  ('pro',   3, 120, 3000, 'monthly', 500)
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.browser_plans ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  4. PER-USER LIMITS — plan link + manual overrides
--     Resolution rule (server-side):
--       override field → plan field → global setting
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.user_browser_limits (
  user_id              uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_name            text REFERENCES public.browser_plans(name) ON DELETE SET NULL,
  o_max_concurrent     int,
  o_max_session_min    int,
  o_quota_minutes      int,
  o_quota_period       text CHECK (o_quota_period IN ('daily','monthly','once')),
  o_max_sessions_period int,
  o_allowed_countries  text[],
  expires_at           timestamptz,                   -- subscription end; NULL = no end
  updated_at           timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_browser_limits ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  5. SESSIONS — every started session, active or finished
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.browser_sessions (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid        REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id      text,                              -- id on the remote browser platform
  api_key_id       uuid        REFERENCES public.browser_api_keys(id) ON DELETE SET NULL,
  live_url         text,                              -- view link handed to the user at start
  country          text,
  status           text        NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','stopped','expired','error')),
  duration_min     int         NOT NULL,              -- minutes granted at start
  started_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  stopped_at       timestamptz,
  stop_reason      text,
  provider_stopped boolean     NOT NULL DEFAULT false, -- watchdog: platform stop confirmed
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS browser_sessions_user_idx   ON public.browser_sessions (user_id, status);
CREATE INDEX IF NOT EXISTS browser_sessions_active_idx ON public.browser_sessions (status) WHERE status = 'active';

ALTER TABLE public.browser_sessions ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  6. USAGE — actual minutes consumed, recorded on stop/expire
-- ══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.browser_session_usage (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id   uuid        REFERENCES public.browser_sessions(id) ON DELETE CASCADE,
  minutes      numeric(8,2) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS browser_session_usage_user_idx ON public.browser_session_usage (user_id, created_at);

ALTER TABLE public.browser_session_usage ENABLE ROW LEVEL SECURITY;


-- ══════════════════════════════════════════════════════════════
--  7. SWEEP FUNCTION — marks expired sessions, records usage.
--     Called every minute by pg_cron (if available) and
--     opportunistically by the edge function on every request.
--     The platform-side hard stop happens in the edge function
--     (watchdog), using the timeout we pass at creation time.
-- ══════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.sweep_expired_browser_sessions()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 1) Record usage + mark expired for sessions past their deadline.
  WITH due AS (
    SELECT id, user_id, duration_min, started_at
    FROM public.browser_sessions
    WHERE status = 'active' AND expires_at <= now()
  ),
  ins AS (
    INSERT INTO public.browser_session_usage (user_id, session_id, minutes)
    SELECT d.user_id, d.id,
           LEAST(d.duration_min,
                 GREATEST(0, EXTRACT(EPOCH FROM (now() - d.started_at)) / 60.0))
    FROM due d
    RETURNING session_id
  )
  UPDATE public.browser_sessions s
  SET status      = 'expired',
      stopped_at  = now(),
      stop_reason = 'timeout'
  FROM ins
  WHERE s.id = ins.session_id;

  -- 2) Safety net: active sessions with no deadline sanity (should not happen).
  UPDATE public.browser_sessions
  SET status = 'error', stopped_at = now(), stop_reason = 'missing deadline'
  WHERE status = 'active' AND expires_at IS NULL;
END;
$$;

-- Only the server (service_role via the Edge Function) and the cron job
-- (postgres) may trigger the sweep — not browser clients.
REVOKE ALL ON FUNCTION public.sweep_expired_browser_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sweep_expired_browser_sessions() TO service_role;


-- ══════════════════════════════════════════════════════════════
--  8. OPTIONAL AUTOMATIC SCHEDULING (pg_cron + pg_net)
--     If both extensions are available, schedule:
--       a) a DB sweep every minute,
--       b) an HTTP call to the edge function watchdog every
--          minute — but only once browser_settings.watchdog_url
--          is filled in by the admin. Until then, platform-side
--          stops happen on the next user/admin request.
-- ══════════════════════════════════════════════════════════════
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron not available: %', SQLERRM;
  END;
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_net;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_net not available: %', SQLERRM;
  END;
END;
$$;

-- DB-side sweep every minute (marks expired, records usage).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('browser-session-sweep');
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- job does not exist yet
    END;
    PERFORM cron.schedule(
      'browser-session-sweep',
      '* * * * *',
      $job$SELECT public.sweep_expired_browser_sessions();$job$
    );
  END IF;
END;
$$;

-- NOTE on the platform-side watchdog (hard stop when the user
-- closed the page): after deploying the `smart-browser` edge
-- function and setting `browser_settings.watchdog_url` +
-- `watchdog_secret`, run:
--
--   select cron.schedule(
--     'browser-session-watchdog',
--     '* * * * *',
--     $$select net.http_post(
--          url      := (select watchdog_url from public.browser_settings where id = 1),
--          headers  := jsonb_build_object('content-type','application/json',
--                                         'x-watchdog-secret', '<watchdog_secret>'),
--          body     := '{}'::jsonb
--        )$$
--   );
--
-- See docs/smart-browser-setup.md for the full checklist.


-- ══════════════════════════════════════════════════════════════
--  9. SESSION SETUP — applied automatically to every session
--     (admin-managed; the user never types a URL, cookies or code)
-- ══════════════════════════════════════════════════════════════
ALTER TABLE public.browser_settings
  ADD COLUMN IF NOT EXISTS start_url         text,   -- page opened automatically in every session
  ADD COLUMN IF NOT EXISTS cookies_encrypted text,   -- AES-256-GCM encrypted cookie payload
  ADD COLUMN IF NOT EXISTS cookies_hint      text;   -- small summary for the admin panel only

CREATE TABLE IF NOT EXISTS public.browser_auto_scripts (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text        NOT NULL DEFAULT '',
  code       text        NOT NULL,                   -- JS injected on every new document
  is_enabled boolean     NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.browser_auto_scripts ENABLE ROW LEVEL SECURITY;