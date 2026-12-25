"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"
import RecordTable from "./RecordTable"
import Chart from "../charts/Chart"
import Years from "../charts/Years"
import { DAY, HOUR, cut, fetchWeather, inWindow, timesFrom, windowAround } from "../charts/data"
import { LINE, NORMAL, SMOKE_DAY, barsOf, cellColor, topOf } from "../charts/look"
import { SMOKE, compass, stepOf } from "../map/scales"
import { RANGES } from "../lib/view"
import { addDays, daysBetween, shortDate, toTime } from "../lib/dates"

const WEEK = 7, YEAR = 365
const SYNC = "monitor-charts"
const WEATHER = {
    wind: { label: "Wind", unit: "m/s", decimals: 1 },
    temp: { label: "Temperature", unit: "°C", decimals: 1 },
    humidity: { label: "Humidity", unit: "%", decimals: 0, high: 100 },
    mixing: { label: "Mixing height", unit: "m", decimals: 0 },
}
const AROUND = {
    fires_500km: { label: "Fires within 500 km", decimals: 0 },
    fires_upwind: { label: "Fires upwind", decimals: 0 },
    fire_km: { label: "Nearest fire", unit: "km", decimals: 0, most: 1000 },
    ...WEATHER,
    chance: { label: "Smoke chance", unit: "%", decimals: 0, high: 100 },
}

const show = (value, { unit, decimals, most }) => value == null ? "–" : value >= most ? `${most.toLocaleString("en-US")}+ ${unit}` : `${value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).replace("-", "−")}${unit ? (unit == "%" ? "%" : ` ${unit}`) : ""}`
const hourName = (hour) => `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`

function scaleOf(values, { high }) {
    const known = values.filter((value) => value != null)
    if (!known.length) return { low: 0, high: high ?? 1 }
    const least = Math.min(...known), most = Math.max(...known)
    // Only temperature goes below zero, and only it has no meaningful zero to start from
    return { low: least < 0 ? least * 1.1 : 0, high: high ?? Math.max(most * 1.1, 1) }
}

function Key({ color, line, dash, children }) {
    return (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden="true" className={line ? "w-3.5 border-t-2" : "h-1 w-2.5"} style={line ? { borderColor: color, borderStyle: dash ? "dashed" : "solid" } : { background: color }} />{children}
        </span>
    )
}

function Side({ field, values, times, step, at, extra, title, missing, bare, selected, onPick }) {
    const lines = React.useMemo(() => [{ values, color: LINE }], [values])
    const scale = React.useMemo(() => scaleOf(values, field), [values, field])
    return (
        <div className="flex min-h-0 min-w-0 flex-col">
            <div className="flex h-6 items-center gap-2 whitespace-nowrap text-xs">
                {title ?? <h3 className="font-medium">{field.label}</h3>}
                <span className={`ml-auto tabular-nums ${at == null ? "text-dim" : "font-semibold"}`}>{at == null ? field.unit : `${show(values[at], field)}${extra ?? ""}`}</span>
            </div>
            <div className="relative min-h-0 flex-1">
                {missing && <p className="absolute inset-0 flex items-center justify-center text-xs text-dim">Not available</p>}
                <Chart times={times} step={step} lines={lines} low={scale.low} high={scale.high} selected={selected} sync={SYNC} bare={bare} name={field.label} onPick={onPick} />
            </div>
        </div>
    )
}

export default function ChartsDock({ id, name, range, date, hour, latest, history, historyLoading, wide, fetcher, onView, onClose }) {
    const [at, setAt] = React.useState(null)  // the hour or day under the pointer
    const [table, setTable] = React.useState(false)
    const [around, setAround] = React.useState("fires_500km")
    const hourly = range == "day" || range == "week"

    // The window stays put while the day moves inside it, so picking a day does not slide the chart away
    const [spans, setSpans] = React.useState({ week: windowAround(date, WEEK, latest), year: windowAround(date, YEAR, latest) })
    const next = {
        week: inWindow(date, spans.week, WEEK) ? spans.week : windowAround(date, WEEK, latest),
        year: inWindow(date, spans.year, YEAR) ? spans.year : windowAround(date, YEAR, latest),
    }
    if (next.week != spans.week || next.year != spans.year) setSpans(next)

    const { data: week, error } = useSWR(hourly ? `/api/hours/${id}?first=${next.week}` : null, fetcher, { revalidateOnFocus: false })
    const { data: weekWeather, error: weatherError } = useSWR(week?.utc_offset != null ? ["weather", next.week, WEEK * 24, week.latitude, week.longitude, week.utc_offset] : null, fetchWeather, { revalidateOnFocus: false, shouldRetryOnError: false })

    // Everything drawn: `first` day, `step` between values, and a list of values per column
    const shown = React.useMemo(() => {
        if (hourly) {
            if (!week) return null
            const skip = range == "day" ? daysBetween(next.week, date) * 24 : 0
            const count = range == "day" ? 24 : WEEK * 24
            const part = (values) => values.slice(skip, skip + count)
            const first = range == "day" ? date : next.week
            const normals = history ? cut(history, first, count / 24).normal : null
            return {
                first, step: HOUR, times: timesFrom(first, count, HOUR),
                columns: {
                    pm25: part(week.pm25), normal: Array.from({ length: count }, (_, i) => normals?.[Math.floor(i / 24)] ?? null),
                    // The weather charts hold their place while it loads
                    ...(week.utc_offset != null ? Object.fromEntries([...Object.keys(WEATHER), "wind_dir"].map((key) => [key, weekWeather ? part(weekWeather[key]) : Array(count).fill(null)])) : {}),
                },
            }
        }
        if (!history) return null
        const first = range == "year" ? next.year : history.first
        const columns = range == "year" ? cut(history, first, YEAR) : history.columns
        return { first, step: DAY, times: timesFrom(first, columns.pm25.length, DAY), columns: { ...columns, chance: columns.chance.map((value) => value == null ? null : value * 100) } }
    }, [hourly, range, week, weekWeather, history, next.week, next.year, hourly && range == "day" ? date : null])

    const main = React.useMemo(() => {
        if (!shown) return null
        const { pm25, normal, predicted, smoke_day } = shown.columns
        const forecast = predicted?.some((value) => value != null)
        return {
            bars: barsOf(pm25), forecast, empty: pm25.every((value) => value == null),
            flags: smoke_day?.some((value) => value == 1) ? smoke_day.map((value) => value == 1 ? SMOKE_DAY : null) : undefined,
            lines: [{ values: normal, color: NORMAL, dash: [4, 3], width: 1.25 }, ...(forecast ? [{ values: predicted, color: LINE, width: 1.25 }] : [])],
            high: topOf(pm25, normal, forecast ? predicted : []),
            colors: smoke_day ? pm25.map(cellColor) : null,
        }
    }, [shown])

    const dayAt = (i) => shown.step == HOUR ? addDays(shown.first, Math.floor(i / 24)) : addDays(shown.first, i)
    const pick = (i) => onView({ date: dayAt(i) == latest ? null : dayAt(i), ...(hourly ? { hour: i % 24 } : {}) })
    // The charts are redrawn when a prop changes, so they get one function that never does
    const latestPick = React.useRef()
    latestPick.current = pick
    const onPick = React.useCallback((i) => latestPick.current(i), [])
    React.useEffect(() => setAt(null), [shown])

    const start = toTime(date) / 1000
    const selected = range == "day" ? (hour == null ? undefined : [start + hour * HOUR, HOUR]) : range == "week" && hour != null ? [start + hour * HOUR, HOUR] : [start, DAY]
    const values = at != null && shown?.columns.pm25.length > at ? Object.fromEntries(Object.entries(shown.columns).map(([key, list]) => [key, list[at]])) : null
    const last = shown && shown.times.length && dayAt(shown.times.length - 1)
    const period = !shown ? "" : range == "day" ? shortDate(date) : `${shortDate(shown.first)} to ${shortDate(last)}`
    const failed = error != null
    const noHistory = !historyLoading && !history

    return (
        <section aria-label="Charts" className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-x-4 border-b border-white/[0.12] py-1 pl-3 pr-1">
                {!wide && <h2 className="w-full truncate pl-1 pt-1.5 font-semibold">{name}</h2>}
                <div role="group" aria-label="Range" className="flex">
                    {Object.entries(RANGES).map(([key, label]) => (
                        <button key={key} type="button" aria-pressed={key == range} disabled={noHistory && key != "day" && key != "week"} className="h-8 whitespace-nowrap rounded-sm px-2.5 text-[13px] text-white/80 hover:bg-white/10 disabled:opacity-40 aria-pressed:bg-white/[0.16] aria-pressed:font-semibold aria-pressed:text-white" onClick={() => onView({ charts: key })}>{label}</button>
                    ))}
                </div>
                <p className="order-last flex min-w-0 flex-1 items-baseline gap-2.5 whitespace-nowrap px-1 text-[13px] max-[1023px]:w-full max-[1023px]:flex-none max-[1023px]:py-1 min-[1024px]:order-none">
                    {values ? (
                        <>
                            <span className="text-dim">{shortDate(dayAt(at))}{hourly && `, ${hourName(at % 24)}`}</span>
                            <span className="font-semibold tabular-nums">{values.pm25 ?? "–"}</span>
                            <span className="truncate">{stepOf("pm25", values.pm25)?.[2]}{values.smoke > 0 && `, ${SMOKE[values.smoke].toLowerCase()} smoke overhead`}</span>
                        </>
                    ) : <span className="text-dim">{period}</span>}
                </p>
                <div className="ml-auto flex">
                    <button type="button" className="icon-button aria-pressed:bg-white/[0.16]" aria-label="Show as a table" aria-pressed={table} onClick={() => setTable(!table)}><Icon name="table" className="size-4" /></button>
                    <button type="button" className="icon-button" aria-label="Close charts" onClick={onClose}><Icon name="close" className="size-4" /></button>
                </div>
            </div>

            {failed || (noHistory && !hourly) || main?.empty ? <p className="p-4">{failed ? "Could not load the readings." : noHistory && !hourly ? "This monitor has no daily history." : "No readings in this period."}</p>
                : !shown ? <p className="p-4 text-dim">Loading</p>
                : table ? <RecordTable first={shown.first} columns={shown.columns} hourly={hourly} date={date} hour={hour} onPick={onPick} />
                : (
                    <div className={`grid min-h-0 flex-1 gap-x-5 gap-y-1 overflow-auto px-4 pb-2 pt-1 ${hourly ? "auto-rows-[128px] grid-cols-2 min-[1024px]:grid-cols-[1.7fr_1fr_1fr] min-[1024px]:grid-rows-2 min-[1024px]:auto-rows-auto" : "grid-rows-[1.9fr_1fr]"}`}>
                        <div className={`flex min-h-0 min-w-0 flex-col ${hourly ? "col-span-2 row-span-2 min-[1024px]:col-span-1" : range == "years" ? "row-span-2" : ""}`}>
                            <div className="flex h-6 items-center gap-4 text-xs">
                                <h3 className="font-medium">PM2.5</h3>
                                {range != "years" && (
                                    <span className="flex gap-4 text-dim">
                                        <Key line dash color={NORMAL}>Normal</Key>
                                        {main.forecast && <Key line color={LINE}>Forecast</Key>}
                                        {main.flags && <Key color={SMOKE_DAY}>Smoke day</Key>}
                                    </span>
                                )}
                                {range != "years" && <span className="ml-auto text-dim">µg/m³</span>}
                            </div>
                            <div className="min-h-0 flex-1">
                                {range == "years"
                                    ? <Years first={shown.first} colors={main.colors} date={date} onHover={setAt} onPick={onPick} />
                                    : <Chart times={shown.times} step={shown.step} bars={main.bars} lines={main.lines} flags={main.flags} high={main.high} selected={selected} sync={SYNC} name="PM2.5" onHover={setAt} onPick={onPick} />}
                            </div>
                        </div>
                        {hourly && shown.columns.wind && Object.entries(WEATHER).map(([key, field], i) => (
                            <Side key={key} field={field} values={shown.columns[key]} times={shown.times} step={shown.step} at={at} extra={key == "wind" && values?.wind_dir != null ? ` ${compass(values.wind_dir)}` : ""} missing={weatherError != null} bare={i < 2} selected={selected} onPick={onPick} />
                        ))}
                        {(range == "year" || range == "all") && (
                            <Side
                                field={AROUND[around]} values={shown.columns[around]} times={shown.times} step={shown.step} at={at} bare selected={selected} onPick={onPick}
                                title={<select aria-label="Second chart" className="-ml-1 h-6 rounded-sm bg-transparent px-0.5 font-medium text-white hover:bg-white/10 [&>option]:bg-ground" value={around} onChange={(e) => setAround(e.target.value)}>{Object.entries(AROUND).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}</select>}
                            />
                        )}
                    </div>
                )}
        </section>
    )
}
