import { fetcher } from "./fetcher.js"
import { addDays, daysBetween } from "./dates.js"

const AT_ONCE = 4  // days or weeks fetched side by side
const pad = (number) => String(number).padStart(2, "0")

// Column name in the file, and where its value comes from
const AROUND = [
    ["pm25_normal", "normal"], ["pm25_forecast", "predicted"], ["smoke_chance", "chance"], ["smoke_overhead", "smoke"], ["smoke_day", "smoke_day"],
    ["nearest_fire_km", "fire_km"], ["fires_100km", "fires_100km"], ["fires_500km", "fires_500km"], ["fires_upwind", "fires_upwind"],
    ["wind_m_s", "wind"], ["wind_from_deg", "wind_dir"], ["temperature_c", "temp"], ["humidity_pct", "humidity"], ["mixing_height_m", "mixing"],
]
const MONITOR = [["monitor_id", "id"], ["name", "name"], ["state", "state"], ["latitude", "latitude"], ["longitude", "longitude"]]
const READINGS = [["pm25_mean", "mean"], ["pm25_max", "max"], ["pm25_min", "min"], ["hours_reported", "hours"]]
const HOURS = Array.from({ length: 24 }, (_, i) => i)

const line = (cells) => cells.map((cell) => {
    const text = String(cell ?? "")
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}).join(",") + "\n"

// Runs `load` on every item, a few at a time, and keeps the results in order
async function inOrder(items, load, onProgress) {
    const results = []
    let next = 0, done = 0
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while (next < items.length) {
            const i = next++
            results[i] = await load(items[i])
            onProgress(++done / items.length)
        }
    }))
    return results
}

// Every monitor, one row per monitor and day. Returns the pieces of the file and how many rows they hold.
export async function everyMonitor({ first, last, hourly, signal, onProgress }) {
    const columns = [...MONITOR, ...READINGS, ...AROUND]
    const days = Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDays(first, i))
    let rows = 0
    const parts = await inOrder(days, async (day) => {
        const { monitors, weather_at } = await fetcher(`/api/day/${day}?only=monitors`, { signal })
        // Every other row holds daily means, so leave out weather from a single moment
        const known = weather_at ? columns.map(([name, key]) => AROUND.some(([other]) => other == name) ? null : key) : columns.map(([, key]) => key)
        rows += monitors.length
        return monitors.map((monitor) => line([day, ...known.map((key) => monitor[key]), ...(hourly ? monitor.hourly : [])])).join("")
    }, onProgress)
    return { rows, parts: [line(["date", ...columns.map(([name]) => name), ...(hourly ? HOURS.map((hour) => `pm25_${pad(hour)}h`) : [])]), ...parts] }
}

// One monitor, one row per day or per hour
export async function oneMonitor({ monitor, first, last, hourly, signal, onProgress }) {
    const about = MONITOR.map(([, key]) => monitor[key])
    if (hourly) {
        const weeks = Array.from({ length: Math.ceil((daysBetween(first, last) + 1) / 7) }, (_, i) => addDays(first, i * 7))
        let rows = 0
        const parts = await inOrder(weeks, async (week) => {
            const { pm25 } = await fetcher(`/api/hours/${monitor.id}?first=${week}`, { signal })
            return pm25.map((value, i) => {
                const day = addDays(week, Math.floor(i / 24))
                if (value == null || day > last) return ""
                rows++
                return line([day, i % 24, ...about, value])
            }).join("")
        }, onProgress)
        return { rows, parts: [line(["date", "hour", ...MONITOR.map(([name]) => name), "pm25"]), ...parts] }
    }

    const history = await fetcher(`/api/history/${monitor.id}`, { signal })
    const columns = [["pm25_mean", "pm25"], ["pm25_max", "max"], ...AROUND]
    const lines = (history?.columns.pm25 ?? []).flatMap((value, i) => {
        const day = addDays(history.first, i)
        return value == null || day < first || day > last ? [] : [line([day, ...about, ...columns.map(([, key]) => history.columns[key][i])])]
    })
    onProgress(1)
    return { rows: lines.length, parts: [line(["date", ...MONITOR.map(([name]) => name), ...columns.map(([name]) => name)]), ...lines] }
}

export function save(parts, name) {
    const url = URL.createObjectURL(new Blob(parts, { type: "text/csv" }))
    Object.assign(document.createElement("a"), { href: url, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
}
