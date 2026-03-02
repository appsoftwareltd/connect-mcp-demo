import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { registerCalendarTools, registerTaskTools, registerWeatherTools } from "../tools/index.js";

export function createMcpServer(apiKeyId: string): McpServer {
    const server = new McpServer(
        {
            name: "connect-mcp",
            version: "1.0.0",
        },
        {
            capabilities: {
                tools: {},
            },
        },
    );

    // Register all tools — calendar & tasks close over apiKeyId for OAuth lookup
    registerCalendarTools(server, apiKeyId);
    registerTaskTools(server, apiKeyId);
    registerWeatherTools(server);

    return server;
}

export function createMcpTransport(): StreamableHTTPServerTransport {
    return new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
    });
}

export function createSseTransport(messagesEndpoint: string, res: import("http").ServerResponse): SSEServerTransport {
    return new SSEServerTransport(messagesEndpoint, res);
}
