import { google, type tasks_v1 } from "googleapis";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getValidToken } from "../services/token-service.js";

function getTasksClient(accessToken: string): tasks_v1.Tasks {
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    return google.tasks({ version: "v1", auth });
}

export function registerTaskTools(server: McpServer, apiKeyId: string): void {
    server.registerTool(
        "list_task_lists",
        {
            title: "List Task Lists",
            description: "List all Google Task Lists for the authenticated user",
            inputSchema: {},
            annotations: { readOnlyHint: true },
        },
        async () => {
            const token = await getValidToken(apiKeyId, "google");
            const tasksClient = getTasksClient(token.accessToken);

            const response = await tasksClient.tasklists.list();
            const taskLists = response.data.items ?? [];

            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            taskLists.map((tl) => ({
                                id: tl.id,
                                title: tl.title,
                                updated: tl.updated,
                            })),
                            null,
                            2,
                        ),
                    },
                ],
            };
        },
    );

    server.registerTool(
        "list_tasks",
        {
            title: "List Tasks",
            description: "List tasks in a Google Task List",
            inputSchema: {
                taskListId: z
                    .string()
                    .default("@default")
                    .describe("Task list ID (default: @default)"),
                showCompleted: z
                    .boolean()
                    .default(true)
                    .describe("Whether to include completed tasks"),
                showHidden: z
                    .boolean()
                    .default(false)
                    .describe("Whether to include hidden tasks"),
                dueMin: z
                    .string()
                    .optional()
                    .describe("Minimum due date (ISO 8601)"),
                dueMax: z
                    .string()
                    .optional()
                    .describe("Maximum due date (ISO 8601)"),
                maxResults: z
                    .number()
                    .int()
                    .positive()
                    .default(100)
                    .describe("Maximum number of tasks to return (default: 100)"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ taskListId, showCompleted, showHidden, dueMin, dueMax, maxResults }) => {
            const token = await getValidToken(apiKeyId, "google");
            const tasksClient = getTasksClient(token.accessToken);

            const response = await tasksClient.tasks.list({
                tasklist: taskListId,
                showCompleted,
                showHidden,
                dueMin,
                dueMax,
                maxResults,
            });

            const tasks = response.data.items ?? [];
            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            tasks.map((t) => ({
                                id: t.id,
                                title: t.title,
                                notes: t.notes,
                                status: t.status,
                                due: t.due,
                                completed: t.completed,
                                parent: t.parent,
                                position: t.position,
                                updated: t.updated,
                            })),
                            null,
                            2,
                        ),
                    },
                ],
            };
        },
    );

    server.registerTool(
        "get_task",
        {
            title: "Get Task",
            description: "Get a single Google Task by ID",
            inputSchema: {
                taskListId: z
                    .string()
                    .default("@default")
                    .describe("Task list ID (default: @default)"),
                taskId: z.string().describe("The task ID"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ taskListId, taskId }) => {
            const token = await getValidToken(apiKeyId, "google");
            const tasksClient = getTasksClient(token.accessToken);

            const response = await tasksClient.tasks.get({
                tasklist: taskListId,
                task: taskId,
            });

            const t = response.data;
            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            {
                                id: t.id,
                                title: t.title,
                                notes: t.notes,
                                status: t.status,
                                due: t.due,
                                completed: t.completed,
                                parent: t.parent,
                                position: t.position,
                                updated: t.updated,
                                links: t.links,
                            },
                            null,
                            2,
                        ),
                    },
                ],
            };
        },
    );
}
