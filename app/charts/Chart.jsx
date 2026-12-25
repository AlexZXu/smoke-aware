"use client"

import React from "react"
import uPlot from "uplot"
import "uplot/dist/uPlot.min.css"
import { hourName } from "../lib/dates"
import { DAY, HOUR } from "./data"

const GRID = "rgb(255 255 255 / 0.1)"
const INK = "#c3cacd"
const AXIS = { left: 38, bottom: 20 }
const WIDEST = 28  // px, so a single day does not turn into slabs

const label = (time, options) => new Date(time * 1000).toLocaleString("en-US", { timeZone: "UTC", ...options })

// Where the x axis is labelled: hours in a day, days in a week, months in a year, years beyond that
function ticks(from, to, width) {
    const days = (to - from) / DAY
    if (days <= 1) {
        const step = width > 330 ? 3 : width > 180 ? 6 : 12
        return Array.from({ length: 24 / step }, (_, i) => [from + i * step * HOUR, hourName(i * step)])
    }
    if (days <= 7) {
        const midnight = Math.ceil(from / DAY) * DAY
        const wide = width / days > 47
        return Array.from({ length: Math.ceil((to - midnight) / DAY) }, (_, i) => midnight + i * DAY).map((time) => [time, `${wide ? `${label(time, { weekday: "short" })} ` : ""}${label(time, { day: "numeric" })}`])
    }

    const start = new Date(from * 1000)
    const found = []
    const every = days <= 400 ? (width > 480 ? 1 : 3) : 12 * Math.ceil(days / 365 * 34 / width)
    for (let i = 0; ; i++) {
        const month = Date.UTC(start.getUTCFullYear(), i, 1) / 1000
        if (month > to) return found
        if (month < from || i % every) continue
        found.push([month, i % 12 == 0 ? label(month, { year: "numeric" }) : label(month, { month: "short" })])
    }
}

// One chart on a regular time grid. Each value covers the time from its own start to the next one's.
// bars: { values, colors }, lines: [{ values, color, width, dash, stepped }], flags: colours drawn as a strip along the bottom
function Chart({ times, step, bars, lines = [], flags, low = 0, high, selected, sync, name, onHover, onPick }) {
    const box = React.useRef(null)
    const plot = React.useRef(null)
    const latest = React.useRef({})
    React.useLayoutEffect(() => {
        latest.current = { selected, onHover, onPick }
    }, [selected, onHover, onPick])

    React.useEffect(() => {
        const element = box.current
        const font = `11px ${getComputedStyle(element).fontFamily}`
        const from = times[0], to = times.at(-1) + step
        const indexAt = (time) => Math.min(times.length - 1, Math.max(0, Math.floor((time - from) / step)))
        const under = (u) => u.cursor.left == null || u.cursor.left < 0 ? null : indexAt(u.posToVal(u.cursor.left, "x"))

        // Canvas pixels. Bars are drawn here so that where several share a pixel the highest one shows.
        const drawBack = (u) => {
            const { ctx, bbox } = u
            const x = (time) => u.valToPos(time, "x", true)
            ctx.save()
            if (latest.current.selected != null) {
                const [start, length] = latest.current.selected
                const left = Math.max(bbox.left, x(start)), right = Math.min(bbox.left + bbox.width, x(start + length))
                ctx.fillStyle = "rgb(255 255 255 / 0.16)"
                if (right > bbox.left && left < bbox.left + bbox.width) ctx.fillRect(left, bbox.top, Math.max(right - left, 2 * devicePixelRatio), bbox.height)
            }
            if (bars) {
                const slot = bbox.width / times.length
                const gap = slot > 5 * devicePixelRatio ? Math.min(2 * devicePixelRatio, slot * 0.25) : slot > 2 * devicePixelRatio ? 1 : 0
                const wide = Math.max(Math.min(slot - gap, WIDEST * devicePixelRatio), 1)
                const shift = gap > 1 ? (slot - wide) / 2 : 0
                const order = bars.values.map((_, i) => i).filter((i) => bars.values[i] != null).sort((a, b) => bars.values[a] - bars.values[b])
                for (const i of order) {
                    const top = u.valToPos(Math.max(bars.values[i], 0), "y", true)
                    ctx.fillStyle = bars.colors[i]
                    ctx.fillRect(x(times[i]) + shift, top, wide, bbox.top + bbox.height - top)
                }
            }
            if (flags) {
                const slot = Math.max(bbox.width / times.length, devicePixelRatio)
                flags.forEach((color, i) => {
                    if (!color) return
                    ctx.fillStyle = color
                    ctx.fillRect(x(times[i]), bbox.top + bbox.height + devicePixelRatio, slot, 3 * devicePixelRatio)
                })
            }
            ctx.restore()
        }

        const { width, height } = element.getBoundingClientRect()
        const u = new uPlot({
            width, height, legend: { show: false }, padding: [6, 4, 0, 0],
            scales: { x: { time: false, range: [from, to] }, y: { range: [low, high] } },
            cursor: {
                y: false, drag: { x: false, y: false }, ...(sync ? { sync: { key: sync, setSeries: false } } : {}),
                dataIdx: (self, series, closest, value) => indexAt(value),
                points: { ...(bars ? { show: false } : {}), size: 7, fill: "#fff" },
            },
            axes: [
                {
                    stroke: INK, font, size: AXIS.bottom, gap: 5, grid: { show: false }, ticks: { show: false },
                    splits: (self) => ticks(from, to, self.width - AXIS.left).map(([time]) => time),
                    values: (self) => ticks(from, to, self.width - AXIS.left).map(([, text]) => text),
                },
                { stroke: INK, font, size: AXIS.left, gap: 6, space: (self, axis, least, most, length) => Math.min(60, Math.max(26, length / 5)), grid: { stroke: GRID, width: 1 }, ticks: { show: false }, values: (self, splits) => splits.map((value) => value.toLocaleString("en-US").replace("-", "−")) },
            ],
            series: [
                {},
                ...(bars ? [{ paths: () => null, points: { show: false } }] : []),
                ...lines.map((line) => ({ stroke: line.color, width: line.width ?? 1.5, dash: line.dash, points: { show: false }, ...(line.stepped ? { paths: uPlot.paths.stepped({ align: 1 }) } : {}) })),
            ],
            hooks: {
                drawAxes: [drawBack],
                setCursor: [(self) => latest.current.onHover?.(under(self))],
            },
        }, [times, ...(bars ? [bars.values] : []), ...lines.map((line) => line.values)], element)
        plot.current = u

        const click = () => { const i = under(u); if (i != null) latest.current.onPick?.(i) }
        u.over.addEventListener("click", click)
        if (latest.current.onPick) u.over.style.cursor = "pointer"
        const observer = new ResizeObserver(([entry]) => u.setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
        observer.observe(element)
        return () => { observer.disconnect(); u.destroy(); latest.current.onHover?.(null) }
    }, [times, step, bars, lines, flags, low, high, sync])

    const [start, length] = selected ?? []
    React.useEffect(() => { plot.current?.redraw(false, false) }, [start, length])

    // The plot sits on top of the box rather than inside its flow, so it can shrink again
    return <div className="relative h-full w-full" role="img" aria-label={name}><div ref={box} className="absolute inset-0 overflow-hidden" /></div>
}

export default React.memo(Chart)
