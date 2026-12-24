"use client"

import { METRICS } from "../map/scales"
import { LAYERS } from "../lib/view"
import { shortDate } from "../lib/dates"

const BASES = { sharp: "Satellite", photo: "Daily photo", plain: "Map" }

function Mark({ name }) {
    if (name == "smoke") return <svg viewBox="0 0 20 20" className="size-5"><rect x="2" y="4" width="16" height="12" rx="2" fill="#e9d8bd" fillOpacity="0.55" stroke="#f3e6d0" /></svg>
    if (name == "fires") return <svg viewBox="0 0 20 20" className="size-5"><path d="M10 4l6.5 12h-13z" fill="#ff6a2b" /></svg>
    if (name == "incidents") return <svg viewBox="0 0 20 20" className="size-5"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
    return <svg viewBox="0 0 20 20" className="size-5"><path d="M3 10h13M11.5 5.5L16 10l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

export default function LayersPanel({ monitors, metric, base, layers, smoke, photo, onView }) {
    // Every choice stays in the list, greyed out on days without the data, so nothing jumps while a day loads
    const has = (name) => name == "pm25" || monitors.some((monitor) => (METRICS[name].value ? METRICS[name].value(monitor, monitor.reading) : monitor[name]) != null)
    const missing = { smoke: !smoke?.plumes, fires: !smoke?.fires, incidents: !smoke?.incidents, wind: !has("wind") }
    const toggle = (name) => onView({ layers: (layers.includes(name) ? layers.filter((other) => other != name) : [...layers, name]).join(",") || "none" })

    return (
        <div className="px-2 pb-3">
            <h2 className="heading">Monitors</h2>
            <div role="group" aria-label="What the monitors show">
                {Object.entries(METRICS).map(([name, { label }]) => (
                    <button key={name} type="button" aria-pressed={name == metric} disabled={name != metric && !has(name)} className="row" onClick={() => onView({ metric: name == "pm25" ? null : name })}>{label}</button>
                ))}
            </div>
            <h2 className="heading">Overlays</h2>
            {Object.entries(LAYERS).map(([name, label]) => (
                <button key={name} type="button" role="switch" aria-checked={layers.includes(name)} disabled={missing[name]} className="row" onClick={() => toggle(name)}>
                    <span className={layers.includes(name) ? "" : "opacity-40"}><Mark name={name} /></span>
                    <span className={layers.includes(name) ? "" : "text-dim"}>{label}</span>
                    <span aria-hidden="true" className={`ml-auto h-5 w-9 rounded-full p-0.5 transition-colors ${layers.includes(name) ? "bg-white" : "bg-white/20"}`}>
                        <span className={`block size-4 rounded-full transition-transform ${layers.includes(name) ? "translate-x-4 bg-ground" : "bg-white/70"}`} />
                    </span>
                </button>
            ))}
            <h2 className="heading flex justify-between">Background{base == "photo" && photo.date && <span>{shortDate(photo.date)}</span>}</h2>
            <div role="group" aria-label="Background" className="grid grid-cols-3 gap-1">
                {Object.entries(BASES).map(([name, label]) => (
                    <button key={name} type="button" aria-pressed={name == base} className="row justify-center whitespace-nowrap !px-1 !text-sm" onClick={() => onView({ base: name == "sharp" ? null : name })}>{label}</button>
                ))}
            </div>
        </div>
    )
}
