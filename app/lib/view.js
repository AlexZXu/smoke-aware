"use client"

import React from "react"
import { useSearchParams } from "next/navigation"
import { METRICS } from "../map/scales"
import { isDate } from "./dates"

export const LAYERS = { smoke: "Smoke", fires: "Fires", incidents: "Named fires", wind: "Wind direction" }
const HIDDEN = ["wind"]  // off until asked for
export const RANGES = { day: "Day", week: "Week", year: "Year", all: "All", years: "By year" }
const BASES = ["sharp", "photo", "plain"]

// Everything that decides what is on screen lives in the address, so any view can be linked to
export function useView() {
    const params = useSearchParams()
    const hour = Number(params.get("hour") ?? NaN)
    const layers = params.has("layers") ? params.get("layers").split(",") : Object.keys(LAYERS).filter((name) => !HIDDEN.includes(name))
    const view = {
        date: isDate(params.get("date")) ? params.get("date") : null,  // null is the latest day
        monitor: params.get("monitor"),
        metric: params.get("color") in METRICS ? params.get("color") : "pm25",
        base: BASES.includes(params.get("base")) ? params.get("base") : "sharp",
        hour: Number.isInteger(hour) && hour >= 0 && hour < 24 ? hour : null,
        layers,
        table: params.has("table"),
        charts: params.get("charts") in RANGES ? params.get("charts") : null,  // the range the charts cover, null when closed
    }

    const setView = React.useCallback((changes) => {
        const next = new URLSearchParams(window.location.search)
        for (const [name, value] of Object.entries(changes)) {
            const key = name == "metric" ? "color" : name
            if (value == null || value === false) next.delete(key)
            else next.set(key, value === true ? "1" : String(value))
        }
        const query = next.toString().replaceAll("%2C", ",")
        window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname)
    }, [])

    return [view, setView]
}
