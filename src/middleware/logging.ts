import type { Request, Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "./auth.js";
import { logger } from "../services/index.js";

/**
 * Request logging middleware. Logs API key id, method, path, and timing.
 */
export function requestLogger(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const start = Date.now();
    const originalEnd = res.end.bind(res);

    res.end = function (...args: Parameters<typeof res.end>) {
        const duration = Date.now() - start;
        const apiKeyId = req.apiKey?.id ?? "none";
        logger.info("HTTP request", {
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs: duration,
            apiKeyId,
        });
        return originalEnd(...args);
    } as typeof res.end;

    next();
}

/**
 * Global error handler. Returns structured JSON errors, never leaks stack traces.
 */
export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
    logger.error("Unhandled error", { error: err.message });

    const statusCode = res.statusCode >= 400 ? res.statusCode : 500;
    res.status(statusCode).json({
        error: statusCode === 500 ? "Internal server error" : err.message,
    });
}
