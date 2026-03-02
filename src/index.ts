import "dotenv/config";
import express, { type NextFunction } from "express";
import { loadEnvConfig } from "./config/env.js";
import { loadAppConfig } from "./config/loader.js";
import { createDatabase, runMigrations } from "./db/index.js";
import { createAuthRouter } from "./routes/auth.js";
import { createMcpServer, createMcpTransport, createSseTransport } from "./mcp/index.js";
import type { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { authenticateApiKey, requestLogger, errorHandler, type AuthenticatedRequest } from "./middleware/index.js";
import { logger, initLogger, shutdownLogger } from "./services/index.js";

async function main(): Promise<void> {
    // 1. Load configuration
    const env = loadEnvConfig();
    initLogger({ logLevel: env.LOG_LEVEL, openObserveUrl: env.OPENOBSERVE_URL, openObserveAuth: env.OPENOBSERVE_AUTH });

    const config = await loadAppConfig(env.CONFIG_PATH);
    logger.info("Config loaded", { apiKeyCount: config.apiKeys.length });

    // 2. Initialise database and run migrations
    const db = createDatabase(env.DATABASE_URL);
    await runMigrations(db);
    logger.info("Database initialised and migrations applied");

    // 3. Create Express app
    const app = express();
    app.use(requestLogger);

    // Health check (no auth)
    app.get("/health", (_req, res) => {
        res.json({ status: "ok", timestamp: new Date().toISOString() });
    });

    // OAuth setup routes (requires valid API key)
    app.use("/auth", createAuthRouter());

    // 4. Set up MCP — one server+transport pair per session
    // McpServer is single-connection; a new instance must be created per session.
    const transports = new Map<string, ReturnType<typeof createMcpTransport>>();
    const sseTransports = new Map<string, SSEServerTransport>();

    // MCP endpoint — POST handles messages, GET handles SSE streams
    app.all(
        "/mcp",
        authenticateApiKey,
        async (req: AuthenticatedRequest, res, next: NextFunction) => {
            try {
                const apiKeyId = req.apiKey!.id;
                const sessionId = req.headers["mcp-session-id"] as string | undefined;

                logger.debug("MCP request received", {
                    method: req.method,
                    sessionId: sessionId ?? "none",
                    apiKeyId,
                    userAgent: req.headers["user-agent"],
                    accept: req.headers["accept"],
                    contentType: req.headers["content-type"],
                    activeSessions: transports.size,
                });

                if (req.method === "GET" || (req.method === "POST" && !sessionId)) {
                    // New session — create a dedicated McpServer + transport pair.
                    // sessionId is assigned inside handleRequest, so we store after it resolves.
                    const mcpServer = createMcpServer(apiKeyId);
                    const transport = createMcpTransport();
                    await mcpServer.connect(transport);
                    await transport.handleRequest(req, res);

                    if (transport.sessionId) {
                        transports.set(transport.sessionId, transport);
                        logger.info("MCP session created", {
                            sessionId: transport.sessionId,
                            apiKeyId,
                            transport: "streamable-http",
                            activeSessions: transports.size,
                        });
                        transport.onclose = () => {
                            if (transport.sessionId) {
                                logger.info("MCP session closed", {
                                    sessionId: transport.sessionId,
                                    transport: "streamable-http",
                                    activeSessions: transports.size - 1,
                                });
                                transports.delete(transport.sessionId);
                            }
                        };
                    }
                    return;
                }

                // Existing session
                if (sessionId) {
                    const transport = transports.get(sessionId);
                    if (!transport) {
                        logger.warn("MCP session not found", { sessionId, apiKeyId });
                        res.status(404).json({ error: "Session not found" });
                        return;
                    }
                    await transport.handleRequest(req, res);
                    return;
                }

                logger.warn("MCP invalid request — no session ID on non-init request", {
                    method: req.method,
                    apiKeyId,
                });
                res.status(400).json({ error: "Invalid request" });
            } catch (err) {
                logger.error("MCP request error", {
                    error: err instanceof Error ? err.message : String(err),
                    method: req.method,
                    sessionId: req.headers["mcp-session-id"],
                });
                next(err);
            }
        },
    );

    // 5. Legacy SSE transport — for clients that don't support Streamable HTTP (e.g. Zed)
    // GET /sse establishes the SSE stream; the transport directs the client to POST to /sse/messages
    app.get(
        "/sse",
        authenticateApiKey,
        async (req: AuthenticatedRequest, res) => {
            try {
                const apiKeyId = req.apiKey!.id;

                logger.info("SSE connection request", {
                    apiKeyId,
                    userAgent: req.headers["user-agent"],
                    accept: req.headers["accept"],
                    remoteAddress: req.ip,
                    activeSseSessions: sseTransports.size,
                });

                // Build the messages endpoint URL, forwarding auth credentials so
                // the POST leg passes authentication.
                const params = new URLSearchParams();
                params.set("apiKeyId", req.apiKey!.id);
                params.set("apiKeySecret", req.apiKey!.secret);
                const messagesEndpoint = `/sse/messages?${params.toString()}`;

                const mcpServer = createMcpServer(apiKeyId);
                const transport = createSseTransport(messagesEndpoint, res);

                sseTransports.set(transport.sessionId, transport);

                logger.info("SSE session created", {
                    sessionId: transport.sessionId,
                    apiKeyId,
                    transport: "sse",
                    activeSseSessions: sseTransports.size,
                });

                transport.onclose = () => {
                    logger.info("SSE session closed", {
                        sessionId: transport.sessionId,
                        transport: "sse",
                        activeSseSessions: sseTransports.size - 1,
                    });
                    sseTransports.delete(transport.sessionId);
                };

                // Monitor the underlying HTTP connection for unexpected drops
                res.on("close", () => {
                    if (!res.writableEnded) {
                        logger.warn("SSE connection dropped by client", {
                            sessionId: transport.sessionId,
                            apiKeyId,
                        });
                    }
                });

                await mcpServer.connect(transport);
                logger.debug("SSE MCP server connected to transport", {
                    sessionId: transport.sessionId,
                });
            } catch (err) {
                logger.error("Error establishing SSE stream", {
                    error: err instanceof Error ? err.message : String(err),
                    stack: err instanceof Error ? err.stack : undefined,
                    apiKeyId: req.apiKey?.id,
                    headersSent: res.headersSent,
                });
                if (!res.headersSent) {
                    res.status(500).json({ error: "Failed to establish SSE stream" });
                }
            }
        },
    );

    // POST /sse/messages — receives JSON-RPC messages for legacy SSE sessions
    app.post(
        "/sse/messages",
        authenticateApiKey,
        async (req: AuthenticatedRequest, res) => {
            const sessionId = req.query["sessionId"] as string | undefined;
            if (!sessionId) {
                logger.warn("SSE message missing sessionId", {
                    apiKeyId: req.apiKey?.id,
                    queryParams: Object.keys(req.query),
                });
                res.status(400).json({ error: "Missing sessionId parameter" });
                return;
            }

            const transport = sseTransports.get(sessionId);
            if (!transport) {
                logger.warn("SSE message for unknown session", {
                    sessionId,
                    apiKeyId: req.apiKey?.id,
                    activeSseSessions: sseTransports.size,
                });
                res.status(404).json({ error: "SSE session not found" });
                return;
            }

            logger.debug("SSE message received", {
                sessionId,
                apiKeyId: req.apiKey?.id,
                contentType: req.headers["content-type"],
                bodyKeys: req.body && typeof req.body === "object" ? Object.keys(req.body) : undefined,
                method: req.body?.method,
            });

            try {
                await transport.handlePostMessage(req, res, req.body);
            } catch (err) {
                logger.error("Error handling SSE message", {
                    error: err instanceof Error ? err.message : String(err),
                    stack: err instanceof Error ? err.stack : undefined,
                    sessionId,
                    method: req.body?.method,
                });
                if (!res.headersSent) {
                    res.status(500).json({ error: "Error handling message" });
                }
            }
        },
    );

    // Handle DELETE for session termination
    app.delete(
        "/mcp",
        authenticateApiKey,
        async (req, res) => {
            const sessionId = req.headers["mcp-session-id"] as string | undefined;
            if (sessionId) {
                const transport = transports.get(sessionId);
                if (transport) {
                    logger.info("MCP session terminated by client", {
                        sessionId,
                        transport: "streamable-http",
                        activeSessions: transports.size - 1,
                    });
                    await transport.handleRequest(req, res);
                    transports.delete(sessionId);
                    return;
                }
            }
            logger.warn("MCP DELETE for unknown session", { sessionId });
            res.status(404).json({ error: "Session not found" });
        },
    );

    // Global error handler (must be last middleware)
    app.use(errorHandler);

    // 6. Start server
    app.listen(env.PORT, () => {
        logger.info("Connect MCP server running", {
            port: env.PORT,
            health: `http://localhost:${env.PORT}/health`,
            mcp: `http://localhost:${env.PORT}/mcp`,
            sse: `http://localhost:${env.PORT}/sse`,
            oauth: `http://localhost:${env.PORT}/auth/:provider`,
            openObserve: env.OPENOBSERVE_URL ?? "disabled",
        });
    });
}

main().catch(async (err: unknown) => {
    logger.error("Fatal startup error", { error: err instanceof Error ? err.message : String(err) });
    await shutdownLogger();
    process.exit(1);
});
