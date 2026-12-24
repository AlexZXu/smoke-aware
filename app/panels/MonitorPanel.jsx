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
            <div className="flex items-start justify-between gap-2 border-b border-white/[0.12] py-1 pl-4 pr-1">
                <h2 className="min-w-0 py-2 font-semibold leading-5">{state ? `${name}, ${state}` : name}</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className="min-h-0 overflow-auto px-4 pb-2">
                {!monitor && <p className="py-3">No readings on this day.</p>}
                {monitor && (
                    <>
                        <p className="pt-3 text-xs text-dim">PM2.5, {hour != null ? "hourly reading" : live ? "latest hour" : "daily average"}</p>
                        <div className="flex items-baseline gap-1.5 pb-3 pt-1">
                            <span className="text-[28px] font-medium leading-9">{monitor.reading ?? "–"}</span>
                            <span className="text-[13px] text-dim">µg/m³</span>
                            {monitor.reading != null && <span className="ml-auto flex items-baseline gap-2 text-right text-[13px] leading-4"><Dot color={colorOf("pm25", monitor.reading)} />{stepOf("pm25", monitor.reading)[2]}</span>}
                        </div>
                        <dl className="text-[13px]">
                            {rows.map(([label, value]) => (
                                <div key={label} className="flex justify-between gap-4 border-t border-white/[0.12] py-[7px]">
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
