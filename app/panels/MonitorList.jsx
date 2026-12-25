"use client"

import React from "react"
import { METRICS, SMOKE, colorOf, format } from "../map/scales"

const number = (name, decimals = 0) => (monitor) => monitor[name] == null ? "–" : monitor[name].toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).replace("-", "−")
export const ROW = 34  // px, the height every row is drawn at

// Every column of the full table. `sort` is the number or text rows are ordered by.
const COLUMNS = [
    { key: "name", title: "Monitor", width: "minmax(14rem,2fr)", text: true, sort: (m) => m.name, cell: (m) => m.name },
    { key: "state", title: "State", width: "4.5rem", text: true, sort: (m) => m.state, cell: (m) => m.state },
    { key: "mean", title: "PM2.5", unit: "µg/m³", sort: (m) => m.mean, cell: number("mean", 1) },
    { key: "max", title: "Peak hour", unit: "µg/m³", sort: (m) => m.max, cell: number("max", 1) },
    { key: "normal", title: "Normal", unit: "µg/m³", sort: (m) => m.normal, cell: number("normal", 1) },
    { key: "smoke", title: "Smoke", sort: (m) => m.smoke, cell: (m) => SMOKE[m.smoke] ?? "–" },
    { key: "fire_km", title: "Nearest fire", unit: "km", sort: (m) => m.fire_km, cell: (m) => m.fire_km >= 1000 ? "1,000+" : number("fire_km")(m) },
    { key: "wind", title: "Wind", unit: "m/s", sort: (m) => m.wind, cell: number("wind", 1) },
    { key: "temp", title: "Temp.", unit: "°C", sort: (m) => m.temp, cell: number("temp", 1) },
    { key: "humidity", title: "Humidity", unit: "%", sort: (m) => m.humidity, cell: number("humidity") },
    { key: "mixing", title: "Mixing height", unit: "m", sort: (m) => m.mixing, cell: number("mixing") },
    { key: "predicted", title: "Forecast", unit: "µg/m³", sort: (m) => m.predicted, cell: number("predicted", 1) },
]

function compare(sort, down) {
    return (a, b) => {
        const x = sort(a), y = sort(b)
        if (x == null || y == null) return (x == null) - (y == null)  // unknown values stay at the bottom
        const order = typeof x == "string" ? x.localeCompare(y) : x - y
        return down ? -order : order
    }
}

export function Dot({ color }) {
    return <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full ring-1 ring-white/40" style={{ background: color }} />
}

// Only the rows in view are in the page, because a day has about 1,400
export function useRows(count) {
    const box = React.useRef(null)
    const [scroll, setScroll] = React.useState({ top: 0, height: 600 })
    React.useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setScroll((old) => ({ ...old, height: entry.contentRect.height })))
        observer.observe(box.current)
        return () => observer.disconnect()
    }, [])
    const onScroll = (e) => { const { scrollTop } = e.currentTarget; setScroll((old) => ({ ...old, top: scrollTop })) }
    const from = Math.max(0, Math.floor(scroll.top / ROW) - 6)
    const to = Math.min(count, Math.ceil((scroll.top + scroll.height) / ROW) + 6)
    return { box, onScroll, from, to }
}

export function Ranking({ monitors, metric, selected, onSelect }) {
    const rows = React.useMemo(() => monitors.filter((monitor) => monitor.value != null).sort((a, b) => b.value - a.value), [monitors])
    const { box, onScroll, from, to } = useRows(rows.length)
    return (
        <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto">
            <ol className="relative" style={{ height: rows.length * ROW }} aria-label={`Monitors by ${METRICS[metric].label}`}>
                {rows.slice(from, to).map((monitor, i) => (
                    <li key={monitor.id} className="absolute inset-x-0" style={{ top: (from + i) * ROW }}>
                        <button type="button" className="row !h-[34px]" aria-current={monitor.id == selected} onClick={() => onSelect(monitor.id)}>
                            <Dot color={colorOf(metric, monitor.value)} />
                            <span className="min-w-0 truncate">{monitor.name}{monitor.state && <span className="text-dim">, {monitor.state}</span>}</span>
                            <span className="ml-auto font-semibold tabular-nums">{format(metric, monitor.value)}</span>
                        </button>
                    </li>
                ))}
            </ol>
        </div>
    )
}

export function Table({ monitors, onSelect }) {
    const [sorting, setSorting] = React.useState({ key: "mean", down: true })
    const columns = COLUMNS.filter((col) => col.text || col.key == "mean" || monitors.some((monitor) => col.sort(monitor) != null))
    const active = columns.find((col) => col.key == sorting.key) ?? columns[2]
    const rows = React.useMemo(() => [...monitors].sort(compare(active.sort, sorting.down)), [monitors, active, sorting.down])
    const { box, onScroll, from, to } = useRows(rows.length)
    const template = { gridTemplateColumns: columns.map((col) => col.width ?? "minmax(5.75rem,1fr)").join(" ") }

    return (
        <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto text-[13px]">
            <div role="table" aria-label="Monitors" aria-rowcount={rows.length + 1} className="min-w-[72rem]">
                <div role="row" style={template} className="sticky top-0 z-10 grid items-end border-b border-white/20 bg-ground text-xs text-dim">
                    {columns.map((col) => (
                        <div key={col.key} role="columnheader" aria-sort={col.key == active.key ? (sorting.down ? "descending" : "ascending") : "none"}>
                            <button type="button" className={`w-full px-4 py-2 leading-snug hover:text-white ${col.text ? "text-left" : "text-right"} ${col.key == active.key ? "font-semibold text-white" : ""}`} onClick={() => setSorting({ key: col.key, down: col.key == active.key ? !sorting.down : !col.text })}>
                                {col.title}{col.unit && <span className="block text-[11px] font-normal text-dim">{col.unit}</span>}
                            </button>
                        </div>
                    ))}
                </div>
                <div style={{ height: rows.length * ROW, position: "relative" }}>
                    {rows.slice(from, to).map((monitor, i) => (
                        <div key={monitor.id} role="row" aria-rowindex={from + i + 2} style={{ ...template, top: (from + i) * ROW, height: ROW }} className="absolute inset-x-0 grid cursor-pointer items-center border-b border-white/[0.07] hover:bg-white/10" onClick={() => onSelect(monitor.id)}>
                            {columns.map((col) => (
                                <div key={col.key} role="cell" className={`truncate px-4 ${col.text ? "" : "text-right tabular-nums"} ${col.key == "state" ? "text-dim" : ""}`}>
                                    {col.key == "name" ? <button type="button" className="max-w-full truncate align-middle" onClick={(e) => { e.stopPropagation(); onSelect(monitor.id) }}>{monitor.name}</button> : col.cell(monitor)}
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
