import { Router, type Response } from "express";
import { google } from "googleapis";
import { getAppConfig } from "../config/index.js";
import { loadEnvConfig } from "../config/env.js";
import { getDatabase } from "../db/index.js";
import { authenticateApiKey, type AuthenticatedRequest } from "../middleware/index.js";
import { logger } from "../services/index.js";

const GOOGLE_SCOPES = [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/tasks.readonly",
];

// In-memory map to track OAuth state → API key ID for the callback
const oauthStateMap = new Map<string, { apiKeyId: string }>();

function getOAuth2Client() {
    const config = getAppConfig();
    const googleProvider = config.providers.google;

    if (!googleProvider) {
        throw new Error("No Google provider configured in server config");
    }
    if (!googleProvider.oauthClientId || !googleProvider.oauthClientSecret) {
        throw new Error(
            "Google OAuth credentials (oauthClientId, oauthClientSecret) are not configured in providers.google",
        );
    }

    const env = loadEnvConfig();
    const redirectUri = `${env.OAUTH_REDIRECT_BASE_URL}/auth/google/callback`;

    return new google.auth.OAuth2(
        googleProvider.oauthClientId,
        googleProvider.oauthClientSecret,
        redirectUri,
    );
}

export function createAuthRouter(): Router {
    const router = Router();

    /**
     * GET /auth/:provider
     * Initiates the OAuth flow. Requires a valid API key.
     * OAuth tokens will be associated with the API key's ID.
     */
    router.get(
        "/:provider",
        authenticateApiKey,
        (req: AuthenticatedRequest, res: Response) => {
            const { provider } = req.params;

            if (provider !== "google") {
                res.status(400).json({ error: `Unsupported provider: ${provider}` });
                return;
            }

            const config = getAppConfig();
            if (!config.providers.google) {
                res.status(400).json({ error: "No Google provider configured on the server" });
                return;
            }

            const oauth2Client = getOAuth2Client();
            const state = crypto.randomUUID();
            oauthStateMap.set(state, { apiKeyId: req.apiKey!.id });

            // Clean up expired states after 10 minutes
            setTimeout(() => oauthStateMap.delete(state), 10 * 60 * 1000);

            const authUrl = oauth2Client.generateAuthUrl({
                access_type: "offline",
                scope: GOOGLE_SCOPES,
                state,
                prompt: "consent", // always prompt to ensure we get a refresh token
            });

            res.redirect(authUrl);
        },
    );

    /**
     * GET /auth/:provider/callback
     * Handles the OAuth2 callback from Google.
     */
    router.get("/:provider/callback", async (req: AuthenticatedRequest, res: Response) => {
        const { provider } = req.params;

        if (provider !== "google") {
            res.status(400).json({ error: `Unsupported provider: ${provider}` });
            return;
        }

        const { code, state } = req.query;
        if (!code || typeof code !== "string") {
            res.status(400).json({ error: "Missing authorization code" });
            return;
        }

        if (!state || typeof state !== "string" || !oauthStateMap.has(state)) {
            res.status(400).json({ error: "Invalid or expired state parameter" });
            return;
        }

        const stateData = oauthStateMap.get(state)!;
        oauthStateMap.delete(state);

        try {
            const oauth2Client = getOAuth2Client();
            const { tokens } = await oauth2Client.getToken(code);

            if (!tokens.access_token || !tokens.refresh_token) {
                res.status(400).json({ error: "Failed to obtain tokens — ensure consent was granted" });
                return;
            }

            const expiresUtc = tokens.expiry_date
                ? new Date(tokens.expiry_date)
                : new Date(Date.now() + 3600 * 1000);

            const db = getDatabase();

            // Upsert: insert or update existing token for this API key + provider
            await db
                .insertInto("oauth_token")
                .values({
                    api_key_id: stateData.apiKeyId,
                    provider: "google",
                    access_token: tokens.access_token,
                    refresh_token: tokens.refresh_token,
                    expires_utc: expiresUtc,
                })
                .onConflict((oc) =>
                    oc.constraint("oauth_token_api_key_id_provider_key").doUpdateSet({
                        access_token: tokens.access_token!,
                        refresh_token: tokens.refresh_token!,
                        expires_utc: expiresUtc,
                        updated_utc: new Date(),
                    }),
                )
                .execute();

            res.json({
                message: "OAuth setup complete",
                provider: "google",
                apiKeyId: stateData.apiKeyId,
                expiresUtc: expiresUtc.toISOString(),
            });
        } catch (err) {
            logger.error("OAuth callback error", { error: err instanceof Error ? err.message : String(err) });
            res.status(500).json({ error: "Failed to exchange authorization code for tokens" });
        }
    });

    return router;
}
