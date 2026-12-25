"use client"

import React from "react"
import { ROW, useRows } from "./MonitorList"
import { FIELDS, SMOKE, compass, formatNumber } from "../map/scales"
import { addDays, hourName, shortDate } from "../lib/dates"

const COLUMNS = [
    "pm25", "max", "normal", "predicted", "chance",
    "smoke", "fire_km", "fires_500km", "fires_upwind",
    "wind", "wind_dir", "temp", "humidity", "mixing",
]

function cell(key, value) {
    if (value == null) return "–"
    if (key == "smoke") return SMOKE[value]
    if (key == "wind_dir") return compass(value)
    // Keep the recorded distance until the fire search radius is reached.
    if (key == "fire_km" && value < FIELDS.fire_km.limit) return value
    return formatNumber(value, FIELDS[key])
}

// What the charts show, newest day first or hour by hour
export default function RecordTable({ first, columns, hourly, date, hour, onPick }) {
    const used = COLUMNS.filter((key) => columns[key]?.some((value) => value != null))
    const rows = React.useMemo(() => {
        const kept = columns.pm25.map((_, i) => i).filter((i) => columns.pm25[i] != null)
        return hourly ? kept : kept.reverse()
    }, [columns, hourly])
    const { box, onScroll, from, to } = useRows(rows.length)
    const template = { gridTemplateColumns: `minmax(${hourly ? 10.5 : 7.5}rem,1.4fr) repeat(${used.length}, minmax(5.25rem,1fr))` }
    const name = (i) => hourly ? `${shortDate(addDays(first, Math.floor(i / 24)))}, ${hourName(i % 24)}` : shortDate(addDays(first, i))
    const current = (i) => hourly ? hour == i % 24 && addDays(first, Math.floor(i / 24)) == date : addDays(first, i) == date

    // Open at the day on the map
    React.useEffect(() => {
        const at = rows.findIndex((i) => addDays(first, hourly ? Math.floor(i / 24) : i) == date && (!hourly || hour == null || hour == i % 24))
        if (at > 3) box.current.scrollTop = (at - 3) * ROW
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows])

    return (
        <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto rounded-b-xl text-[13px]">
            <div role="table" aria-label="Readings" aria-rowcount={rows.length + 1} style={{ minWidth: `${(hourly ? 10.5 : 7.5) + used.length * 5.25}rem` }}>
                <div role="row" style={template} className="sticky top-0 z-10 grid items-end border-b border-white/20 bg-ground text-xs text-dim">
                    <div role="columnheader" className="sticky left-0 bg-ground px-4 py-2">{hourly ? "Hour" : "Day"}</div>
                    {used.map((key) => {
                        const { short, label, unit } = FIELDS[key]
                        return <div key={key} role="columnheader" className="px-3 py-2 text-right leading-snug">{short ?? label}{unit && <span className="block text-[11px]">{unit}</span>}</div>
                    })}
                </div>
                <div style={{ height: rows.length * ROW, position: "relative" }}>
                    {rows.slice(from, to).map((i, at) => (
                        <div key={i} role="row" aria-rowindex={from + at + 2} aria-current={current(i)} style={{ ...template, top: (from + at) * ROW, height: ROW }} className="absolute inset-x-0 grid cursor-pointer items-center border-b border-white/[0.07] tabular-nums hover:bg-white/10 aria-[current=true]:bg-white/[0.16]" onClick={() => onPick(i)}>
                            <div role="cell" className="sticky left-0 flex h-full items-center bg-[#23292d] px-4"><button type="button" onClick={(e) => { e.stopPropagation(); onPick(i) }}>{name(i)}</button></div>
                            {used.map((key) => <div key={key} role="cell" className="px-3 text-right">{cell(key, columns[key][i])}</div>)}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
