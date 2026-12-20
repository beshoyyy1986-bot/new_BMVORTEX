import { createClient } from '@supabase/supabase-js';

// Use the active project configuration. The fallbacks are intentional: direct
// Cloudflare Pages uploads do not always inject VITE_* build variables, and a
// missing client-side publishable key would leave the entire app blank.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  'https://kzxsszdvhwoaasetauhj.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_G0jT4Ogg8kGHcJFVi8smQA_sYEpHS-k';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  },
});
