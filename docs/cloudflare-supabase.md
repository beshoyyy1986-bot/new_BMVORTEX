# Cloudflare + Supabase deployment settings

The frontend already creates its Supabase client in `artifacts/vortex/src/lib/supabaseClient.js`.
Configure these variables in the Cloudflare Pages project under **Settings → Environment variables** for both Preview and Production:

- `VITE_SUPABASE_URL` = `https://kzxsszdvhwoaasetauhj.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = the active Supabase publishable key (or legacy anon key)
- `PORT` = `5173`
- `BASE_PATH` = `/`

The backend admin routes must never receive the public browser key. If the API server is deployed separately, set these as server-only secrets there:

- `SUPABASE_URL` = `https://kzxsszdvhwoaasetauhj.supabase.co`
- `SUPABASE_SECRET_KEY` = the Supabase secret/service-role key

Do not commit either key. Supabase RLS is enabled on the application tables, and the frontend must use only the publishable/anon key.

## Cloudflare Pages build

- Root directory: `/`
- Build command: `pnpm run build:cloudflare`
- Build output directory: `artifacts/vortex/dist/public`
- Package manager: `pnpm@9.10.0` (also pinned in the root `package.json`)
