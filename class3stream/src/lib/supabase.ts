import { createClient } from '@supabase/supabase-js';

// Publishable key is intended for browser use. Never put a service-role key here.
export const SUPABASE_URL = 'https://snzrtwvetwlajhyoebag.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_FJjOIbqcgU8tCC-V3v0wDg_XbhgAaQA';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
