/**
 * Hardened Zero-Dependency HTTP Server (MyInternClaim)
 * Includes Web Application Firewall (WAF), L7 DDoS / Flood Rate Limiter,
 * Slowloris / Socket Exhaustion Defense, Security Headers (CSP), and Explicit Asset Allowlisting.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const {
    getClientIp,
    checkRateLimit,
    applySecurityHeaders,
    inspectWafRequest
} = require("./api/_firewall.js");

try {
    fs.readFileSync(path.join(__dirname, ".env"), "utf8")
        .split(/\r?\n/)
        .forEach((line) => {
            const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
            if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) {
                process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
            }
        });
} catch (_) {
    /* no .env: fall back to js/config.js or in-page setup */
}

const configHandler = require("./api/config.js");

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon"
};

// Strict explicit allowlist of public application assets (zero internal/config file leakage)
const ALLOWED_PUBLIC_FILES = new Set([
    "/index.html",
    "/main.html",
    "/apply-claims.html",
    "/edit-claims.html",
    "/profile.html",
    "/profile-details.html",
    "/approval.html",
    "/interns.html",
    "/css/styles.css",
    "/js/config.js",
    "/js/supabase-client.js",
    "/js/utils.js",
    "/js/auth.js",
    "/js/login.js",
    "/js/main.js",
    "/js/apply-claims.js",
    "/js/edit-claims.js",
    "/js/profile.js",
    "/js/profile-details.js",
    "/js/approval.js",
    "/js/interns.js",
    "/favicon.ico"
]);

const MAX_CONCURRENT_SOCKETS_PER_IP = 30;
const activeSocketsPerIp = new Map();

const server = http.createServer({ maxHeaderSize: 8192 }, (req, res) => {
    applySecurityHeaders(req, res);

    // Delegate /api/config to hardened API handler (has its own API rate limit & WAF check)
    const rawUrl = String(req.url || "/");
    const cleanPathOnly = rawUrl.split("?")[0];
    if (cleanPathOnly === "/api/config") {
        res.status = (c) => {
            res.statusCode = c;
            return res;
        };
        res.json = (o) => res.end(JSON.stringify(o));
        return configHandler(req, res);
    }

    // 1. L7 DDoS / Static Flood Rate Limiting
    const rl = checkRateLimit(req, "static");
    if (!rl.allowed) {
        res.statusCode = 429;
        res.setHeader("Retry-After", String(rl.retryAfterSec));
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.end("429 Too Many Requests - Temporarily blocked by DDoS protection.");
    }

    // 2. Web Application Firewall (WAF) Inspection
    const waf = inspectWafRequest(req, { isApi: false });
    if (waf.blocked) {
        res.statusCode = waf.status;
        if (waf.status === 405) {
            res.setHeader("Allow", "GET, HEAD");
        }
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.end(waf.message);
    }

    // 3. Explicit Public Asset Allowlist + Canonical Path Containment
    const targetRoute = waf.decodedPath === "/" ? "/index.html" : waf.decodedPath;
    if (!ALLOWED_PUBLIC_FILES.has(targetRoute)) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.end("Not found");
    }

    const rootDir = path.resolve(__dirname);
    const fullPath = path.resolve(rootDir, "." + targetRoute);
    if (!fullPath.startsWith(rootDir + path.sep)) {
        res.statusCode = 403;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.end("Forbidden");
    }

    fs.readFile(fullPath, (err, buf) => {
        if (err) {
            res.statusCode = 404;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            return res.end("Not found");
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
        res.setHeader("Cache-Control", ext === ".html" ? "no-cache" : "public, max-age=300");
        if (String(req.method || "GET").toUpperCase() === "HEAD") {
            return res.end();
        }
        res.end(buf);
    });
});

// Anti-Slowloris & Socket Flood Timeouts
server.headersTimeout = 10000;
server.requestTimeout = 15000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 60;

const ALLOW_LAN = process.env.ALLOW_LAN === "1";
const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

server.on("connection", (socket) => {
    const ip = String(socket.remoteAddress || "unknown").slice(0, 64);
    if (!ALLOW_LAN && !LOOPBACK_IPS.has(ip)) {
        socket.destroy();
        return;
    }
    const current = (activeSocketsPerIp.get(ip) || 0) + 1;
    if (current > MAX_CONCURRENT_SOCKETS_PER_IP) {
        socket.destroy();
        return;
    }
    activeSocketsPerIp.set(ip, current);
    socket.on("close", () => {
        const left = (activeSocketsPerIp.get(ip) || 1) - 1;
        if (left <= 0) activeSocketsPerIp.delete(ip);
        else activeSocketsPerIp.set(ip, left);
    });
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
    console.log(`MyInternClaim (WAF + DDoS Protected): http://localhost:${PORT}`);
});
