import { loadFile } from "@/app/lib/days"

// How smoky every day since 2010 was, and the last day there is
export async function GET() {
    const [index, timeline] = await Promise.all([loadFile("index.json"), loadFile("timeline.json")])
    return Response.json({ ...timeline, latest: index.latest, updated: index.updated })
}
