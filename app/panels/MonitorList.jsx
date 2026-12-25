"use client"

import React from "react"
import { FIELDS, METRICS, SMOKE, colorOf, format, formatNumber } from "../map/scales"

export const ROW = 34  // px, the height every row is drawn at

function numberColumn(key, field = FIELDS[key]) {
    return {
        key, title: field.short ?? field.label, unit: field.unit,
        cell: (monitor) => formatNumber(monitor[key], field),
    }
}

const COLUMNS = [
    { key: "name", title: "Monitor", width: "minmax(14rem,2fr)", text: true },
    { key: "state", title: "State", width: "4.5rem", text: true, cell: (m) => m.state },
    numberColumn("mean", FIELDS.pm25),
    numberColumn("max"),
    numberColumn("normal"),
    { key: "smoke", title: FIELDS.smoke.label, cell: (m) => SMOKE[m.smoke] ?? "–" },
    numberColumn("fire_km"),
    numberColumn("wind"),
    numberColumn("temp"),
    numberColumn("humidity"),
    numberColumn("mixing"),
    numberColumn("predicted"),
]

function compare(key, down) {
    return (a, b) => {
        const x = a[key], y = b[key]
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
    const columns = COLUMNS.filter((col) => col.text || col.key == "mean" || monitors.some((monitor) => monitor[col.key] != null))
    const active = columns.some((col) => col.key == sorting.key) ? sorting.key : "mean"
    const rows = React.useMemo(() => [...monitors].sort(compare(active, sorting.down)), [monitors, active, sorting.down])
    const { box, onScroll, from, to } = useRows(rows.length)
    const template = { gridTemplateColumns: columns.map((col) => col.width ?? "minmax(5.75rem,1fr)").join(" ") }

    return (
        <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto text-[13px]">
            <div role="table" aria-label="Monitors" aria-rowcount={rows.length + 1} className="min-w-[72rem]">
                <div role="row" style={template} className="sticky top-0 z-10 grid items-end border-b border-white/20 bg-ground text-xs text-dim">
                    {columns.map((col) => (
                        <div key={col.key} role="columnheader" aria-sort={col.key == active ? (sorting.down ? "descending" : "ascending") : "none"}>
                            <button type="button" className={`w-full px-4 py-2 leading-snug hover:text-white ${col.text ? "text-left" : "text-right"} ${col.key == active ? "font-semibold text-white" : ""}`} onClick={() => setSorting({ key: col.key, down: col.key == active ? !sorting.down : !col.text })}>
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
