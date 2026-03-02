import { z } from "zod";

const envSchema = z.object({
    DATABASE_URL: z.string().url("DATABASE_URL must be a valid connection string"),
    PORT: z.coerce.number().int().positive().default(3000),
    CONFIG_PATH: z.string().default("config.json"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    OPENOBSERVE_URL: z
        .string()
        .url()
        .optional()
        .describe("OpenObserve JSON ingestion endpoint (e.g. http://localhost:5080/api/default/connect-mcp/_json)"),
    OPENOBSERVE_AUTH: z
        .string()
        .optional()
        .describe("OpenObserve Authorization header value (e.g. Basic <base-64-encoded-credentials>)"),
    OAUTH_REDIRECT_BASE_URL: z
        .string()
        .url()
        .default("http://localhost:3000")
        .describe("Base URL for OAuth redirect callbacks"),
});

export type EnvConfig = z.infer<typeof envSchema>;

let envConfig: EnvConfig | null = null;

export function loadEnvConfig(): EnvConfig {
    if (envConfig) return envConfig;

    const result = envSchema.safeParse(process.env);
    if (!result.success) {
        const errors = result.error.issues
            .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
            .join("\n");
        throw new Error(`Invalid environment configuration:\n${errors}`);
    }

    envConfig = result.data;
    return envConfig;
}
