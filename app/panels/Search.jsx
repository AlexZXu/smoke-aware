"use client"

import React from "react"
import useSWR from "swr"
import Icon from "./icons"
import { fetcher } from "../lib/fetcher"
import { findMonitors, findPlaces } from "../lib/places"

const MOST = { monitors: 5, places: 4, monitorsOnly: 8 }
const WAIT_MS = 250
const loadMonitors = (url) => fetcher(url, { fallback: [] })

// Finds monitors by name, and unless `only` says otherwise, cities and ZIPs too
export default function Search({ only, onPick, onPlace }) {
    const [text, setText] = React.useState("")
    const [settled, setSettled] = React.useState("")  // the text once typing pauses
    const [open, setOpen] = React.useState(false)
    const [at, setAt] = React.useState(0)
    const [locating, setLocating] = React.useState("")
    const list = React.useId()
    const { data } = useSWR(open ? "/api/monitors" : null, loadMonitors, { revalidateOnFocus: false })
    const asking = !only && settled.length > 1
    const { data: places, error, isLoading } = useSWR(asking ? ["places", settled] : null, ([, name]) => findPlaces(name), { revalidateOnFocus: false, shouldRetryOnError: false })

    React.useEffect(() => {
        const timer = setTimeout(() => setSettled(text.trim()), WAIT_MS)
        return () => clearTimeout(timer)
    }, [text])

    const found = React.useMemo(() => findMonitors(data ?? [], text, only ? MOST.monitorsOnly : MOST.monitors), [data, text, only])
    const current = settled == text.trim()
    const cities = current && asking ? places ?? [] : []
    const waiting = !data || (!only && (!current || isLoading))

    // Monitors first so the active option stays put when the places arrive.
    const items = [
        ...found.map((monitor) => ({ key: monitor.id, group: "Monitors", label: `${monitor.name}, ${monitor.state}`, monitor })),
        ...cities.slice(0, MOST.places).map((place) => ({ key: place.name, group: "Places", label: place.name, place })),
    ]

    const pick = (item) => {
        if (!item) return
        if (item.monitor) onPick(item.monitor)
        else onPlace(item.place)
        setText("")
        setOpen(false)
    }
    const locate = () => {
        setLocating("Finding you")
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => { setLocating(""); onPlace({ name: "Your location", latitude: coords.latitude, longitude: coords.longitude }) },
            () => setLocating("Your location is not available"),
            { timeout: 10000, maximumAge: 600000 },
        )
    }

    function onBlur(event) {
        if (event.currentTarget.contains(event.relatedTarget)) return
        setOpen(false)
        setLocating("")
    }

    function onChange(event) {
        setText(event.target.value)
        setAt(0)
        setOpen(true)
        setLocating("")
    }

    function onKeyDown(event) {
        const { key } = event
        if (key == "ArrowDown" || key == "ArrowUp") {
            event.preventDefault()
            setAt(key == "ArrowDown" ? Math.min(at + 1, items.length - 1) : Math.max(at - 1, 0))
        }
        if (key == "Enter") pick(items[at])
        if (key == "Escape") setOpen(false)
    }

    return (
        <div className="relative w-full" onBlur={onBlur}>
            <Icon name="search" className="pointer-events-none absolute left-3 top-2.5 size-4 text-dim" />
            <input
                type="search" role="combobox"
                className={`h-9 w-full rounded-md bg-transparent pl-9 text-sm placeholder:text-dim ${only ? "pr-3" : "pr-10"}`}
                placeholder={only ? "Find a monitor" : "City, ZIP or monitor"}
                aria-label={only ? "Find a monitor" : "Search for a city, ZIP or monitor"}
                aria-expanded={open && items.length > 0} aria-controls={list}
                aria-activedescendant={open && items[at] ? `${list}-${at}` : undefined}
                value={text} onFocus={() => setOpen(true)} onChange={onChange} onKeyDown={onKeyDown}
            />
            {!only && text == "" && <button type="button" className="icon-button absolute right-0 top-0 text-dim hover:text-white" aria-label="Use my location" title="Use my location" onClick={locate}><Icon name="locate" className="size-4" /></button>}
            {locating && <p role="status" className="panel panel-solid absolute inset-x-0 top-full z-20 mt-1 px-3 py-2 text-[13px]">{locating}</p>}
            {open && text.trim() != "" && (
                <ul id={list} role="listbox" className="panel panel-solid absolute inset-x-0 top-full z-20 mt-1 py-1">
                    {items.map((item, i) => (
                        <React.Fragment key={item.group + item.key}>
                            {!only && item.group != items[i - 1]?.group && <li role="presentation" className="px-3 pb-1 pt-1.5 text-xs text-dim">{item.group}</li>}
                            <li id={`${list}-${i}`} role="option" aria-selected={i == at} className={`cursor-pointer truncate px-3 py-2 ${i == at ? "bg-white/10" : ""}`} onPointerDown={(e) => { e.preventDefault(); pick(item) }} onPointerEnter={() => setAt(i)}>{item.label}</li>
                        </React.Fragment>
                    ))}
                    {!items.length && <li className="px-3 py-2 text-dim">{waiting ? "Searching" : error ? "Place search is not available" : "No match"}</li>}
                </ul>
            )}
        </div>
    )
}
