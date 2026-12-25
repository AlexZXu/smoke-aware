"use client"

import React from "react"
import Icon from "./icons"
import { Table } from "./MonitorList"
import { longDate } from "../lib/dates"

export default function TablePanel({ monitors, date, onSelect, onClose }) {
    const [state, setState] = React.useState("")
    const states = React.useMemo(() => [...new Set(monitors.map((monitor) => monitor.state).filter(Boolean))].sort(), [monitors])
    const chosen = states.includes(state) ? state : ""
    const shown = React.useMemo(() => chosen ? monitors.filter((monitor) => monitor.state == chosen) : monitors, [monitors, chosen])

    React.useEffect(() => {
        const close = (e) => e.key == "Escape" && onClose()
        window.addEventListener("keydown", close)
        return () => window.removeEventListener("keydown", close)
    }, [onClose])

    return (
        <section aria-label="All monitors" className="panel panel-solid absolute inset-2 z-20 flex flex-col min-[1024px]:inset-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-white/[0.12] py-1.5 pl-4 pr-1">
                <h2 className="font-semibold">{date && longDate(date)}</h2>
                {states.length > 0 && (
                    <select aria-label="State or province" className="select" value={chosen} onChange={(e) => setState(e.target.value)}>
                        <option value="">All states and provinces</option>
                        {states.map((name) => <option key={name}>{name}</option>)}
                    </select>
                )}
                <button type="button" className="icon-button ml-auto" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <Table monitors={shown} onSelect={onSelect} />
        </section>
    )
}
