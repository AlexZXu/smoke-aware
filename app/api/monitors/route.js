import { loadFile } from "@/app/lib/days"

// Loaded on request. Built ahead of time, one failed download would stop the deployment.
export const dynamic = "force-dynamic"

// Every monitor that has a history, for the search box. Empty until the file is published.
export async function GET() {
    const data = await loadFile("monitors.json")
    const response = (data?.monitors ?? []).map((row) => Object.fromEntries(data.columns.map((name, i) => [name, row[i]])))
    return Response.json(response, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } })
}
