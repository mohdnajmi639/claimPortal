/**
 * Zero-dependency local server: serves static files and /api/config
 * (reads .env or environment variables). Usage: npm start -> http://localhost:3000
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

try {
    fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/).forEach((line) => {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) {
            process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
    });
} catch (e) { /* no .env: fall back to js/config.js or in-page setup */ }

const configHandler = require("./api/config.js");
const types = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon"
};
const blocked = /^\/(supabase|\.git|\.env|api\/|dev-server|package)/;

http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split("?")[0]);
    if (urlPath === "/api/config") {
        res.status = (c) => { res.statusCode = c; return res; };
        res.json = (o) => res.end(JSON.stringify(o));
        return configHandler(req, res);
    }
    let file = urlPath === "/" ? "/index.html" : urlPath;
    const full = path.join(__dirname, path.normalize(file));
    if (blocked.test(file) || !full.startsWith(__dirname)) { res.statusCode = 404; return res.end("Not found"); }
    fs.readFile(full, (err, buf) => {
        if (err) { res.statusCode = 404; return res.end("Not found"); }
        res.setHeader("Content-Type", types[path.extname(full)] || "application/octet-stream");
        res.end(buf);
    });
}).listen(process.env.PORT || 3000, () => console.log("MyInternClaim: http://localhost:" + (process.env.PORT || 3000)));
