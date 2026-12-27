"use client"

import React from "react"
import Icon from "./icons"
import Search from "./Search"
import { everyMonitor, oneMonitor, save } from "../lib/csv"
import { FIRST_DAY, addDays, daysBetween, isDate } from "../lib/dates"

const MOST_DAYS = 366  // of every monitor at once, about 80 MB

export default function DataPanel({ monitor, date, latest, onSelect, onClose }) {
    const [one, setOne] = React.useState(monitor != null)
    const [first, setFirst] = React.useState(monitor ? addDays(date, -30) : date)
    const [last, setLast] = React.useState(date)
    const [hourly, setHourly] = React.useState(false)
    const [progress, setProgress] = React.useState(null)  // 0 to 1 while a file is being made
    const [message, setMessage] = React.useState("")
    const running = React.useRef(null)
    const touched = React.useRef(monitor != null)  // the dates are only suggested until someone changes them
    React.useEffect(() => () => running.current?.abort(), [])

    // A monitor clicked on the map is the one to download
    const id = monitor?.id
    React.useEffect(() => {
        if (!id) return
        setOne(true)
        if (!touched.current) setFirst(addDays(date, -30))
        touched.current = true
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id])

    const valid = isDate(first) && isDate(last) && first <= last && first >= FIRST_DAY && last <= latest
    const long = valid && !one && daysBetween(first, last) >= MOST_DAYS
    const ready = valid && !long && (!one || monitor)
    const hint = !isDate(first) || !isDate(last) ? "" : !valid ? "Check the dates." : long ? "Choose a year or less." : ""

    const download = async () => {
        const controller = running.current = new AbortController()
        setMessage("")
        setProgress(0)
        try {
            const wanted = { monitor, first, last, hourly, signal: controller.signal, onProgress: setProgress }
            const { rows, parts } = await (one ? oneMonitor(wanted) : everyMonitor(wanted))
            if (rows) save(parts, `smoke-aware-${one ? `${monitor.name.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-` : ""}${first}${first == last ? "" : `-to-${last}`}${hourly ? "-hourly" : ""}.csv`)
            setMessage(rows ? `${rows.toLocaleString("en-US")} rows saved.` : "No readings in this period.")
        }
        catch {
            if (controller.signal.aborted) return
            controller.abort()
            setMessage("The download failed. Try again.")
        }
        setProgress(null)
    }
    const cancel = () => { running.current.abort(); setProgress(null) }

    return (
        <section aria-label="Download data" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between pl-4 pr-1.5 pt-1.5">
                <h2 className="py-2 text-[15px] font-semibold leading-5">Download data</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className="flex flex-col gap-4 px-4 pb-4 pt-2 text-[13px]">
                <div role="group" aria-label="Monitors" className="grid grid-cols-2 divide-x divide-white/20 overflow-hidden rounded-md border border-white/20">
                    {[["All monitors", false], ["One monitor", true]].map(([label, value]) => <button key={label} type="button" aria-pressed={one == value} className="row justify-center !h-8 !px-0" onClick={() => setOne(value)}>{label}</button>)}
                </div>
                {/* Greyed out rather than removed, so the rest does not move */}
                <fieldset disabled={!one} className="min-w-0 disabled:opacity-40">{monitor
                    ? <p className="flex h-9 items-center justify-between gap-2"><span className="min-w-0 truncate font-medium">{monitor.name}{monitor.state && `, ${monitor.state}`}</span><button type="button" className="rounded-sm px-1.5 py-1 text-dim hover:bg-white/10 hover:text-white" onClick={() => onSelect(null)}>Change</button></p>
                    : <div className="rounded-md bg-white/[0.09]"><Search only="monitors" onPick={(found) => onSelect(found.id)} /></div>}</fieldset>
                <div className="grid grid-cols-2 gap-3">
                    {[["From", first, setFirst], ["To", last, setLast]].map(([label, value, set]) => (
                        <label key={label} className="flex min-w-0 flex-col gap-1.5 text-dim">{label}
                            <input type="date" className="select w-full min-w-0 !rounded-md" min={FIRST_DAY} max={latest} value={value} onChange={(e) => { touched.current = true; set(e.target.value) }} />
                        </label>
                    ))}
                </div>
                <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" className="size-3.5 accent-white" checked={hourly} onChange={(e) => setHourly(e.target.checked)} />Hourly readings</label>
                {progress == null
                    ? <button type="button" className="h-9 rounded-md bg-white font-semibold text-ground hover:bg-white/90 disabled:opacity-40" disabled={!ready} onClick={download}>Download CSV</button>
                    : (
                        <div className="flex h-9 items-center gap-3">
                            <progress aria-label="Download progress" className="h-1.5 min-w-0 flex-1 accent-white" value={progress} />
                            <button type="button" className="rounded-sm px-2 py-1 hover:bg-white/10" onClick={cancel}>Cancel</button>
                        </div>
                    )}
                <p role="status" className="min-h-5">{hint || message}</p>
            </div>
        </section>
    )
}
