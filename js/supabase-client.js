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

    function saveLocalConfig(url, anonKey) {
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

        const maxBytes = 10 * 1024 * 1024; // 10 MB
        if (file.size > maxBytes) {
            throw new Error("Supporting document exceeds 10 MB limit.");
        }

        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${claimId}/${category}/${Date.now()}_${safeName}`;

        const { error: uploadError } = await sb.storage
            .from(BUCKET_NAME)
            .upload(path, file, { upsert: true });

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
