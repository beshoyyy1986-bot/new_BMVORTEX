# Smart Browser — deployment checklist

The desktop tool (`BM CLOUD.py`) was converted into an in-site tool called
**Smart Browser**. Users never see the provider name, any API key, or any
"cloud browser" wording — the whole engine runs server-side.

## What was added

| Piece | Location |
|---|---|
| DB schema (keys, settings, plans, limits, sessions, usage, sweep fn) | `supabase/migrations/20261219000000_smart_browser.sql` |
| Session engine Edge Function | `supabase/functions/smart-browser/index.ts` |
| User-facing tool | `artifacts/vortex/src/components/SmartBrowserModal.jsx` |
| Admin control tab | `artifacts/vortex/src/components/BrowserAdminTab.jsx` (+ tab in `AdminPanel.jsx`) |
| Tool registration | `artifacts/vortex/src/lib/tools.js`, `i18n.jsx`, `SecureDashboardApp.jsx`, `admin-api` |

## 1. Apply the migration

Run `supabase/migrations/20261219000000_smart_browser.sql` in the Supabase
SQL Editor of the project that serves the site (the same one hosting
`admin-api`). It is idempotent.

> **Symptom if this step (or step 2) is skipped:** every section of
> Admin → 🌐 Browser shows `Failed to fetch`. That is because the
> `smart-browser` Edge Function does not exist on the project yet (the CORS
> preflight gets a 404, which the browser reports as a network error).
> You can confirm with:
> `https://kzxsszdvhwoaasetauhj.supabase.co/functions/v1/smart-browser/health`
> → must return `{"ok":true,"service":"smart-browser"}`.

## 2. Deploy the Edge Function

```bash
supabase functions deploy smart-browser
```

`supabase/config.toml` sets `verify_jwt = false` for this function because it
does its own auth: user/admin routes verify the Supabase JWT inside the
function, and `/sweep` uses the `x-watchdog-secret` header. If deploying from
the CLI without `config.toml`, pass `--no-verify-jwt`.

Then set its secrets:

```bash
supabase secrets set SB_KEYS_SECRET="<long-random-passphrase>" SB_WATCHDOG_SECRET="<another-random-string>"
```

- `SB_KEYS_SECRET` encrypts every API key at rest (AES-256-GCM). **Losing it
  means re-adding all keys** — back it up somewhere safe.
- `SB_WATCHDOG_SECRET` authorizes the scheduled watchdog call only.

Optionally set `BROWSER_USE_API_BASE` if the provider endpoint differs.

## 3. Add provider API keys (admin panel)

Admin Console → **🌐 Browser** tab → *API Keys*: add one or more keys with a
label. They are stored encrypted; only the last 4 chars are shown. Toggle any
key on/off without deleting it. The server always picks the **least-loaded
active key**, and if a key fails (quota/blocked) it marks the error and falls
through to the next key — sessions keep working.

## 4. Configure limits

Same **🌐 Browser** tab:

- **Session Setup (Auto)** — everything applied automatically to every
  session, server-side. Users never type a link, cookies or code:
  - **Start URL** — the page each new session opens on directly.
  - **Cookies** — pasted once (Cookie-Editor JSON or `a=1; b=2`), stored
    AES-256-GCM encrypted with `SB_KEYS_SECRET`, injected before the page
    loads. Leave blank to keep the stored set; "مسح الكوكيز" removes it.
  - **Auto Scripts** — JS snippets injected into every new page of every
    session (`Page.addScriptToEvaluateOnNewDocument`), with enable/disable
    per script. Same idea as the desktop tool's auto-run tools.
- **Global Settings** — master on/off, max minutes per session (replaces the
  old hardcoded `MAX_SESSION_MIN = 120`), site-wide concurrent session cap,
  watchdog URL.
- **Plans** — Basic/Pro presets (concurrent sessions, minutes/session, quota
  minutes + period daily/monthly/once, sessions per period, allowed countries).
- **Per-User Limits** — pick a user, attach a plan and/or type exact override
  values (e.g. 3 sessions, 47 minutes) and a subscription `expires_at`.
  Resolution rule: *user override → plan → global*.

## 5. Enable the automatic watchdog (hard stop)

The session deadline is passed to the provider at creation time, and the DB
sweep job (installed by the migration via `pg_cron`) marks expired sessions
and records usage every minute. For a server-side hard stop that works even
when the user closed the page:

1. Fill **Watchdog URL** in Global Settings
   (`https://<project-ref>.supabase.co/functions/v1/smart-browser/sweep` —
   note the trailing `/sweep` route) and save.
2. Run once in the SQL editor:

```sql
select cron.schedule(
  'browser-session-watchdog',
  '* * * * *',
  $$select net.http_post(
       url     := (select watchdog_url from public.browser_settings where id = 1),
       headers := jsonb_build_object('content-type','application/json',
                                     'x-watchdog-secret', '<SB_WATCHDOG_SECRET>'),
       body    := '{}'::jsonb
     )$$
);
```

(Requires the `pg_cron` and `pg_net` extensions, which the migration tries to
enable. Without this job, expired sessions are still recorded and stopped on
the next user/admin request, and the provider's own timeout ends them.)

## 6. Grant the tool

The tool type is `smart_browser`. Grant it like any other tool (UserCard →
Tool Permissions), or it is included automatically in the `enterprise` plan.

## Enforcement summary (all server-side, per start request)

1. Tool enabled? Account frozen? Subscription `expires_at` ok?
2. Active sessions vs `max_concurrent` (user override → plan → default 1).
3. Site-wide active sessions vs global cap.
4. Sessions in period vs `max_sessions_period`; quota minutes remaining.
5. `allowed_countries` check against the requested country.
6. Duration = `min(per-user cap, global cap, remaining quota)` → sent to the
   provider as the session timeout, and stored as `expires_at`.
7. On stop/expire, actual minutes are written to `browser_session_usage`.

The admin **Live Sessions** panel shows every running session (who, since
when, minutes remaining, which key) with a one-click stop, and refreshes
every 15 seconds.