import { readFile } from "node:fs/promises";
import { appConfigSchema, type AppConfig } from "./schema.js";

let appConfig: AppConfig | null = null;

export async function loadAppConfig(configPath: string): Promise<AppConfig> {
    if (appConfig) return appConfig;

    let rawContent: string;
    try {
        rawContent = await readFile(configPath, "utf-8");
    } catch (err) {
        throw new Error(
            `Failed to read config file at '${configPath}': ${err instanceof Error ? err.message : String(err)}`,
        );
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(rawContent);
    } catch {
        throw new Error(`Config file at '${configPath}' is not valid JSON`);
    }

    const result = appConfigSchema.safeParse(parsed);
    if (!result.success) {
        const errors = result.error.issues
            .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
            .join("\n");
        throw new Error(`Invalid config file:\n${errors}`);
    }

    // Validate uniqueness constraints
    const apiKeyIds = new Set<string>();
    for (const apiKey of result.data.apiKeys) {
        if (apiKeyIds.has(apiKey.id)) {
            throw new Error(`Duplicate API key ID: ${apiKey.id}`);
        }
        apiKeyIds.add(apiKey.id);
    }

    appConfig = result.data;
    return appConfig;
}

export function getAppConfig(): AppConfig {
    if (!appConfig) {
        throw new Error("App config not loaded. Call loadAppConfig() first.");
    }
    return appConfig;
}
