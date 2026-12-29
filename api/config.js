/**
 * Vercel Serverless Function: /api/config
 * Protected by Web Application Firewall (WAF), per-IP DDoS Rate Limiting,
 * Cross-Site Request Blocking, and strict secret/service_role key rejection.
 */
const {
    checkRateLimit,
    applySecurityHeaders,
    inspectWafRequest
} = require("./_firewall.js");

function isPrivilegedKey(key) {
    if (!key) return false;
    if (key.startsWith("sb_secret_")) return true;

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
    applySecurityHeaders(req, res);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");

    // 1. L7 DDoS / API Flood Rate Limiter
    const rl = checkRateLimit(req, "api");
    if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        res.status(429).json({ error: "Too many requests. Please try again shortly." });
        return;
    }

    // 2. WAF & Cross-Site Origin Inspection
    const waf = inspectWafRequest(req, { isApi: true });
    if (waf.blocked) {
        if (waf.status === 405) {
            res.setHeader("Allow", "GET, HEAD");
        }
        res.status(waf.status).json({ error: waf.message });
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
