import { loadMonitors, loadSmoke } from "@/app/lib/days"

// Everything the map draws for one day. ?only=monitors leaves out the smoke and fires.
export async function GET(req, { params }) {
    const { date } = params
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) {
        return Response.json({ error: "Dates look like 2023-06-07" }, { status: 400 })
    }

    const [year, month, day] = date.split("-").map(Number)
    const only = new URL(req.url).searchParams.get("only") == "monitors"
    const [monitors, smoke] = await Promise.all([loadMonitors(date), only ? null : loadSmoke(year, month, day)])
    return Response.json({ ...monitors, smoke }, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } })
}
