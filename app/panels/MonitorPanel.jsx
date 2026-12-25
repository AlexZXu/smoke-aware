"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"
import MonitorCharts from "./MonitorCharts"
import { Dot } from "./MonitorList"
import Chart from "../charts/Chart"
import { DAY, HOUR, cut, fetchNow, inWindow, timesFrom, windowAround } from "../charts/data"
import { NORMAL, barsOf, topOf } from "../charts/look"
import { SMOKE, colorOf, compass, format, stepOf } from "../map/scales"
import { addDays, hourName, shortDate, toTime } from "../lib/dates"

const YEAR = 365
const text = (value, unit = "", decimals = 0) => value == null ? null : `${value.toLocaleString("en-US", { maximumFractionDigits: decimals }).replace("-", "−")}${unit && ` ${unit}`}`

// A small PM2.5 chart. Its heading opens the large one.
function Small({ title, name, first, step, values, normal, selected, onOpen, onPick }) {
    const [at, setAt] = React.useState(null)
    const times = React.useMemo(() => timesFrom(first, values.length, step), [first, values, step])
    const bars = React.useMemo(() => barsOf(values), [values])
    const lines = React.useMemo(() => [{ values: normal, color: NORMAL, dash: [4, 3], width: 1.25 }], [normal])
    return (
        <div className="border-t border-white/[0.12] pb-2 pt-1.5">
            <div className="flex items-center text-[13px]">
                <button type="button" className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-sm px-1.5 font-medium hover:bg-white/10" onClick={onOpen}>{title}<Icon name="expand" className="size-3 text-dim" /></button>
                {at != null && <span className="ml-auto text-xs text-dim">{name(at)}<span className="ml-2 font-semibold tabular-nums text-white">{values[at] ?? "–"}</span></span>}
            </div>
            <div className="h-[88px]"><Chart times={times} step={step} bars={bars} lines={lines} high={topOf(values, normal)} selected={selected} name={title} onHover={setAt} onPick={onPick} /></div>
        </div>
    )
}

export default function MonitorPanel({ id, monitor, info, date, hour, live, latest, history, historyLoading, charts, onView, onBack, onClose }) {
    const [hovered, setHovered] = React.useState(null)  // what the charts have under the pointer
    const reading = hovered && charts ? hovered.value : monitor?.reading
    // The year stays put while the day moves inside it
    const [year, setYear] = React.useState(null)
    const first = latest && (year && inWindow(date, year, YEAR) ? year : windowAround(date, YEAR, latest))
    if (first && first != year) setYear(first)
    const days = React.useMemo(() => history && first ? cut(history, first, YEAR) : null, [history, first])
    const normals = React.useMemo(() => Array(24).fill(monitor?.normal ?? null), [monitor?.normal])
    const start = date && toTime(date) / 1000

    const name = monitor?.name ?? info?.name ?? "Monitor"
    const state = monitor?.state ?? info?.state
    const { data: now } = useSWR(live && monitor ? ["now", monitor.latitude, monitor.longitude] : null, fetchNow, { revalidateOnFocus: false, shouldRetryOnError: false })
    const weather = live && now ? now : monitor
    // The large reading above carries the unit for the rest of the first group
    const groups = monitor ? [
        [
            ["Normal for the season", text(monitor.normal, "", 1)],
            ["Peak hour", text(monitor.max, "", 1)],
            ["Forecast", text(monitor.predicted, "", 1)],
        ],
        [
            ["Smoke overhead", SMOKE[monitor.smoke]],
            ["Nearest fire", monitor.fire_km >= 1000 ? "Over 1,000 km" : text(monitor.fire_km, "km")],
            ["Fires within 500 km", text(monitor.fires_500km)],
        ],
        [
            ["Wind", weather.wind == null ? null : `${text(weather.wind, "m/s", 1)}${weather.wind_dir == null ? "" : ` ${compass(weather.wind_dir)}`}`],
            ["Temperature", text(weather.temp, "°C", 1)],
            ["Humidity", text(weather.humidity, "%")],
            ["Mixing height", text(weather.mixing, "m")],
        ],
    ].map((rows) => rows.filter(([, value]) => value != null)).filter((rows) => rows.length) : []

    return (
        <section aria-label="Monitor" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start pl-4 pr-1.5 pt-1.5">
                {(charts || onBack) && <button type="button" className="icon-button -ml-2.5" aria-label={charts ? "Back to details" : "Back to the place"} onClick={charts ? () => onView({ charts: null }) : onBack}><Icon name="left" className="size-4" /></button>}
                <h2 className="mr-auto min-w-0 py-2 text-[15px] font-semibold leading-5">{state ? `${name}, ${state}` : name}</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className={charts ? "px-4" : "min-h-0 overflow-auto px-4 pb-2"}>
                {!monitor && !hovered && <p className="py-3">No readings on this day.</p>}
                {(monitor || hovered) && (
                    <>
                        <div className="flex items-baseline gap-1.5">
                            <span className="text-4xl font-semibold">{format("pm25", reading)}</span>
                            <span className="text-[13px] text-dim">µg/m³</span>
                        </div>
                        <p className="flex items-center gap-2 pb-3.5 pt-1">
                            {reading != null && <><Dot color={colorOf("pm25", reading)} />{stepOf("pm25", reading)[2]}</>}
                            <span className="ml-auto text-xs text-dim">{hovered && charts ? hovered.label : hour != null ? "Hourly reading" : live ? "Latest hour" : "Daily average"}</span>
                        </p>
                    </>
                )}
                {monitor && !charts && (
                    <>
                        {monitor.hourly && (
                            <Small title="By hour" first={date} step={HOUR} values={monitor.hourly} normal={normals} selected={hour == null ? undefined : [start + hour * HOUR, HOUR]}
                                name={hourName} onOpen={() => onView({ charts: "day" })} onPick={(i) => onView({ hour: i })} />
                        )}
                    </>
                )}
                {!charts && days && (
                    <Small title="Past year" first={first} step={DAY} values={days.pm25} normal={days.normal} selected={[start, DAY]}
                        name={(i) => shortDate(addDays(first, i))} onOpen={() => onView({ charts: "year" })} onPick={(i) => onView({ date: addDays(first, i) })} />
                )}
                {monitor && !charts && (
                    <>
                        {groups.map((rows) => (
                            <dl key={rows[0][0]} className="border-t border-white/[0.12] py-2 text-[13px]">
                                {rows.map(([label, value]) => (
                                    <div key={label} className="flex justify-between gap-4 py-1">
                                        <dt className="text-dim">{label}</dt>
                                        <dd className="text-right font-medium tabular-nums">{value}</dd>
                                    </div>
                                ))}
                            </dl>
                        ))}
                    </>
                )}
            </div>
            {charts && <MonitorCharts key={id} id={id} range={charts} date={date} hour={hour} latest={latest} history={history} historyLoading={historyLoading} onView={onView} onHover={setHovered} />}
        </section>
    )
}
