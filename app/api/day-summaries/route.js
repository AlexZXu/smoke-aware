import { loadDay } from "@/app/lib/days"

// ?hourly=1 adds the 24 hourly readings to every station
export async function GET(req) {
    const searchParams = req.nextUrl.searchParams

    const year = Number(searchParams.get('year'))
    const month = Number(searchParams.get('month'))
    const day = Number(searchParams.get('day'))

    if (Date.UTC(year, month - 1, day) > Date.now()) {
        return Response.json({ response: "In future" })
    }

    const { rows, updated, sources } = await loadDay(year, month, day)
    const response = searchParams.get('hourly') ? rows : rows.map(({ hourly, ...row }) => row)
    return Response.json({ response, updated, sources })
}
