import { z } from "zod";

// Server-level Google provider — shared API key + OAuth app credentials
// oauthClientId/oauthClientSecret are optional here; validated at point-of-use (OAuth endpoints)
const googleProviderSchema = z.object({
    apiKey: z.string().min(1, "Google API key is required"),
    oauthClientId: z.string().optional(),
    oauthClientSecret: z.string().optional(),
});

const notionProviderSchema = z.object({
    apiKey: z.string().min(1, "Notion API key is required"),
});

// Server-level providers shared across all users
const providersSchema = z
    .object({
        google: googleProviderSchema.optional(),
        notion: notionProviderSchema.optional(),
    })
    .refine((p) => Object.keys(p).length > 0, {
        message: "At least one provider must be configured",
    });

const apiKeySchema = z.object({
    id: z.string().uuid("API key id must be a valid UUID"),
    name: z.string().min(1, "API key name is required"),
    secret: z.string().min(1, "API key secret is required"),
});

export const appConfigSchema = z.object({
    providers: providersSchema,
    apiKeys: z.array(apiKeySchema).min(1, "At least one API key is required"),
});

export type AppConfig = z.infer<typeof appConfigSchema>;
export type ApiKey = z.infer<typeof apiKeySchema>;
export type GoogleProvider = z.infer<typeof googleProviderSchema>;
