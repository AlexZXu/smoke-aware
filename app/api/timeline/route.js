import { loadFile } from "@/app/lib/days"

// Loaded on request. Built ahead of time, one failed download would stop the deployment.
export const dynamic = "force-dynamic"

// How smoky every day since 2010 was, and the last day there is
export async function GET() {
    const [index, timeline] = await Promise.all([loadFile("index.json"), loadFile("timeline.json")])
    return Response.json({ ...timeline, latest: index.latest, updated: index.updated }, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } })
}
