import type { Request, Response, NextFunction } from "express";
import { getAppConfig, type ApiKey } from "../config/index.js";

/**
 * Extended Express Request with auth context.
 */
export interface AuthenticatedRequest extends Request {
    apiKey?: ApiKey;
}

/**
 * Middleware: Authenticate using API key ID + secret combination.
 * Accepts via headers (`x-api-key-id` + `x-api-key-secret`) or
 * query parameters (`apiKeyId` + `apiKeySecret`).
 */
export function authenticateApiKey(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
): void {
    const idHeader = req.headers["x-api-key-id"];
    const idQuery = req.query["apiKeyId"];
    const keyId =
        typeof idHeader === "string" ? idHeader
            : typeof idQuery === "string" ? idQuery
                : undefined;

    const secretHeader = req.headers["x-api-key-secret"];
    const secretQuery = req.query["apiKeySecret"];
    const keySecret =
        typeof secretHeader === "string" ? secretHeader
            : typeof secretQuery === "string" ? secretQuery
                : undefined;

    if (!keyId || !keySecret) {
        res.status(401).json({
            error: "Missing API key credentials (provide apiKeyId + apiKeySecret as query params or x-api-key-id + x-api-key-secret headers)",
        });
        return;
    }

    const config = getAppConfig();
    const matched = config.apiKeys.find((k) => k.id === keyId && k.secret === keySecret);
    if (!matched) {
        res.status(401).json({ error: "Invalid API key credentials" });
        return;
    }

    req.apiKey = matched;
    next();
}
