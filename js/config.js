/**
 * Public Supabase configuration (works locally and on Vercel with no env vars).
 * ONLY the project URL and the anon / publishable key (sb_publishable_... or the
 * legacy "anon" JWT) may go here. NEVER put a secret / service_role key
 * (sb_secret_...) in this file: Supabase blocks it in browsers.
 * If left blank, the app falls back to Vercel env vars (/api/config), then to the
 * in-page "Configure" form.
 */
window.SUPABASE_CONFIG = {
    url: "https://qowzpmznsygeechwnfph.supabase.co",
    anonKey: "sb_publishable_bhvcVorIaKFW5qClQhduKA_LeCvMkgd"
};
