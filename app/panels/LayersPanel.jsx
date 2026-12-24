"use client"

import Legend from "./Legend"
import { METRICS } from "../map/scales"
import { LAYERS } from "../lib/view"
import { shortDate } from "../lib/dates"

const BASES = { sharp: "Satellite", photo: "Daily photo", plain: "Map" }

function Mark({ name }) {
    if (name == "smoke") return <svg viewBox="0 0 20 20" className="size-4"><rect x="2" y="4" width="16" height="12" rx="2" fill="#e9d8bd" fillOpacity="0.55" stroke="#f3e6d0" /></svg>
    if (name == "fires") return <svg viewBox="0 0 20 20" className="size-4"><path d="M10 4l6.5 12h-13z" fill="#ff6a2b" /></svg>
    if (name == "incidents") return <svg viewBox="0 0 20 20" className="size-4"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
    return <svg viewBox="0 0 20 20" className="size-4"><path d="M3 10h13M11.5 5.5L16 10l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

export default function LayersPanel({ monitors, metric, base, layers, smoke, photo, onView }) {
    // Every choice stays in the list, greyed out on days without the data, so nothing jumps while a day loads
    const has = (name) => name == "pm25" || monitors.some((monitor) => (METRICS[name].value ? METRICS[name].value(monitor, monitor.reading) : monitor[name]) != null)
    const missing = { smoke: !smoke?.plumes, fires: !smoke?.fires, incidents: !smoke?.incidents, wind: !has("wind") }
    const toggle = (name) => onView({ layers: (layers.includes(name) ? layers.filter((other) => other != name) : [...layers, name]).join(",") || "none" })

    return (
        <div className="divide-y divide-white/[0.12]">
            <section className="pb-3">
                <h2 className="heading">Monitors</h2>
                <div role="group" aria-label="What the monitors show">
                    {Object.entries(METRICS).map(([name, { label, unit }]) => (
                        <button key={name} type="button" aria-pressed={name == metric} disabled={name != metric && !has(name)} className="row" onClick={() => onView({ metric: name == "pm25" ? null : name })}>
                            {label}<span className="ml-auto text-xs font-normal text-dim">{unit}</span>
                        </button>
                    ))}
                </div>
                <Legend metric={metric} />
            </section>
            <section className="pb-2">
                <h2 className="heading">Overlays</h2>
                {Object.entries(LAYERS).map(([name, label]) => (
                    <label key={name} className="row cursor-pointer">
                        <input type="checkbox" className="size-3.5 accent-white" checked={layers.includes(name)} disabled={missing[name]} onChange={() => toggle(name)} />
                        {label}<span className="ml-auto"><Mark name={name} /></span>
                    </label>
                ))}
            </section>
            <section className="pb-4">
                <h2 className="heading flex justify-between">Background{base == "photo" && photo.date && <span className="font-normal">{shortDate(photo.date)}</span>}</h2>
                <div role="group" aria-label="Background" className="mx-4 grid grid-cols-[1fr_1.25fr_0.8fr] divide-x divide-white/20 rounded-sm border border-white/20">
                    {Object.entries(BASES).map(([name, label]) => (
                        <button key={name} type="button" aria-pressed={name == base} className="row justify-center whitespace-nowrap !h-8 !px-0 text-[13px]" onClick={() => onView({ base: name == "sharp" ? null : name })}>{label}</button>
                    ))}
                </div>
            </section>
        </div>
    )
}
