/**
 * Optional static Supabase configuration for local/non-Vercel hosting.
 * When deployed on Vercel, set SUPABASE_URL and SUPABASE_ANON_KEY in Vercel
 * Project Environment Variables (served via /api/config) and leave these blank.
 */
window.SUPABASE_CONFIG = {
    url: "",
    anonKey: ""
};
