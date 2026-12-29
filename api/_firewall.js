/**
 * Web Application Firewall (WAF), L7 DDoS / Flood Rate Limiter & Security Headers
 * Shared by local/Node HTTP server (dev-server.js) and Vercel Serverless API (api/config.js).
 * Note: Leading underscore in api/_firewall.js ensures Vercel does not expose this module as a public route.
 */

const MAX_TRACKED_IPS = 5000;
const STATIC_RATE_LIMIT = 180;      // max static requests per 60s per IP
const API_RATE_LIMIT = 30;          // max API requests per 60s per IP
const WINDOW_MS = 60 * 1000;        // 1-minute sliding window
const BAN_DURATION_MS = 5 * 60 * 1000; // 5-minute automatic IP ban on flood or repeated WAF strikes
const MAX_WAF_STRIKES = 6;

const ipBuckets = new Map();
let lastPruneTime = Date.now();

const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.supabase.co",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://cdn.jsdelivr.net",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
].join("; ");

const BLOCKED_USER_AGENTS = /(sqlmap|nikto|acunetix|nessus|nmap|masscan|zgrab|gobuster|dirbuster|wfuzz|ffuf|nuclei|havij|hydra|metasploit|burpcollaborator|python-httpx\/0|libwww-perl)/i;

const WAF_PATH_PATTERNS = [
    /\0/,
    /%00/i,
    /(?:^|[\\/])\.\.(?:[\\/]|$)/,
    /%2e%2e/i,
    /%252e/i,
    /%5c/i,
    /(?:\/|^)\.(?!well-known\/)/,
    /\/(?:etc\/passwd|proc\/self|win\.ini|boot\.ini)/i,
    /\/(?:wp-admin|wp-login|xmlrpc\.php|phpmyadmin|adminer|cgi-bin|actuator|\.env|\.git|supabase)/i,
    /\.(?:php|phtml|asp|aspx|jsp|jspx|cgi|sh|bat|cmd|ps1|sql|bak|swp|orig|config)$/i
];

const WAF_QUERY_PATTERNS = [
    /<\s*script\b/i,
    /javascript\s*:/i,
    /\bon(?:error|load|mouseover|focus|click)\s*=/i,
    /\bunion\b[\s/+]+(?:\ball\b[\s/+]+)?\bselect\b/i,
    /(?:'|%27)\s*(?:or|and)\s*(?:'|%27|\d)/i,
    /\b(?:pg_sleep|sleep|benchmark|waitfor\s+delay)\s*\(/i,
    /\binformation_schema\b/i,
    /\b(?:drop|truncate|alter)\s+table\b/i
];

function getClientIp(req) {
    const xff = req.headers["x-forwarded-for"];
    if (typeof xff === "string" && xff.trim()) {
        return xff.split(",")[0].trim().slice(0, 64);
    }
    const realIp = req.headers["x-real-ip"] || req.headers["cf-connecting-ip"];
    if (typeof realIp === "string" && realIp.trim()) {
        return realIp.trim().slice(0, 64);
    }
    return (req.socket && req.socket.remoteAddress ? String(req.socket.remoteAddress) : "unknown").slice(0, 64);
}

function pruneBuckets(now) {
    if (now - lastPruneTime < 30000 && ipBuckets.size < MAX_TRACKED_IPS) return;
    lastPruneTime = now;
    for (const [key, entry] of ipBuckets.entries()) {
        const expiredWindow = now - entry.windowStart > WINDOW_MS * 2;
        const expiredBan = !entry.banUntil || entry.banUntil < now;
        if (expiredWindow && expiredBan) {
            ipBuckets.delete(key);
        }
    }
    // Hard cap protection against spoofed IP memory exhaustion
    if (ipBuckets.size >= MAX_TRACKED_IPS) {
        let removed = 0;
        for (const key of ipBuckets.keys()) {
            ipBuckets.delete(key);
            removed += 1;
            if (removed >= 1000) break;
        }
    }
}

function getOrCreateIpState(ip, now) {
    pruneBuckets(now);
    let entry = ipBuckets.get(ip);
    if (!entry) {
        entry = {
            staticCount: 0,
            apiCount: 0,
            strikes: 0,
            windowStart: now,
            banUntil: 0
        };
        ipBuckets.set(ip, entry);
    } else if (now - entry.windowStart >= WINDOW_MS) {
        entry.staticCount = 0;
        entry.apiCount = 0;
        entry.windowStart = now;
    }
    return entry;
}

function recordWafStrike(ip) {
    const now = Date.now();
    const state = getOrCreateIpState(ip, now);
    state.strikes += 1;
    if (state.strikes >= MAX_WAF_STRIKES) {
        state.banUntil = now + BAN_DURATION_MS * 2;
    }
}

function checkRateLimit(req, kind = "static") {
    const now = Date.now();
    const ip = getClientIp(req);
    const state = getOrCreateIpState(ip, now);

    if (state.banUntil && state.banUntil > now) {
        return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil((state.banUntil - now) / 1000)),
            reason: "ip_temporarily_banned"
        };
    }

    if (kind === "api") {
        state.apiCount += 1;
        if (state.apiCount > API_RATE_LIMIT) {
            if (state.apiCount > API_RATE_LIMIT * 2) {
                state.banUntil = now + BAN_DURATION_MS;
            }
            return {
                allowed: false,
                retryAfterSec: Math.max(1, Math.ceil((state.windowStart + WINDOW_MS - now) / 1000)),
                reason: "api_rate_limit_exceeded"
            };
        }
    } else {
        state.staticCount += 1;
        if (state.staticCount > STATIC_RATE_LIMIT) {
            if (state.staticCount > STATIC_RATE_LIMIT * 2) {
                state.banUntil = now + BAN_DURATION_MS;
            }
            return {
                allowed: false,
                retryAfterSec: Math.max(1, Math.ceil((state.windowStart + WINDOW_MS - now) / 1000)),
                reason: "rate_limit_exceeded"
            };
        }
    }

    return { allowed: true, retryAfterSec: 0, ip };
}

function applySecurityHeaders(req, res) {
    res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()"
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");

    const proto = req.headers["x-forwarded-proto"];
    if (proto === "https" || (req.socket && req.socket.encrypted)) {
        res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    }
}

function inspectWafRequest(req, options = { isApi: false }) {
    const ip = getClientIp(req);
    const rawUrl = String(req.url || "/");

    // 1. Strict HTTP Method Enforcement
    const method = String(req.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
        recordWafStrike(ip);
        return { blocked: true, status: 405, message: "Method not allowed" };
    }

    // 2. URI Length Cap against buffer/ReDoS floods
    if (rawUrl.length > 1024) {
        recordWafStrike(ip);
        return { blocked: true, status: 414, message: "Request URI too long" };
    }

    // 3. Scanner / Exploit Bot User-Agent Firewall
    const ua = String(req.headers["user-agent"] || "");
    if (ua.length > 512 || (ua && BLOCKED_USER_AGENTS.test(ua))) {
        recordWafStrike(ip);
        return { blocked: true, status: 403, message: "Forbidden by Web Application Firewall" };
    }

    // 4. Cross-Site API Scraping Protection
    if (options.isApi) {
        const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
        if (secFetchSite === "cross-site") {
            recordWafStrike(ip);
            return { blocked: true, status: 403, message: "Cross-site API access denied" };
        }
        const origin = req.headers["origin"];
        const host = req.headers["host"];
        if (origin && host) {
            try {
                const originHost = new URL(origin).host;
                if (originHost.toLowerCase() !== String(host).toLowerCase()) {
                    recordWafStrike(ip);
                    return { blocked: true, status: 403, message: "Cross-origin API access denied" };
                }
            } catch (_) {
                recordWafStrike(ip);
                return { blocked: true, status: 403, message: "Malformed Origin header" };
            }
        }
    }

    // 5. Path Traversal & Exploit Probe Signatures
    const [rawPath, rawQuery = ""] = rawUrl.split("?");
    let decodedPath = rawPath;
    let decodedQuery = rawQuery;
    try {
        decodedPath = decodeURIComponent(rawPath);
        decodedQuery = decodeURIComponent(rawQuery);
    } catch (_) {
        recordWafStrike(ip);
        return { blocked: true, status: 400, message: "Malformed URL encoding" };
    }

    for (const pattern of WAF_PATH_PATTERNS) {
        if (pattern.test(rawPath) || pattern.test(decodedPath)) {
            recordWafStrike(ip);
            return { blocked: true, status: 403, message: "Forbidden by Web Application Firewall" };
        }
    }

    if (rawQuery) {
        for (const pattern of WAF_QUERY_PATTERNS) {
            if (pattern.test(rawQuery) || pattern.test(decodedQuery)) {
                recordWafStrike(ip);
                return { blocked: true, status: 403, message: "Malicious query blocked by Web Application Firewall" };
            }
        }
    }

    return { blocked: false, decodedPath };
}

module.exports = {
    CONTENT_SECURITY_POLICY,
    getClientIp,
    checkRateLimit,
    applySecurityHeaders,
    inspectWafRequest
};
