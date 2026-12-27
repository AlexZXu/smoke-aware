"use client"

import React from "react"
import Icon from "./icons"
import { FIRST_DAY, hourName, addDays, daysBetween, toTime } from "../lib/dates"

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const FIRST_MONTH = FIRST_DAY.slice(0, 7)
const FIRST_YEAR = Number(FIRST_DAY.slice(0, 4))
const MIN_MONITORS = 100  // before 2014 only a handful of monitors reported, too few to tint a day by
const STEP_MS = 900
const CELLS = 42  // six weeks, the most a month can touch, so every month is the same height
// Share of monitors at 35.5 µg/m³ or more, and the tint it gives a day
const TINTS = [[0.15, "#f58a45", "#14191d"], [0.07, "#bd5f27"], [0.03, "#84482a"], [0.01, "#543a2d"]]

const TOGGLE = "ml-1 h-9 rounded-sm px-2.5 text-[13px] font-medium hover:bg-white/10 aria-pressed:bg-white/[0.16]"

const pad = (number) => String(number).padStart(2, "0")
const dayName = (date, options) => new Date(toTime(date)).toLocaleDateString("en-US", { timeZone: "UTC", ...options })

function shareOn(timeline, date) {
    const i = daysBetween(timeline.first ?? FIRST_DAY, date)
    const monitors = timeline.monitors?.[i] ?? 0
    return monitors >= MIN_MONITORS ? timeline.unhealthy[i] / monitors : null
}

function smokiest(timeline, year) {
    const first = `${year}-01-01`
    const candidates = Array.from({ length: daysBetween(first, `${year + 1}-01-01`) }, (_, i) => addDays(first, i))
        .map((date) => ({ date, share: shareOn(timeline, date) }))
        .filter(({ share }) => share >= 0.03)
        .sort((a, b) => b.share - a.share)

    // A long event would otherwise fill the list with neighbouring days.
    const peaks = []
    for (const day of candidates) {
        if (peaks.some((other) => Math.abs(daysBetween(other.date, day.date)) < 7)) continue
        peaks.push(day)
        if (peaks.length == 4) break
    }
    return peaks
}

function Calendar({ timeline, date, onPick }) {
    const [month, setMonth] = React.useState(date.slice(0, 7))
    const [year, number] = month.split("-").map(Number)
    const first = `${month}-01`
    const next = number == 12 ? `${year + 1}-01` : `${year}-${pad(number + 1)}`
    const previous = number == 1 ? `${year - 1}-12` : `${year}-${pad(number - 1)}`
    const lead = new Date(toTime(first)).getUTCDay()
    const days = Array.from({ length: daysBetween(first, `${next}-01`) }, (_, i) => addDays(first, i))
    const lastMonth = timeline.latest.slice(0, 7)
    const years = Array.from({ length: Number(lastMonth.slice(0, 4)) - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i)
    const go = (name) => setMonth(name > lastMonth ? lastMonth : name < FIRST_MONTH ? FIRST_MONTH : name)
    const peaks = React.useMemo(() => smokiest(timeline, year), [timeline, year])

    return (
        <div className="panel absolute bottom-full left-1/2 mb-2 w-[19rem] max-w-[calc(100vw-1rem)] -translate-x-1/2 p-3" role="dialog" aria-label="Choose a day">
            <div className="flex items-center gap-1">
                <button type="button" className="icon-button" aria-label="Previous month" disabled={month <= FIRST_MONTH} onClick={() => go(previous)}><Icon name="left" className="size-4" /></button>
                <select aria-label="Month" className="select flex-1" value={number} onChange={(e) => go(`${year}-${pad(e.target.value)}`)}>
                    {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
                </select>
                <select aria-label="Year" className="select" value={year} onChange={(e) => go(`${e.target.value}-${pad(number)}`)}>
                    {years.map((name) => <option key={name}>{name}</option>)}
                </select>
                <button type="button" className="icon-button" aria-label="Next month" disabled={month >= lastMonth} onClick={() => go(next)}><Icon name="right" className="size-4" /></button>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-0.5 text-center">
                {["S", "M", "T", "W", "T", "F", "S"].map((name, i) => <span key={i} className="pb-1 text-xs text-dim" aria-hidden="true">{name}</span>)}
                {Array.from({ length: lead }, (_, i) => <span key={`gap-${i}`} />)}
                {days.map((day) => {
                    const share = shareOn(timeline, day)
                    const [, background, color] = TINTS.find(([low]) => share >= low && share != null) ?? []
                    return (
                        <button
                            key={day} type="button" disabled={day > timeline.latest} aria-pressed={day == date}
                            aria-label={`${dayName(day, { month: "long", day: "numeric" })}${share == null ? "" : `, ${Math.round(share * 100)}% of monitors unhealthy`}`}
                            className={`h-8 rounded-[2px] text-[13px] tabular-nums disabled:opacity-25 ${day == date ? "outline outline-2 outline-white" : "hover:outline hover:outline-1 hover:outline-white/60"}`}
                            style={{ background, color }} onClick={() => onPick(day)}
                        >{Number(day.slice(8))}</button>
                    )
                })}
                {Array.from({ length: CELLS - lead - days.length }, (_, i) => <span key={`after-${i}`} className="h-8" />)}
            </div>
            <div className={`mt-3 border-t border-white/[0.12] pt-2.5 ${peaks.length ? "" : "invisible"}`}>
                <h3 className="mb-1 px-1 text-xs font-medium text-dim">Smokiest days of {year}</h3>
                <div className="grid min-h-8 grid-cols-4 gap-1">
                    {peaks.map((day) => <button key={day.date} type="button" className="rounded-sm py-1.5 text-[13px] hover:bg-white/10" onClick={() => onPick(day.date)}>{dayName(day.date, { month: "short", day: "numeric" })}</button>)}
                </div>
            </div>
        </div>
    )
}

export default function DateBar({ timeline, home, date, hour, loading, onDate, onHour }) {
    const [playing, setPlaying] = React.useState(false)
    const [open, setOpen] = React.useState(false)
    const box = React.useRef(null)
    const hourly = hour != null
    const latest = date == timeline?.latest

    // Wait for a day to arrive before moving on to the next
    React.useEffect(() => {
        if (!playing || loading) return
        const timer = setTimeout(() => {
            if (hourly) onHour((hour + 1) % 24)
            else if (date < timeline.latest) onDate(addDays(date, 1))
            else setPlaying(false)
        }, STEP_MS)
        return () => clearTimeout(timer)
    }, [playing, loading, hourly, hour, date, timeline, onDate, onHour])

    React.useEffect(() => {
        if (!open) return
        const close = (event) => {
            const outside = event.type == "pointerdown" && !box.current.contains(event.target)
            if (outside || event.key == "Escape") setOpen(false)
        }
        window.addEventListener("keydown", close)
        window.addEventListener("pointerdown", close)
        return () => {
            window.removeEventListener("keydown", close)
            window.removeEventListener("pointerdown", close)
        }
    }, [open])

    if (!timeline || !date) return <div className="panel h-[46px] w-full" />
    return (
        <section ref={box} aria-label="Date" className="relative z-10 w-full">
            {open && <Calendar timeline={timeline} date={date} onPick={(day) => { onDate(day); setOpen(false) }} />}
            <div className="panel">
                {/* Above the buttons, because the bar grows upwards and they should stay under the pointer */}
                {hourly && (
                    <div className="flex items-center gap-3 border-b border-white/[0.12] px-4 py-2">
                        <input type="range" min="0" max="23" value={hour} aria-label="Hour" aria-valuetext={hourName(hour)} className="min-w-0 flex-1 accent-white" onChange={(e) => onHour(Number(e.target.value))} />
                        <span className="w-12 text-right text-[13px] tabular-nums">{hourName(hour)}</span>
                    </div>
                )}
                <div className="flex items-center justify-between p-1">
                    <button type="button" className="icon-button" aria-label={playing ? "Pause" : hourly ? "Play the day" : "Play day by day"} onClick={() => setPlaying(!playing)}><Icon name={playing ? "pause" : "play"} className="size-4" /></button>
                    <button type="button" className="icon-button" aria-label="Previous day" disabled={date <= FIRST_DAY} onClick={() => onDate(addDays(date, -1))}><Icon name="left" className="size-4" /></button>
                    <button type="button" className="flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm font-medium hover:bg-white/10" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
                        <span><span className="max-[460px]:hidden min-[1024px]:max-[1150px]:hidden">{dayName(date, { weekday: "short" })}, </span>{dayName(date, { month: "short", day: "numeric", year: "numeric" })}</span>
                        <Icon name="down" className="size-3.5 text-dim" />
                    </button>
                    <button type="button" className="icon-button" aria-label="Next day" disabled={date >= timeline.latest} onClick={() => onDate(addDays(date, 1))}><Icon name="right" className="size-4" /></button>
                    {home < timeline.latest && <button type="button" className={TOGGLE} aria-pressed={latest} onClick={() => onDate(latest ? home : timeline.latest)}>Latest</button>}
                    <button type="button" className={TOGGLE} aria-pressed={hourly} onClick={() => onHour(hourly ? null : 12)}>Hourly</button>
                </div>
            </div>
        </section>
    )
}
