import { loadDay } from "@/app/lib/days"

export async function GET(req, { params }) {
    const searchParams = req.nextUrl.searchParams
    const year = Number(searchParams.get("year"));
    const month = Number(searchParams.get("month"));
    const day = Number(searchParams.get("day"));

    const { rows } = await loadDay(year, month, day)
    const station = rows.find((row) => row.stationId == params.stationId)
    return Response.json({ response: station ?? { error: "No data for this date" } })
}
