import { loadHistory } from "@/app/lib/days"

// Every day of one monitor since 2018: readings, smoke, fires, weather and past forecasts
export async function GET(req, { params }) {
    if (!/^[\w-]+(\.[\w-]+)*$/.test(params.id)) return Response.json({ error: "Unknown monitor" }, { status: 400 })
    const history = await loadHistory(params.id)
    return Response.json(history, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } })
}
