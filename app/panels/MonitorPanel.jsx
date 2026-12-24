"use client"

import Icon from "./icons"
import { Dot } from "./MonitorList"
import { SMOKE, colorOf, stepOf } from "../map/scales"

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
const compass = (degrees) => POINTS[Math.round(degrees / 45) % 8]
const text = (value, unit = "", decimals = 0) => value == null ? null : `${value.toLocaleString("en-US", { maximumFractionDigits: decimals }).replace("-", "−")}${unit && ` ${unit}`}`

export default function MonitorPanel({ monitor, info, hour, live, onClose }) {
    const name = monitor?.name ?? info?.name ?? "Monitor"
    const state = monitor?.state ?? info?.state
    const rows = monitor ? [
        ["Normal for the season", text(monitor.normal, "µg/m³", 1)],
        ["Peak hour", text(monitor.max, "µg/m³", 1)],
        ["Smoke overhead", SMOKE[monitor.smoke]],
        ["Nearest fire", monitor.fire_km >= 1000 ? "Over 1,000 km" : text(monitor.fire_km, "km")],
        ["Fires within 500 km", text(monitor.fires_500km)],
        ["Wind", monitor.wind == null ? null : `${text(monitor.wind, "m/s", 1)}${monitor.wind_dir == null ? "" : ` ${compass(monitor.wind_dir)}`}`],
        ["Temperature", text(monitor.temp, "°C", 1)],
        ["Humidity", text(monitor.humidity, "%")],
        ["Mixing height", text(monitor.mixing, "m")],
        ["Forecast", text(monitor.predicted, "µg/m³", 1)],
    ].filter(([, value]) => value != null) : []

    return (
        <section aria-label="Monitor" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-3 pl-5 pr-2 pt-3">
                <h2 className="min-w-0 pt-1.5 text-lg font-semibold leading-snug">{state ? `${name}, ${state}` : name}</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
            </div>
            <div className="min-h-0 overflow-auto px-5 pb-4">
                {!monitor && <p className="py-3 text-[15px]">No readings on this day.</p>}
                {monitor && (
                    <>
                        <div className="mt-3 flex items-baseline gap-2">
                            <span className="text-5xl font-semibold tracking-tight">{monitor.reading ?? "–"}</span>
                            <span className="text-[15px] text-dim">µg/m³</span>
                        </div>
                        {monitor.reading != null && <p className="mt-3 flex items-center gap-2.5 text-[15px]"><Dot color={colorOf("pm25", monitor.reading)} />{stepOf("pm25", monitor.reading)[2]}</p>}
                        <p className="mb-4 mt-1 text-sm text-dim">PM2.5, {hour != null ? "hourly reading" : live ? "latest hour" : "daily average"}</p>
                        <dl className="text-[15px]">
                            {rows.map(([label, value]) => (
                                <div key={label} className="flex justify-between gap-4 border-t border-white/[0.12] py-2.5">
                                    <dt className="text-dim">{label}</dt>
                                    <dd className="text-right tabular-nums">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </>
                )}
            </div>
        </section>
    )
}
