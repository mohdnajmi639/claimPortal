/**
 * Vercel Serverless Function: /api/config
 * Exposes the PUBLIC Supabase URL and anon/publishable key from Vercel
 * Environment Variables so the static frontend needs no hardcoded values.
 *
 * Safety: this endpoint is readable by anyone, so it refuses to return a
 * Supabase secret / service_role key (which bypasses Row Level Security).
 */
function isPrivilegedKey(key) {
    if (!key) return false;
    if (key.startsWith("sb_secret_")) return true;

    // Legacy JWT keys: check the "role" claim in the payload
    const parts = key.split(".");
    if (parts.length === 3) {
        try {
            const payload = JSON.parse(Buffer.from(parts[1], "base64").toString("utf8"));
            return payload && payload.role === "service_role";
        } catch (e) {
            return false;
        }
    }
    return false;
}

module.exports = function handler(req, res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");

    if (req.method && req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("Allow", "GET, HEAD");
        res.status(405).json({ error: "Method not allowed" });
        return;
    }

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
    const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();

    if (isPrivilegedKey(supabaseAnonKey)) {
        res.status(500).json({
            error:
                "SUPABASE_ANON_KEY is a secret/service_role key. Use the anon or publishable key (Supabase > Project Settings > API) instead."
        });
        return;
    }

    res.status(200).json({
        supabaseUrl,
        supabaseAnonKey
    });
};
