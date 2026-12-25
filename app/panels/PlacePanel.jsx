"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"
import { Dot } from "./MonitorList"
import Chart from "../charts/Chart"
import { HOUR } from "../charts/data"
import { LINE, aqiColor, barsOf } from "../charts/look"
import { colorOf, format, stepOf } from "../map/scales"
import { fetchAir, kilometers } from "../lib/places"

const FAR = 100  // km, beyond which a monitor says little about a place
const MOST = 3
const AIR = {
    us_aqi: { label: "Air quality index", high: 50 },
    pm25: { label: "PM2.5", unit: "µg/m³", high: 15 },
    pm10: { label: "PM10", unit: "µg/m³", high: 15 },
    ozone: { label: "Ozone", unit: "µg/m³", high: 50 },
    no2: { label: "Nitrogen dioxide", unit: "µg/m³", high: 10 },
    so2: { label: "Sulfur dioxide", unit: "µg/m³", high: 5 },
    co: { label: "Carbon monoxide", unit: "µg/m³", high: 100 },
}

const hourName = (time) => new Date(time * 1000).toLocaleString("en-US", { timeZone: "UTC", weekday: "short", hour: "numeric" })

function Ahead({ place }) {
    const [field, setField] = React.useState("us_aqi")
    const [at, setAt] = React.useState(null)
    const { data, error } = useSWR(["air", place.latitude, place.longitude], fetchAir, { revalidateOnFocus: false, shouldRetryOnError: false })
    const { unit, high } = AIR[field]
    const chart = React.useMemo(() => {
        const values = data?.columns[field]
        if (!values) return null
        const color = field == "us_aqi" ? aqiColor : field == "pm25" ? null : () => LINE
        return { values, bars: color ? { values, colors: values.map((value) => value == null ? null : color(value)) } : barsOf(values), high: Math.max(high, ...values) * 1.06 }
    }, [data, field, high])

    return (
        <section className="border-t border-white/[0.12] pb-2 pt-2">
            <h3 className="px-4 text-[13px] font-semibold">Next 48 hours</h3>
            <div className="flex h-7 items-center justify-between px-4 text-xs">
                <select aria-label="What to forecast" className="-ml-1 h-6 rounded-sm bg-transparent px-0.5 text-dim hover:bg-white/10 hover:text-white [field-sizing:content] [&>option]:bg-ground [&>option]:text-white" value={field} onChange={(e) => setField(e.target.value)}>
                    {Object.entries(AIR).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                </select>
                {chart && <span className="text-dim">{at == null ? "Now" : hourName(data.times[at])}<span className="ml-2 font-semibold tabular-nums text-white">{Math.round(chart.values[at ?? 0] * 10) / 10}</span>{unit && ` ${unit}`}</span>}
            </div>
            <div className="h-[112px] px-4">
                {error ? <p className="pt-3 text-[13px]">Not available right now.</p>
                    : chart && <Chart times={data.times} step={HOUR} bars={chart.bars} high={chart.high} name={`${AIR[field].label}, next 48 hours`} onHover={setAt} />}
            </div>
        </section>
    )
}

export default function PlacePanel({ place, monitors, hour, live, onSelect, onClose }) {
    const near = React.useMemo(() => monitors
        .filter((monitor) => monitor.reading != null)
        .map((monitor) => ({ ...monitor, away: kilometers(place, monitor) }))
        .filter((monitor) => monitor.away < FAR)
        .sort((a, b) => a.away - b.away).slice(0, MOST), [monitors, place])
    const [first] = near

    return (
        <section aria-label="Place" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start pl-4 pr-1.5 pt-1.5">
                <h2 className="mr-auto min-w-0 py-2 text-[15px] font-semibold leading-5">{place.name}</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className="min-h-0 overflow-auto">
                {!first && <p className="px-4 pb-4 pt-1">No monitors reported near here on this day.</p>}
                {first && (
                    <>
                        <div className="px-4">
                            <div className="flex items-baseline gap-1.5">
                                <span className="text-4xl font-semibold">{format("pm25", first.reading)}</span>
                                <span className="text-[13px] text-dim">µg/m³</span>
                            </div>
                            <p className="flex items-center gap-2 pb-3.5 pt-1">
                                <Dot color={colorOf("pm25", first.reading)} />{stepOf("pm25", first.reading)[2]}
                                <span className="ml-auto text-xs text-dim">{hour != null ? "Hourly reading" : live ? "Latest hour" : "Daily average"}</span>
                            </p>
                        </div>
                        <section className="border-t border-white/[0.12] pb-1.5 pt-2">
                            <h3 className="px-4 pb-1 text-[13px] font-semibold">Nearest monitors</h3>
                            {near.map((monitor) => (
                                <button key={monitor.id} type="button" className="row" onClick={() => onSelect(monitor.id)}>
                                    <Dot color={colorOf("pm25", monitor.reading)} />
                                    <span className="min-w-0 truncate">{monitor.name}</span>
                                    <span className="ml-auto shrink-0 text-xs text-dim">{Math.max(1, Math.round(monitor.away))} km</span>
                                    <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{format("pm25", monitor.reading)}</span>
                                </button>
                            ))}
                        </section>
                    </>
                )}
                {live && <Ahead key={`${place.latitude},${place.longitude}`} place={place} />}
            </div>
        </section>
    )
}
