"use client"

import React from "react"
import { useSearchParams } from "next/navigation"
import { METRICS } from "../map/scales"
import { isDate } from "./dates"

export const LAYERS = { smoke: "Smoke", fires: "Fires", incidents: "Named fires", wind: "Wind direction" }
const HIDDEN = ["wind"]  // off until asked for
export const RANGES = { day: "Day", week: "Week", year: "Year", all: "All", years: "By year" }
const PANELS = ["data", "about"]
const BASES = ["sharp", "photo", "plain"]

// "42.19,-122.71,Ashland, Oregon"
function placeFrom(text) {
    const [latitude, longitude, ...name] = (text ?? "").split(",")
    const place = { latitude: parseFloat(latitude), longitude: parseFloat(longitude), name: name.join(",") }
    return Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180 && place.name ? place : null
}
// Two decimals are about a kilometre, enough to find the monitors around a place without giving away an address
export const placeText = ({ latitude, longitude, name }) => `${latitude.toFixed(2)},${longitude.toFixed(2)},${name}`

// Everything that decides what is on screen lives in the address, so any view can be linked to
export function useView() {
    const params = useSearchParams()
    const hour = Number(params.get("hour") ?? NaN)
    const layers = params.has("layers") ? params.get("layers").split(",") : Object.keys(LAYERS).filter((name) => !HIDDEN.includes(name))
    const place = params.get("place")
    const view = {
        place: React.useMemo(() => placeFrom(place), [place]),
        panel: PANELS.includes(params.get("panel")) ? params.get("panel") : null,
        date: isDate(params.get("date")) ? params.get("date") : null,  // null is the last full day
        monitor: params.get("monitor"),
        metric: params.get("color") in METRICS && !METRICS[params.get("color")].hidden ? params.get("color") : "pm25",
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
