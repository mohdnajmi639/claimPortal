/**
 * Supabase Client Initialization & Storage Helper
 * Resolution order:
 *  1. window.SUPABASE_CONFIG (js/config.js)
 *  2. /api/config (Vercel Environment Variables)
 *  3. localStorage ("claimPortal_supabase_config")
 */
(function () {
    const STORAGE_KEY = "claimPortal_supabase_config";
    const BUCKET_NAME = "claim-documents";
    let clientPromise = null;

    // Secret / service_role keys must never be used in the browser.
    function isPrivilegedKey(key) {
        key = (key || "").trim();
        if (!key) return false;
        if (key.startsWith("sb_secret_")) return true;
        const parts = key.split(".");
        if (parts.length === 3) {
            try {
                const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
                const payload = JSON.parse(atob(b64));
                return !!payload && payload.role === "service_role";
            } catch (e) {
                return false;
            }
        }
        return false;
    }

    const SECRET_KEY_MSG =
        "Forbidden: a secret/service_role API key cannot be used in the browser. Use the anon (public) or publishable key from Supabase > Project Settings > API.";

    function getLocalConfig() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (err) {
            return null;
        }
    }

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ALLOWED_CATEGORIES = new Set(["reimbursement", "overtime", "mileage", "leave", "daily"]);
    const ALLOWED_EXTENSIONS = new Set(["pdf", "png", "jpg", "jpeg", "webp"]);

    function isValidSupabaseUrl(rawUrl) {
        try {
            const parsed = new URL(String(rawUrl || "").trim());
            if (parsed.protocol === "https:") return true;
            if (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
                return true;
            }
            return false;
        } catch (_) {
            return false;
        }
    }

    /**
     * Verifies binary magic-byte signatures so renamed executables/HTML/scripts cannot be uploaded.
     */
    async function verifyFileMagicBytes(file) {
        const buf = await file.slice(0, 12).arrayBuffer();
        const b = new Uint8Array(buf);
        if (b.length < 4) return null;

        // PDF: %PDF- (25 50 44 46 2D)
        if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) {
            return "application/pdf";
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (
            b.length >= 8 &&
            b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
            b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
        ) {
            return "image/png";
        }
        // JPEG: FF D8 FF
        if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
            return "image/jpeg";
        }
        // WEBP: RIFF....WEBP
        if (
            b.length >= 12 &&
            b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
            b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
        ) {
            return "image/webp";
        }
        return null;
    }

    function randomHexTag() {
        const arr = new Uint8Array(6);
        if (window.crypto && window.crypto.getRandomValues) {
            window.crypto.getRandomValues(arr);
        } else {
            for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
        }
        return Array.from(arr, (v) => v.toString(16).padStart(2, "0")).join("");
    }

    function saveLocalConfig(url, anonKey) {
        if (!isValidSupabaseUrl(url)) {
            throw new Error("Invalid Supabase Project URL. Must use HTTPS.");
        }
        if (isPrivilegedKey(anonKey)) {
            throw new Error(SECRET_KEY_MSG);
        }
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ url: (url || "").trim(), anonKey: (anonKey || "").trim() })
        );
        clientPromise = null;
    }

    function clearLocalConfig() {
        localStorage.removeItem(STORAGE_KEY);
        clientPromise = null;
    }

    async function resolveConfigRaw() {
        const staticCfg = window.SUPABASE_CONFIG || {};
        if (staticCfg.url && staticCfg.anonKey) {
            return { url: staticCfg.url.trim(), anonKey: staticCfg.anonKey.trim(), source: "config.js" };
        }

        try {
            const resp = await fetch("/api/config", { cache: "no-store" });
            if (resp.ok) {
                const data = await resp.json();
                if (data && data.supabaseUrl && data.supabaseAnonKey) {
                    return {
                        url: data.supabaseUrl.trim(),
                        anonKey: data.supabaseAnonKey.trim(),
                        source: "vercel-env"
                    };
                }
            }
        } catch (e) {
            // Running on static server without /api/config (e.g. Laragon / local file server)
        }

        const localCfg = getLocalConfig();
        if (localCfg && localCfg.url && localCfg.anonKey) {
            return { url: localCfg.url.trim(), anonKey: localCfg.anonKey.trim(), source: "localStorage" };
        }

        return null;
    }

    async function resolveConfig() {
        const cfg = await resolveConfigRaw();
        if (cfg && isPrivilegedKey(cfg.anonKey)) {
            if (cfg.source === "localStorage") clearLocalConfig();
            throw new Error(SECRET_KEY_MSG + " (source: " + cfg.source + ")");
        }
        return cfg;
    }

    async function getSupabaseClient() {
        if (!clientPromise) {
            clientPromise = (async () => {
                if (!window.supabase || typeof window.supabase.createClient !== "function") {
                    throw new Error("Supabase JS SDK failed to load. Check your internet connection.");
                }
                const cfg = await resolveConfig();
                if (!cfg) {
                    return null;
                }
                return window.supabase.createClient(cfg.url, cfg.anonKey, {
                    auth: {
                        persistSession: false,
                        autoRefreshToken: false
                    }
                });
            })();
        }
        return clientPromise;
    }

    async function uploadSupportingDocument(file, claimId, category) {
        if (!file) return null;
        const sb = await getSupabaseClient();
        if (!sb) {
            throw new Error("Supabase is not configured.");
        }

        const cleanClaimId = String(claimId || "").trim();
        const cleanCategory = String(category || "").trim().toLowerCase();
        if (!UUID_RE.test(cleanClaimId) || !ALLOWED_CATEGORIES.has(cleanCategory)) {
            throw new Error("Invalid upload target.");
        }

        const maxBytes = 10 * 1024 * 1024; // 10 MB
        if (file.size <= 0 || file.size > maxBytes) {
            throw new Error("Supporting document must be between 1 byte and 10 MB.");
        }

        const rawName = String(file.name || "document");
        const dotIdx = rawName.lastIndexOf(".");
        const ext = dotIdx > 0 ? rawName.slice(dotIdx + 1).toLowerCase() : "";
        if (!ALLOWED_EXTENSIONS.has(ext)) {
            throw new Error("Only PDF, PNG, JPG, JPEG, or WEBP files are allowed.");
        }

        const verifiedMime = await verifyFileMagicBytes(file);
        if (!verifiedMime) {
            throw new Error("File content does not match a valid PDF, PNG, JPG, or WEBP document.");
        }

        const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
        const path = `${cleanClaimId}/${cleanCategory}/${Date.now()}_${randomHexTag()}_${safeName}`;

        const { error: uploadError } = await sb.storage
            .from(BUCKET_NAME)
            .upload(path, file, { upsert: false, contentType: verifiedMime });

        if (uploadError) {
            throw new Error(`File upload failed: ${uploadError.message}`);
        }

        const { data: pub } = sb.storage.from(BUCKET_NAME).getPublicUrl(path);
        return {
            name: file.name,
            path,
            url: pub ? pub.publicUrl : ""
        };
    }

    window.AppSupabase = {
        getClient: getSupabaseClient,
        resolveConfig,
        isPrivilegedKey,
        saveLocalConfig,
        clearLocalConfig,
        uploadSupportingDocument,
        BUCKET_NAME
    };
})();
