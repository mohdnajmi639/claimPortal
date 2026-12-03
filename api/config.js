/**
 * Vercel Serverless Function: /api/config
 * Exposes public Supabase URL and Anon Key from Vercel Environment Variables
 * so the static HTML/JS frontend requires no hardcoded secrets in Git.
 */
module.exports = function handler(req, res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

    res.status(200).json({
        supabaseUrl,
        supabaseAnonKey
    });
};
