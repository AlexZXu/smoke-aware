"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"

const MOST = 8
const fetcher = (url) => fetch(url).then((res) => res.ok ? res.json() : [])
const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")

export default function Search({ onPick }) {
    const [text, setText] = React.useState("")
    const [open, setOpen] = React.useState(false)
    const [at, setAt] = React.useState(0)
    const { data } = useSWR(open ? "/api/monitors" : null, fetcher, { revalidateOnFocus: false })

    const found = React.useMemo(() => {
        const words = plain(text).split(/[\s,]+/).filter(Boolean)
        if (!words.length) return []
        const starts = (monitor) => plain(monitor.name).startsWith(words[0])
        return (data ?? [])
            .filter((monitor) => { const full = plain(`${monitor.name} ${monitor.state}`); return words.every((word) => full.includes(word)) })
            // Monitors still running first, then names that start with what was typed
            .sort((a, b) => (b.last.slice(0, 7)).localeCompare(a.last.slice(0, 7)) || starts(b) - starts(a) || a.name.localeCompare(b.name))
            .slice(0, MOST)
    }, [data, text])

    const pick = (monitor) => {
        if (!monitor) return
        onPick(monitor)
        setText("")
        setOpen(false)
    }

    return (
        <div className="relative w-full" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
            <Icon name="search" className="pointer-events-none absolute left-3 top-2.5 size-5 text-dim" />
            <input
                type="search" className="h-10 w-full rounded bg-white/10 pl-10 pr-3 text-[15px] placeholder:text-dim" placeholder="Search monitors" aria-label="Search monitors by name or state"
                role="combobox" aria-expanded={open && found.length > 0} aria-controls="search-results" aria-activedescendant={found[at] ? `found-${at}` : undefined}
                value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true) }}
                onKeyDown={(e) => {
                    if (e.key == "ArrowDown") { e.preventDefault(); setAt(Math.min(at + 1, found.length - 1)) }
                    if (e.key == "ArrowUp") { e.preventDefault(); setAt(Math.max(at - 1, 0)) }
                    if (e.key == "Enter") pick(found[at])
                    if (e.key == "Escape") setOpen(false)
                }}
            />
            {open && text.trim() != "" && data && (
                <ul id="search-results" role="listbox" className="panel panel-solid absolute inset-x-0 top-full z-20 mt-1 p-1 text-[15px]">
                    {found.map((monitor, i) => (
                        <li key={monitor.id} id={`found-${i}`} role="option" aria-selected={i == at} className={`flex cursor-pointer justify-between gap-3 rounded px-3 py-2 ${i == at ? "bg-white/10" : ""}`} onPointerDown={(e) => { e.preventDefault(); pick(monitor) }} onPointerEnter={() => setAt(i)}>
                            <span className="truncate">{monitor.name}, {monitor.state}</span>
                        </li>
                    ))}
                    {!found.length && <li className="px-3 py-2 text-dim">No match</li>}
                </ul>
            )}
        </div>
    )
}
