import { google } from "googleapis";
import { getDatabase } from "../db/index.js";
import { getAppConfig } from "../config/index.js";

/** Buffer before expiry to trigger a refresh (5 minutes). */
const EXPIRY_BUFFER_MS = 5 * 60 * 1000;

export interface ValidToken {
    accessToken: string;
    expiresUtc: Date;
}

/**
 * Get a valid access token for an API key + provider, refreshing if needed.
 */
export async function getValidToken(apiKeyId: string, provider: string): Promise<ValidToken> {
    const db = getDatabase();

    const row = await db
        .selectFrom("oauth_token")
        .selectAll()
        .where("api_key_id", "=", apiKeyId)
        .where("provider", "=", provider)
        .executeTakeFirst();

    if (!row) {
        throw new Error(
            `No OAuth token found for API key ${apiKeyId} / provider ${provider}. ` +
            `Run the OAuth setup endpoint first.`,
        );
    }

    const now = Date.now();
    const expiresAt = new Date(row.expires_utc).getTime();

    // If the token is still valid (with buffer), return it
    if (expiresAt - now > EXPIRY_BUFFER_MS) {
        return { accessToken: row.access_token, expiresUtc: new Date(row.expires_utc) };
    }

    // Otherwise, refresh it
    return refreshToken(apiKeyId, provider, row.refresh_token);
}

/**
 * Refresh the access token using the stored refresh token.
 * Updates the DB with new access + refresh tokens.
 */
async function refreshToken(
    apiKeyId: string,
    provider: string,
    refreshTokenValue: string,
): Promise<ValidToken> {
    if (provider !== "google") {
        throw new Error(`Token refresh not implemented for provider: ${provider}`);
    }

    const config = getAppConfig();
    const googleProvider = config.providers.google;
    if (!googleProvider) {
        throw new Error("No Google provider configured on the server");
    }
    if (!googleProvider.oauthClientId || !googleProvider.oauthClientSecret) {
        throw new Error(
            "Google OAuth credentials (oauthClientId, oauthClientSecret) are not configured in providers.google",
        );
    }

    const oauth2Client = new google.auth.OAuth2(
        googleProvider.oauthClientId,
        googleProvider.oauthClientSecret,
    );

    oauth2Client.setCredentials({ refresh_token: refreshTokenValue });

    const { credentials } = await oauth2Client.refreshAccessToken();
    if (!credentials.access_token) {
        throw new Error("Failed to refresh access token — no access_token in response");
    }

    const newAccessToken = credentials.access_token;
    const newRefreshToken = credentials.refresh_token ?? refreshTokenValue;
    const expiresUtc = credentials.expiry_date
        ? new Date(credentials.expiry_date)
        : new Date(Date.now() + 3600 * 1000);

    const db = getDatabase();
    await db
        .updateTable("oauth_token")
        .set({
            access_token: newAccessToken,
            refresh_token: newRefreshToken,
            expires_utc: expiresUtc,
            updated_utc: new Date(),
        })
        .where("api_key_id", "=", apiKeyId)
        .where("provider", "=", provider)
        .execute();

    return { accessToken: newAccessToken, expiresUtc };
}
