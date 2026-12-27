"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"
import RecordTable from "./RecordTable"
import Chart from "../charts/Chart"
import Years from "../charts/Years"
import { DAY, HOUR, cut, fetchWeather, inWindow, timesFrom, windowAround } from "../charts/data"
import { LINE, NORMAL, SMOKE_DAY, barsOf, cellColor, topOf } from "../charts/look"
import { FIELDS, compass, formatNumber } from "../map/scales"
import { fetcher } from "../lib/fetcher"
import { RANGES } from "../lib/view"
import { addDays, daysBetween, hourName, shortDate, toTime } from "../lib/dates"

const WEEK = 7, YEAR = 365
const SYNC = "monitor-charts"
// `fit` leaves zero off the axis where it has no meaning
const WEATHER = {
    wind: FIELDS.wind,
    temp: { ...FIELDS.temp, fit: true },
    humidity: { ...FIELDS.humidity, high: 100 },
    mixing: FIELDS.mixing,
}
const AROUND = {
    fires_500km: FIELDS.fires_500km,
    fires_upwind: FIELDS.fires_upwind,
    fire_km: FIELDS.fire_km,
    ...WEATHER,
    chance: { ...FIELDS.chance, high: 100 },
}

function show(value, field) {
    const text = formatNumber(value, field)
    if (value == null || !field.unit) return text
    return field.unit == "%" ? `${text}%` : `${text} ${field.unit}`
}

function scaleOf(values, { high, fit }) {
    const known = values.filter((value) => value != null)
    if (!known.length) return { low: 0, high: high ?? 1 }
    const least = Math.min(...known), most = Math.max(...known)
    const room = Math.max((most - least) * 0.1, 1)
    return fit ? { low: least - room, high: most + room } : { low: 0, high: high ?? Math.max(most * 1.1, 1) }
}

function Key({ color, line, dash, children }) {
    return (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden="true" className={line ? "w-3.5 border-t-2" : "h-1 w-2.5"} style={line ? { borderColor: color, borderStyle: dash ? "dashed" : "solid" } : { background: color }} />{children}
        </span>
    )
}

// The chart under PM2.5. Its heading picks what it shows.
function Side({ shown, at, missing, selected, choice, onChoice, onPick }) {
    const { times, step, columns } = shown
    const choices = step == HOUR ? WEATHER : AROUND
    const field = choices[choice]
    const values = columns[choice]
    const direction = choice == "wind" && at != null && at < columns.pm25.length ? columns.wind_dir?.[at] : null
    const lines = React.useMemo(() => [{ values, color: LINE }], [values])
    const scale = React.useMemo(() => scaleOf(values, field), [values, field])
    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-6 items-center justify-between text-xs">
                <select aria-label="Second chart" className="-ml-1 h-6 rounded-sm bg-transparent px-0.5 font-medium text-white hover:bg-white/10 [field-sizing:content] [&>option]:bg-ground" value={choice} onChange={(e) => onChoice(e.target.value)}>
                    {Object.entries(choices).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                </select>
                {at != null && (
                    <span className="font-semibold tabular-nums">
                        {show(values[at], field)}{direction != null && ` ${compass(direction)}`}
                    </span>
                )}
            </div>
            <div className="relative min-h-0 flex-1">
                {missing && <p className="absolute inset-0 flex items-center justify-center text-xs text-dim">Not available</p>}
                <Chart times={times} step={step} lines={lines} low={scale.low} high={scale.high} selected={selected} sync={SYNC} name={field.label} onPick={onPick} />
            </div>
        </div>
    )
}

// A day uses the same week of readings and weather as the week view.
function hourlySeries(week, weather, history, weekStart, day) {
    const first = day ?? weekStart
    const skip = daysBetween(weekStart, first) * 24
    const count = day ? 24 : WEEK * 24
    const part = (values) => values.slice(skip, skip + count)
    const normals = history ? cut(history, first, count / 24).normal : null
    const columns = {
        pm25: week ? part(week.pm25) : Array(count).fill(null),
        normal: Array.from({ length: count }, (_, i) => normals?.[Math.floor(i / 24)] ?? null),
    }
    // Reserve space for the readings and weather while they load.
    if (!week || week.utc_offset != null) {
        for (const key of [...Object.keys(WEATHER), "wind_dir"]) {
            columns[key] = weather ? part(weather[key]) : Array(count).fill(null)
        }
    }
    return { first, step: HOUR, times: timesFrom(first, count, HOUR), columns }
}

function dailySeries(history, yearStart) {
    if (!history) return null
    const first = yearStart ?? history.first
    const columns = yearStart ? cut(history, first, YEAR) : history.columns
    const chance = columns.chance.map((value) => value == null ? null : value * 100)
    return { first, step: DAY, times: timesFrom(first, columns.pm25.length, DAY), columns: { ...columns, chance } }
}

function mainChart({ pm25, normal, predicted, smoke_day }, range) {
    // Over many years both lines would only cover the bars.
    const forecast = range != "all" && predicted?.some((value) => value != null)
    const lines = []
    if (range != "all") lines.push({ values: normal, color: NORMAL, dash: [4, 3], width: 1.25 })
    if (forecast) lines.push({ values: predicted, color: LINE, width: 1.25 })
    return {
        bars: barsOf(pm25), forecast, lines,
        high: topOf(pm25, ...lines.map((line) => line.values)),
        empty: pm25.every((value) => value == null),
        flags: smoke_day?.some((value) => value == 1) ? smoke_day.map((value) => value == 1 ? SMOKE_DAY : null) : undefined,
        colors: smoke_day ? pm25.map(cellColor) : null,
    }
}

function selection(range, date, hour) {
    const start = toTime(date) / 1000
    if (hour != null && (range == "day" || range == "week")) return [start + hour * HOUR, HOUR]
    if (range != "day") return [start, DAY]
}

// The charts of one monitor. `onHover` hands the panel the reading under the pointer, or null.
export default function MonitorCharts({ id, range, date, hour, latest, history, historyLoading, onView, onHover }) {
    const [at, setAt] = React.useState(null)  // the hour or day under the pointer
    const [table, setTable] = React.useState(false)
    const [around, setAround] = React.useState("fires_500km")
    const [weather, setWeather] = React.useState("wind")
    const hourly = range == "day" || range == "week"

    // The window stays put while the day moves inside it, so picking a day does not slide the chart away
    const [spans, setSpans] = React.useState({ week: windowAround(date, WEEK, latest), year: windowAround(date, YEAR, latest) })
    const next = {
        week: inWindow(date, spans.week, WEEK) ? spans.week : windowAround(date, WEEK, latest),
        year: inWindow(date, spans.year, YEAR) ? spans.year : windowAround(date, YEAR, latest),
    }
    if (next.week != spans.week || next.year != spans.year) setSpans(next)

    const { data: week, error } = useSWR(hourly ? `/api/hours/${id}?first=${next.week}` : null, fetcher, { revalidateOnFocus: false })
    const weatherKey = week?.utc_offset != null ? ["weather", next.week, WEEK * 24, week.latitude, week.longitude, week.utc_offset] : null
    const { data: weekWeather, error: weatherError } = useSWR(weatherKey, fetchWeather, { revalidateOnFocus: false, shouldRetryOnError: false })

    const day = range == "day" ? date : null
    const shown = React.useMemo(() => {
        if (hourly) return hourlySeries(week, weekWeather, history, next.week, day)
        return dailySeries(history, range == "year" ? next.year : null)
    }, [hourly, range, week, weekWeather, history, next.week, next.year, day])
    const main = React.useMemo(() => shown && mainChart(shown.columns, range), [shown, range])

    const dayAt = React.useCallback((i) => addDays(shown.first, hourly ? Math.floor(i / 24) : i), [shown, hourly])
    const onPick = React.useCallback((i) => {
        const picked = dayAt(i)
        onView({ date: picked, ...(hourly ? { hour: i % 24 } : {}) })
    }, [dayAt, hourly, onView])
    const onPoint = React.useCallback((i) => {
        setAt(i)
        if (i == null || !shown) return onHover(null)
        const label = shortDate(dayAt(i)) + (hourly ? `, ${hourName(i % 24)}` : "")
        onHover({ value: shown.columns.pm25[i], label })
    }, [dayAt, hourly, onHover, shown])

    const selected = selection(range, date, hour)
    const second = hourly ? weather : around
    const noHistory = !historyLoading && !history
    const waiting = hourly && !week
    const empty = !waiting && main?.empty
    const message = error != null ? "Could not load the readings."
        : noHistory && !hourly ? "This monitor has no daily history."
        : empty && table ? "No readings in this period."
        : null

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between border-t border-white/[0.12] py-1 pl-2 pr-1.5">
                <div role="group" aria-label="Range" className="flex">
                    {Object.entries(RANGES).map(([key, label]) => (
                        <button
                            key={key} type="button" aria-pressed={key == range} disabled={noHistory && key != "day" && key != "week"}
                            className="h-8 whitespace-nowrap rounded-sm px-2.5 text-[13px] font-medium text-white/80 hover:bg-white/10 disabled:opacity-40 aria-pressed:bg-white/[0.16] aria-pressed:text-white"
                            onClick={() => onView({ charts: key })}
                        >{label}</button>
                    ))}
                </div>
                <button type="button" className="icon-button aria-pressed:bg-white/[0.16]" aria-label="Show as a table" aria-pressed={table} onClick={() => setTable(!table)}><Icon name="table" className="size-4" /></button>
            </div>

            {message ? <p className="p-4">{message}</p>
                : !shown || (table && waiting) ? <p className="p-4 text-dim">Loading</p>
                : table ? <RecordTable first={shown.first} columns={shown.columns} hourly={hourly} date={date} hour={hour} onPick={onPick} />
                : (
                    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-2 pt-1">
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                            <div className="flex h-6 items-center justify-between text-xs">
                                <h3 className="font-medium">{FIELDS.pm25.label}</h3>
                                {range != "years" && (
                                    <span className="flex gap-4 text-dim">
                                        {range != "all" && <Key line dash color={NORMAL}>{FIELDS.normal.label}</Key>}
                                        {main.forecast && <Key line color={LINE}>{FIELDS.predicted.label}</Key>}
                                        {main.flags && <Key color={SMOKE_DAY}>Smoke day</Key>}
                                    </span>
                                )}
                            </div>
                            <div className="relative min-h-0 flex-1">
                                {empty && <p className="absolute inset-0 flex items-center justify-center text-xs text-dim">No readings</p>}
                                {range == "years"
                                    ? <Years first={shown.first} colors={main.colors} date={date} onHover={onPoint} onPick={onPick} />
                                    : <Chart
                                        times={shown.times} step={shown.step} bars={main.bars} lines={main.lines} flags={main.flags} high={main.high}
                                        selected={selected} sync={SYNC} name={FIELDS.pm25.label} onHover={onPoint} onPick={onPick}
                                    />}
                            </div>
                        </div>
                        {range != "years" && shown.columns[second] && (
                            <Side
                                shown={shown} at={at} selected={selected} onPick={onPick} missing={hourly && weatherError != null}
                                choice={second} onChoice={hourly ? setWeather : setAround}
                            />
                        )}
                    </div>
                )}
        </div>
    )
}
