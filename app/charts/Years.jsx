"use client"

import React from "react"
import { addDays, daysBetween } from "../lib/dates"

const LEFT = 38, BOTTOM = 20  // px, the same margins as the other charts
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const SLOTS = 366
// Slot of a day counted in a leap year, so the same date lines up in every row
const slotOf = (date) => daysBetween("2024-01-01", `2024${date.slice(4)}`)

// One row per year and one cell per day
function Years({ first, colors, date, onHover, onPick }) {
    const box = React.useRef(null)
    const canvas = React.useRef(null)
    const [size, setSize] = React.useState(null)
    const from = Number(first.slice(0, 4))
    const rows = Number(addDays(first, colors.length - 1).slice(0, 4)) - from + 1

    React.useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
        observer.observe(box.current)
        return () => observer.disconnect()
    }, [])

    React.useEffect(() => {
        if (!size) return
        const { width, height } = size
        const ctx = canvas.current.getContext("2d")
        canvas.current.width = width * devicePixelRatio
        canvas.current.height = height * devicePixelRatio
        ctx.scale(devicePixelRatio, devicePixelRatio)
        const cell = (width - LEFT) / SLOTS, row = (height - BOTTOM) / rows
        ctx.font = `11px ${getComputedStyle(box.current).fontFamily}`
        ctx.fillStyle = "#c3cacd"
        ctx.textBaseline = "middle"
        for (let i = 0; i < rows; i++) ctx.fillText(from + i, 0, (i + 0.5) * row)
        MONTHS.forEach((name, i) => (width > 480 || i % 3 == 0) && ctx.fillText(name, LEFT + slotOf(`2024-${String(i + 1).padStart(2, "0")}-01`) * cell, height - 7))
        colors.forEach((color, i) => {
            const day = addDays(first, i)
            if (!color) return
            ctx.fillStyle = color
            ctx.fillRect(LEFT + slotOf(day) * cell, (day.slice(0, 4) - from) * row + 1, cell + 0.2, row - 2)
        })
        if (date >= first && date <= addDays(first, colors.length - 1)) {
            ctx.strokeStyle = "#fff"
            ctx.lineWidth = 1.5
            ctx.strokeRect(LEFT + slotOf(date) * cell - 1.5, (date.slice(0, 4) - from) * row, cell + 3, row)
        }
    }, [size, first, colors, date, from, rows])

    const under = (e) => {
        const { left, top } = canvas.current.getBoundingClientRect()
        const slot = Math.floor((e.clientX - left - LEFT) / (size.width - LEFT) * SLOTS)
        const row = Math.floor((e.clientY - top) / (size.height - BOTTOM) * rows)
        if (slot < 0 || slot >= SLOTS || row < 0 || row >= rows) return null
        const monthDay = addDays("2024-01-01", slot).slice(4)
        const i = daysBetween(first, `${from + row}${monthDay}`)
        return i >= 0 && i < colors.length ? i : null  // NaN on February 29 of an ordinary year
    }
    return (
        <div ref={box} className="relative h-full w-full" role="img" aria-label="Daily PM2.5, one row per year">
            <canvas ref={canvas} className="absolute inset-0 h-full w-full cursor-pointer" onMouseMove={(e) => onHover(under(e))} onMouseLeave={() => onHover(null)} onClick={(e) => { const i = under(e); if (i != null) onPick(i) }} />
        </div>
    )
}

export default React.memo(Years)
