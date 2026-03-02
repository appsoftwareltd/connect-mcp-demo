import { google, type calendar_v3 } from "googleapis";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getValidToken } from "../services/token-service.js";

function getCalendarClient(accessToken: string): calendar_v3.Calendar {
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    return google.calendar({ version: "v3", auth });
}

export function registerCalendarTools(server: McpServer, apiKeyId: string): void {
    server.registerTool(
        "list_calendars",
        {
            title: "List Calendars",
            description: "List all Google Calendars for the authenticated user",
            inputSchema: {},
            annotations: { readOnlyHint: true },
        },
        async () => {
            const token = await getValidToken(apiKeyId, "google");
            const calendar = getCalendarClient(token.accessToken);

            const response = await calendar.calendarList.list();
            const calendars = response.data.items ?? [];

            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            calendars.map((c) => ({
                                id: c.id,
                                summary: c.summary,
                                description: c.description,
                                primary: c.primary,
                                timeZone: c.timeZone,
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
        "list_calendar_events",
        {
            title: "List Calendar Events",
            description: "List events from a Google Calendar within a time range",
            inputSchema: {
                calendarId: z
                    .string()
                    .default("primary")
                    .describe("Calendar ID (default: primary)"),
                timeMin: z
                    .string()
                    .optional()
                    .describe("Start of time range (ISO 8601)"),
                timeMax: z
                    .string()
                    .optional()
                    .describe("End of time range (ISO 8601)"),
                maxResults: z
                    .number()
                    .int()
                    .positive()
                    .default(25)
                    .describe("Maximum number of events to return (default: 25)"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ calendarId, timeMin, timeMax, maxResults }) => {
            const token = await getValidToken(apiKeyId, "google");
            const calendar = getCalendarClient(token.accessToken);

            const response = await calendar.events.list({
                calendarId,
                timeMin,
                timeMax,
                maxResults,
                singleEvents: true,
                orderBy: "startTime",
            });

            const events = response.data.items ?? [];
            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            events.map((e) => ({
                                id: e.id,
                                summary: e.summary,
                                description: e.description,
                                start: e.start,
                                end: e.end,
                                location: e.location,
                                status: e.status,
                                htmlLink: e.htmlLink,
                                attendees: e.attendees?.map((a) => ({
                                    email: a.email,
                                    displayName: a.displayName,
                                    responseStatus: a.responseStatus,
                                })),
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
        "get_calendar_event",
        {
            title: "Get Calendar Event",
            description: "Get a single Google Calendar event by ID",
            inputSchema: {
                calendarId: z
                    .string()
                    .default("primary")
                    .describe("Calendar ID (default: primary)"),
                eventId: z.string().describe("The event ID"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ calendarId, eventId }) => {
            const token = await getValidToken(apiKeyId, "google");
            const calendar = getCalendarClient(token.accessToken);

            const response = await calendar.events.get({ calendarId, eventId });
            const e = response.data;

            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            {
                                id: e.id,
                                summary: e.summary,
                                description: e.description,
                                start: e.start,
                                end: e.end,
                                location: e.location,
                                status: e.status,
                                htmlLink: e.htmlLink,
                                organizer: e.organizer,
                                attendees: e.attendees?.map((a) => ({
                                    email: a.email,
                                    displayName: a.displayName,
                                    responseStatus: a.responseStatus,
                                })),
                                recurrence: e.recurrence,
                                recurringEventId: e.recurringEventId,
                            },
                            null,
                            2,
                        ),
                    },
                ],
            };
        },
    );

    server.registerTool(
        "search_calendar_events",
        {
            title: "Search Calendar Events",
            description: "Search Google Calendar events by query string",
            inputSchema: {
                calendarId: z
                    .string()
                    .default("primary")
                    .describe("Calendar ID (default: primary)"),
                query: z.string().describe("Free-text search query"),
                timeMin: z
                    .string()
                    .optional()
                    .describe("Start of time range (ISO 8601)"),
                timeMax: z
                    .string()
                    .optional()
                    .describe("End of time range (ISO 8601)"),
                maxResults: z
                    .number()
                    .int()
                    .positive()
                    .default(25)
                    .describe("Maximum number of events to return (default: 25)"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ calendarId, query, timeMin, timeMax, maxResults }) => {
            const token = await getValidToken(apiKeyId, "google");
            const calendar = getCalendarClient(token.accessToken);

            const response = await calendar.events.list({
                calendarId,
                q: query,
                timeMin,
                timeMax,
                maxResults,
                singleEvents: true,
                orderBy: "startTime",
            });

            const events = response.data.items ?? [];
            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            events.map((e) => ({
                                id: e.id,
                                summary: e.summary,
                                description: e.description,
                                start: e.start,
                                end: e.end,
                                location: e.location,
                                status: e.status,
                            })),
                            null,
                            2,
                        ),
                    },
                ],
            };
        },
    );
}
