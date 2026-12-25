const pad = (text) => String(text).padStart(2, "0")

// Old links to a monitor's page, /smoke/<id>?year=2023&month=6&day=7
export async function GET(req, { params }) {
    const old = new URL(req.url).searchParams
    const next = new URLSearchParams({ monitor: params.stationId })
    if (old.has("year") && old.has("month") && old.has("day")) next.set("date", `${old.get("year")}-${pad(old.get("month"))}-${pad(old.get("day"))}`)
    return new Response(null, { status: 308, headers: { Location: `/?${next}` } })
}
