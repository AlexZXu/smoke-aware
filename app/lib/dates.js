// Days are YYYY-MM-DD strings everywhere. These only ever do calendar arithmetic, in UTC.
export const FIRST_DAY = "2010-01-01"
export const hourName = (hour) => `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`

const DAY = 86400000

export const toTime = (date) => Date.parse(`${date}T00:00:00Z`)
export const toDate = (time) => new Date(time).toISOString().slice(0, 10)
export const addDays = (date, days) => toDate(toTime(date) + days * DAY)
export const daysBetween = (first, last) => Math.round((toTime(last) - toTime(first)) / DAY)
export const isDate = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text ?? "") && !isNaN(toTime(text)) && toDate(toTime(text)) == text

// The last day with weather, fires and smoke labels as well as readings. The timeline ends there; `latest` is still filling in.
export function lastFullDay({ first, monitors, latest }) {
    if (!monitors?.length) return latest
    const last = addDays(first, monitors.length - 1)
    return last < latest ? last : latest
}

export function longDate(date) {
    return new Date(toTime(date)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" })
}

export function shortDate(date) {
    return new Date(toTime(date)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
}
