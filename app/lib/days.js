import { existsSync } from 'fs'
import { readFile } from 'fs/promises'
import path from 'path'
import { parse } from 'csv-parse/sync'
import { addDays, daysBetween } from './dates.js'

const DATA_URL = process.env.DATA_URL ?? "https://raw.githubusercontent.com/AlexZXu/smoke-aware-data/data"
// The optional local WRCC archive has more early monitors than the published daily files.
const WRCC_DIR = path.join(process.cwd(), "app/lib/sample_data")
const HAS_WRCC = existsSync(WRCC_DIR)
const LAST_WRCC_DAY = "2013-12-31"

const WRCC_FIRST_HOUR = 23

// What the map draws besides monitors: { plumes, fires, incidents, updated, sources }.
// null when there is no file for that day. Each of the three is null until its source has the day.
export async function loadSmoke(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day))
    if (isNaN(date) || date.getUTCDate() != day) {
        return null
    }

    const key = date.toISOString().slice(0, 10)
    return loadFile(`smoke/${key.slice(0, 4)}/${key}.json`, `smoke for ${key}`)
}

async function loadWrccDay(key) {
    const file = `smoke_summary_${key.slice(2).replaceAll("-", "_")}.csv`
    let text
    try {
        text = await readFile(path.join(WRCC_DIR, file), "latin1")
    }
    catch (err) {
        if (err.code == "ENOENT") return []
        throw err
    }

    const lines = parse(text, { relax_column_count: true }).slice(2)
    return lines.filter((line) => line.length > WRCC_FIRST_HOUR).map(fromWrcc)
}

function fromWrcc(line) {
    const link = line[4]
    const hourly = line.slice(WRCC_FIRST_HOUR, WRCC_FIRST_HOUR + 24).map(toNumber)
    return {
        id: link.substring(link.indexOf("?id") + 3, link.indexOf("+")),
        name: line[1] == "-9999" ? "" : line[1], state: "",
        latitude: toNumber(line[2]) ?? "", longitude: toNumber(line[3]) ?? "",
        feed: "wrcc", temporary: true,
        mean: toNumber(line[5]), max: toNumber(line[6]), min: toNumber(line[7]),
        hours: hourly.filter((value) => value != null).length, hourly,
        wind: toNumber(line[8]), wind_dir: toNumber(line[9]),
        temp: toNumber(line[10]), humidity: toNumber(line[13]),
    }
}

function toNumber(text) {
    const value = parseFloat(text)
    return isNaN(value) || value == -9999 ? null : value
}

// A published file, or null when it does not exist
export async function loadFile(name, description = name) {
    const res = await fetch(`${DATA_URL}/${name}`, { next: { revalidate: 900 } })
    if (res.status == 404) return null
    if (!res.ok) throw new Error(`${description} returned ${res.status}`)
    return res.json()
}

// Every monitor of one day with its readings and, from 2018 on, the weather, fires and labels around it.
// key is YYYY-MM-DD.
export async function loadMonitors(key) {
    const year = key.slice(0, 4)
    if (key <= LAST_WRCC_DAY) {
        const monitors = HAS_WRCC ? await loadWrccDay(key) : (await loadFile(`days/${year}/${key}.json`))?.monitors ?? []
        return { date: key, monitors }
    }

    const [day, conditions] = await Promise.all([
        loadFile(`days/${year}/${key}.json`),
        loadFile(`conditions/${year}/${key}.json`),
    ])
    const monitors = (day?.monitors ?? []).map((monitor) => {
        const values = conditions?.monitors[monitor.id]
        const around = values && Object.fromEntries(conditions.columns.map((name, i) => [name, values[i]]))
        return { ...monitor, ...around }
    })
    // Only the day in progress has a time here. Its weather is from that moment, not the day's mean.
    return { date: key, updated: day?.updated, weather_at: conditions?.updated, sources: day?.sources, monitors }
}

// One monitor's days since 2018 as { first, columns }, where every column holds one value per calendar day.
// null for a monitor without a history.
export async function loadHistory(id) {
    // The current year has its own file, so the daily job rewrites only small ones
    const files = (await Promise.all([loadFile(`history/${id}.json`), loadFile(`history-now/${id}.json`)])).filter(Boolean)
    if (!files.length) return null

    const { first } = files[0]
    const length = daysBetween(first, files.at(-1).first) + files.at(-1).day.at(-1) + 1
    const columns = {}
    for (const { first: start, day, ...values } of files) {
        const shift = daysBetween(first, start)
        for (const name in values) {
            columns[name] ??= Array(length).fill(null)
            day.forEach((offset, i) => { columns[name][shift + offset] = values[name][i] })
        }
    }
    return { id, first, columns }
}

// One monitor's hourly PM2.5 over some days in a row, 24 values a day. `utc_offset` is its standard time in hours.
export async function loadHours(id, first, count) {
    const days = await Promise.all(Array.from({ length: count }, async (_, i) => {
        const key = addDays(first, i)
        const { monitors } = key <= LAST_WRCC_DAY ? await loadMonitors(key) : await loadFile(`days/${key.slice(0, 4)}/${key}.json`) ?? {}
        return monitors?.find((monitor) => monitor.id == id)
    }))
    const monitor = days.find(Boolean)
    return {
        id, first, latitude: monitor?.latitude, longitude: monitor?.longitude,
        utc_offset: monitor?.timezone ? standardOffset(monitor.timezone, first.slice(0, 4)) : null,
        pm25: days.flatMap((day) => day?.hourly ?? Array(24).fill(null)),
    }
}

// The readings use standard time all year, which is the smaller of the winter and summer offsets
function standardOffset(timezone, year) {
    const offsets = [`${year}-01-01T12:00:00Z`, `${year}-07-01T12:00:00Z`].map((text) => {
        const time = new Date(text)
        const local = new Date(`${time.toLocaleString("sv-SE", { timeZone: timezone }).replace(" ", "T")}Z`)
        return (local - time) / 3600000
    })
    return Math.min(...offsets)
}
