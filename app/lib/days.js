import { readFile } from 'fs/promises'
import path from 'path'
import { parse } from 'csv-parse/sync'
import { addDays, daysBetween } from './dates'

const DATA_URL = process.env.DATA_URL ?? "https://raw.githubusercontent.com/AlexZXu/smoke-aware-data/data"
// AirFire has only a few WRCC monitors before 2014, fewer than the summaries saved in sample_data
const LAST_WRCC_DAY = "2013-12-31"

// Column order of the WRCC summaries, after the date
const WRCC_TEXT = { 1: "name", 21: "LastObv", 22: "qcReportLink" }
const WRCC_NUMBERS = {
    2: "latitude", 3: "longitude", 5: "ConcentrationMean", 6: "ConcentrationMax", 7: "ConcentrationMin",
    8: "WindAvg", 9: "WindDir", 10: "TempMean", 11: "TempMax", 12: "TempMin",
    13: "HumidityMean", 14: "HumidityMax", 15: "HumidityMin", 16: "BaroPress",
    17: "VoltageMean", 18: "VoltageMax", 19: "VoltageMin", 20: "AirFlowMean",
}
const FIRST_HOUR = 23

// Returns { rows, updated, sources }. rows is empty when there is nothing for that day.
export async function loadDay(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day))
    if (isNaN(date) || date.getUTCDate() != day) {
        return { rows: [] }
    }

    const key = date.toISOString().slice(0, 10)
    return key <= LAST_WRCC_DAY ? loadWrccDay(key) : loadAirfireDay(key)
}

// What the map draws besides monitors: { plumes, fires, incidents, updated, sources }.
// null when there is no file for that day. Each of the three is null until its source has the day.
export async function loadSmoke(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day))
    if (isNaN(date) || date.getUTCDate() != day) {
        return null
    }

    const key = date.toISOString().slice(0, 10)
    const res = await fetch(`${DATA_URL}/smoke/${key.slice(0, 4)}/${key}.json`, { next: { revalidate: 900 } })
    if (res.status == 404) {
        return null
    }
    if (!res.ok) {
        throw new Error(`smoke for ${key} returned ${res.status}`)
    }
    return res.json()
}

async function loadAirfireDay(key) {
    const res = await fetch(`${DATA_URL}/days/${key.slice(0, 4)}/${key}.json`, { next: { revalidate: 900 } })
    if (res.status == 404) {
        return { rows: [] }
    }
    if (!res.ok) {
        throw new Error(`data for ${key} returned ${res.status}`)
    }

    const data = await res.json()
    const rows = data.monitors.map((m) => ({
        stationId: m.id,
        name: m.name,
        state: m.state,
        latitude: m.latitude,
        longitude: m.longitude,
        ConcentrationMean: m.mean,
        ConcentrationMax: m.max,
        ConcentrationMin: m.min,
        hours: m.hours,
        qcReportLink: "",
        hourly: m.hourly,
    }))
    return { rows, updated: data.updated, sources: data.sources }
}

async function loadWrccDay(key) {
    const file = `smoke_summary_${key.slice(2).replaceAll("-", "_")}.csv`
    let text
    try {
        text = await readFile(path.join(process.cwd(), "app/lib/sample_data", file), "latin1")
    }
    catch (err) {
        if (err.code == "ENOENT") return { rows: [] }
        throw err
    }

    const lines = parse(text, { relax_column_count: true }).slice(2)
    const rows = lines.filter((line) => line.length > FIRST_HOUR).map((line) => {
        const row = {}
        for (const i in WRCC_TEXT) {
            row[WRCC_TEXT[i]] = line[i] == "-9999" ? "" : line[i]
        }
        for (const i in WRCC_NUMBERS) {
            row[WRCC_NUMBERS[i]] = toNumber(line[i]) ?? ""
        }
        row.stationId = line[4].substring(line[4].indexOf("?id") + 3, line[4].indexOf("+"))
        row.hourly = line.slice(FIRST_HOUR, FIRST_HOUR + 24).map(toNumber)
        return row
    })
    return { rows }
}

function toNumber(text) {
    const value = parseFloat(text)
    return isNaN(value) || value == -9999 ? null : value
}

// A published file, or null when it does not exist
export async function loadFile(name) {
    const res = await fetch(`${DATA_URL}/${name}`, { next: { revalidate: 900 } })
    if (res.status == 404) return null
    if (!res.ok) throw new Error(`${name} returned ${res.status}`)
    return res.json()
}

// Every monitor of one day with its readings and, from 2018 on, the weather, fires and labels around it.
// key is YYYY-MM-DD.
export async function loadMonitors(key) {
    const year = key.slice(0, 4)
    if (key <= LAST_WRCC_DAY) {
        const { rows } = await loadWrccDay(key)
        return { date: key, monitors: rows.map(fromWrcc) }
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
    return { date: key, updated: day?.updated, sources: day?.sources, monitors }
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

const known = (value) => value === "" ? null : value

function fromWrcc(row) {
    return {
        id: row.stationId, name: row.name, state: "", latitude: row.latitude, longitude: row.longitude,
        feed: "wrcc", temporary: true,
        mean: known(row.ConcentrationMean), max: known(row.ConcentrationMax), min: known(row.ConcentrationMin),
        hours: row.hourly.filter((value) => value != null).length, hourly: row.hourly,
        wind: known(row.WindAvg), wind_dir: known(row.WindDir), temp: known(row.TempMean), humidity: known(row.HumidityMean),
    }
}
