import { loadHours } from "@/app/lib/days"
import { isDate } from "@/app/lib/dates"

const DAYS = 7

// A week of one monitor's hourly PM2.5, starting on ?first=YYYY-MM-DD
export async function GET(req, { params }) {
    const first = new URL(req.url).searchParams.get("first")
    if (!isDate(first)) return Response.json({ error: "Dates look like 2023-06-07" }, { status: 400 })
    const hours = await loadHours(params.id, first, DAYS)
    return Response.json(hours, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } })
}
