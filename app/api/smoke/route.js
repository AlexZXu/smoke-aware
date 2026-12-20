import { loadSmoke } from "@/app/lib/days"

// Smoke outlines, fire detections and named fires for one day
export async function GET(req) {
    const searchParams = req.nextUrl.searchParams

    const year = Number(searchParams.get('year'))
    const month = Number(searchParams.get('month'))
    const day = Number(searchParams.get('day'))

    const response = await loadSmoke(year, month, day)
    return Response.json({ response })
}
