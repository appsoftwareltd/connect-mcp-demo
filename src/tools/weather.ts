import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getAppConfig } from "../config/index.js";

const WEATHER_API_BASE = "https://weather.googleapis.com/v1";
const GEOCODING_API_BASE = "https://maps.googleapis.com/maps/api/geocode/json";

interface GeocodingResult {
    results: Array<{
        geometry: {
            location: {
                lat: number;
                lng: number;
            };
        };
        formatted_address: string;
    }>;
    status: string;
}

function getGoogleApiKey(): string {
    const config = getAppConfig();
    const apiKey = config.providers.google?.apiKey;
    if (!apiKey) {
        throw new Error("No Google API key configured in server providers");
    }
    return apiKey;
}

async function geocodeLocation(
    location: string,
    apiKey: string,
): Promise<{ lat: number; lng: number; formattedAddress: string }> {
    const url = `${GEOCODING_API_BASE}?address=${encodeURIComponent(location)}&key=${apiKey}`;
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Geocoding API error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as GeocodingResult;

    if (data.status !== "OK" || !data.results[0]) {
        throw new Error(`Geocoding failed for '${location}': ${data.status}`);
    }

    return {
        lat: data.results[0].geometry.location.lat,
        lng: data.results[0].geometry.location.lng,
        formattedAddress: data.results[0].formatted_address,
    };
}

export function registerWeatherTools(server: McpServer): void {
    server.registerTool(
        "get_weather",
        {
            title: "Get Weather",
            description:
                "Get current weather conditions for a location (postcode, city name, or address)",
            inputSchema: {
                location: z
                    .string()
                    .describe("Location string — postcode, city name, or full address"),
            },
            annotations: { readOnlyHint: true },
        },
        async ({ location }) => {
            const apiKey = getGoogleApiKey();

            // Step 1: Geocode the location
            const geo = await geocodeLocation(location, apiKey);

            // Step 2: Get weather data
            const weatherUrl =
                `${WEATHER_API_BASE}/currentConditions:lookup` +
                `?key=${apiKey}` +
                `&location.latitude=${geo.lat}` +
                `&location.longitude=${geo.lng}`;

            const weatherResponse = await fetch(weatherUrl);
            if (!weatherResponse.ok) {
                throw new Error(
                    `Weather API error: ${weatherResponse.status} ${weatherResponse.statusText}`,
                );
            }

            const weatherData = (await weatherResponse.json()) as Record<string, unknown>;

            return {
                content: [
                    {
                        type: "text" as const,
                        text: JSON.stringify(
                            {
                                location: geo.formattedAddress,
                                coordinates: { latitude: geo.lat, longitude: geo.lng },
                                conditions: weatherData,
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
