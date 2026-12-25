import { addDays, daysBetween, toDate, toTime } from "../lib/dates.js"

export const HOUR = 3600, DAY = 86400  // seconds, the unit of every chart's x axis
const WEATHER = { wind: "wind_speed_10m", wind_dir: "wind_direction_10m", temp: "temperature_2m", humidity: "relative_humidity_2m", mixing: "boundary_layer_height" }

// The stretch of days a chart shows. The day sits in the middle until the data runs out.
export function windowAround(date, days, latest) {
    const last = addDays(date, Math.floor(days / 2))
    return addDays(last < latest ? last : latest, 1 - days)
}

export const inWindow = (date, first, days) => date >= first && daysBetween(first, date) < days

// Cuts `count` days starting at `first` out of a history. Days it does not reach are null.
export function cut(history, first, count) {
    const shift = daysBetween(history.first, first)
    return Object.fromEntries(Object.entries(history.columns).map(([name, values]) => [name, Array.from({ length: count }, (_, i) => values[shift + i] ?? null)]))
}

export const timesFrom = (first, count, step) => Array.from({ length: count }, (_, i) => toTime(first) / 1000 + i * step)

// Weather at a monitor right now, for the latest day. The same model the update job uses, so the panel and the map agree
export async function fetchNow([, latitude, longitude]) {
    const params = new URLSearchParams({ latitude: latitude.toFixed(4), longitude: longitude.toFixed(4), current: Object.values(WEATHER).join(), models: "gfs_global", wind_speed_unit: "ms" })
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`)
    if (!res.ok) throw new Error(`Weather returned ${res.status}`)
    const { current } = await res.json()
    return Object.fromEntries(Object.entries(WEATHER).map(([name, key]) => [name, current[key]]))
}

// Hourly weather from Open-Meteo for the same hours as the readings. The visitor's browser asks for it directly.
export async function fetchWeather([, first, count, latitude, longitude, offset]) {
    const start = toTime(first) - offset * 3600000
    const today = toDate(Date.now())
    const last = toDate(start + (count - 1) * 3600000)
    const params = new URLSearchParams({
        latitude: latitude.toFixed(2), longitude: longitude.toFixed(2), start_date: toDate(start), end_date: last < today ? last : today,
        hourly: Object.values(WEATHER).join(), wind_speed_unit: "ms", timezone: "UTC", timeformat: "unixtime",
    })
    const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`)
    if (!res.ok) throw new Error(`Weather returned ${res.status}`)
    const { hourly } = await res.json()
    const skip = Math.ceil((start / 1000 - hourly.time[0]) / HOUR)
    const now = Date.now() / 1000
    return Object.fromEntries(Object.entries(WEATHER).map(([name, key]) => [name, Array.from({ length: count }, (_, i) => hourly.time[skip + i] <= now ? hourly[key][skip + i] : null)]))
}
