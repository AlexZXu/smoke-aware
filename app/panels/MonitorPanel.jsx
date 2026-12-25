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
            ["Wind", monitor.wind == null ? null : `${text(monitor.wind, "m/s", 1)}${monitor.wind_dir == null ? "" : ` ${compass(monitor.wind_dir)}`}`],
            ["Temperature", text(monitor.temp, "°C", 1)],
            ["Humidity", text(monitor.humidity, "%")],
            ["Mixing height", text(monitor.mixing, "m")],
        ],
    ].map((rows) => rows.filter(([, value]) => value != null)).filter((rows) => rows.length) : []

    return (
        <section aria-label="Monitor" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-2 pl-4 pr-1.5 pt-1.5">
                <h2 className="min-w-0 py-2 text-[15px] font-semibold leading-5">{state ? `${name}, ${state}` : name}</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className="min-h-0 overflow-auto px-4 pb-2">
                {!monitor && <p className="py-3">No readings on this day.</p>}
                {monitor && (
                    <>
                        <div className="flex items-baseline gap-1.5">
                            <span className="text-4xl font-semibold">{monitor.reading ?? "–"}</span>
                            <span className="text-[13px] text-dim">µg/m³</span>
                        </div>
                        <p className="flex items-center gap-2 pb-3.5 pt-1">
                            {monitor.reading != null && <><Dot color={colorOf("pm25", monitor.reading)} />{stepOf("pm25", monitor.reading)[2]}</>}
                            <span className="ml-auto text-xs text-dim">{hour != null ? "Hourly reading" : live ? "Latest hour" : "Daily average"}</span>
                        </p>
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
        </section>
    )
}
