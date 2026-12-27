"use client"

import React from "react"
import { AttributionControl, Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { buildStyle, photoTiles } from "./style"
import { colorOf, weightOf } from "./scales"
import { LAYERS } from "../lib/view"

setWorkerUrl("/maplibre-gl-worker.mjs")

const HOME = { center: [-97, 41], zoom: 2.9 }
const HOVERABLE = ["incidents", "monitors", "fires"]
const DRAWN_BY = { smoke: ["smoke", "smoke-edge"], fires: ["fires"], incidents: ["incidents"], wind: ["wind"] }

const PIN = '<svg viewBox="0 0 24 30" width="24" height="30" aria-hidden="true"><path d="M12 29S2.5 18.5 2.5 11.5a9.5 9.5 0 0119 0C21.5 18.5 12 29 12 29z" fill="#fff" stroke="#1b1e20" stroke-width="1.5"/><circle cx="12" cy="11.5" r="3.5" fill="#1b1e20"/></svg>'

// Place names are drawn on the map in the page's own font
const fontOf = (element) => getComputedStyle(element).fontFamily.split(",")[0].replaceAll(/["']/g, "")

const collection = (features) => ({ type: "FeatureCollection", features })
const point = (longitude, latitude, properties) => ({ type: "Feature", geometry: { type: "Point", coordinates: [longitude, latitude] }, properties })

// A thin arrow pointing north. The style colours and turns it.
function arrowImage() {
    const size = 48
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = size
    const ctx = canvas.getContext("2d")
    ctx.lineWidth = 4
    ctx.lineCap = ctx.lineJoin = "round"
    ctx.beginPath()
    ctx.moveTo(24, 42)
    ctx.lineTo(24, 7)
    ctx.moveTo(14, 18)
    ctx.lineTo(24, 7)
    ctx.lineTo(34, 18)
    ctx.stroke()
    return ctx.getImageData(0, 0, size, size)
}

function triangleImage() {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 40
    const ctx = canvas.getContext("2d")
    ctx.moveTo(20, 4)
    ctx.lineTo(37, 35)
    ctx.lineTo(3, 35)
    ctx.fill()
    return ctx.getImageData(0, 0, 40, 40)
}

function clockwise(ring) {
    let area = 0
    for (let i = 1; i < ring.length; i++) area += (ring[i][0] - ring[i - 1][0]) * (ring[i][1] + ring[i - 1][1])
    return area > 0
}

// Rings drawn the same way round as the first are separate patches. One drawn the other way is a hole.
function polygons(rings) {
    const found = []
    for (const ring of rings) {
        if (!found.length || clockwise(ring) == clockwise(rings[0])) found.push([ring])
        else found.at(-1).push(ring)
    }
    return found
}

function smokeFeatures(smoke) {
    return (smoke?.plumes ?? []).map(({ density, rings }) => ({
        type: "Feature", properties: { density }, geometry: { type: "MultiPolygon", coordinates: polygons(rings) },
    }))
}

const fireFeatures = (smoke) => (smoke?.fires ?? []).map(([lon, lat, count, power]) => point(lon, lat, { count, power: power ?? 0 }))
const incidentFeatures = (smoke) => (smoke?.incidents ?? []).map((item) => point(item.longitude, item.latitude, { index: item.id, acres: item.acres }))

function monitorFeatures(monitors, metric) {
    return monitors.map((monitor) => point(monitor.longitude, monitor.latitude, {
        id: monitor.id,
        color: colorOf(metric, monitor.value),
        weight: weightOf(metric, monitor.value),
        order: monitor.value ?? -999,  // the highest value ends up on top
        ...(monitor.wind != null && monitor.wind_dir != null ? { wind: monitor.wind, wind_dir: monitor.wind_dir } : {}),
    }))
}

export default function Globe({ monitors, smoke, metric, base, photoDate, layers, selected, place, padding, cover, onSelect, onHover }) {
    const container = React.useRef(null)
    const mapRef = React.useRef(null)
    const handlers = React.useRef({})
    handlers.current = { onSelect, onHover }
    const plain = base == "plain"
    const wanted = React.useRef(plain)
    const [loaded, setLoaded] = React.useState(null)  // the style that has finished loading
    // Nothing can be drawn between asking for a style and getting it. Afterwards every effect draws again.
    const styled = loaded != null && loaded == plain

    React.useEffect(() => {
        const map = new MapLibreMap({
            container: container.current, style: buildStyle(plain ? "plain" : "sharp", fontOf(container.current)), ...HOME, zoom: container.current.clientWidth < 1024 ? 1.9 : HOME.zoom,
            minZoom: 1.2, maxZoom: 14, maxPitch: 0, dragRotate: false, attributionControl: false,
        })
        mapRef.current = map
        if (process.env.NODE_ENV != "production") window.smokeMap = map  // for the screenshot script
        map.touchZoomRotate.disableRotation()
        map.addControl(new AttributionControl({ compact: true }), "bottom-right")
        // On a phone the credits start folded behind their button
        if (container.current.clientWidth < 1024) map.once("idle", () => map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"))
        map.on("style.load", () => {
            map.addImage("arrow", arrowImage(), { sdf: true, pixelRatio: 2 })
            map.addImage("triangle", triangleImage(), { sdf: true, pixelRatio: 2 })
            setLoaded(wanted.current)
        })

        const under = ({ x, y }) => {
            const found = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: HOVERABLE.filter((id) => map.getLayer(id)) })
            const distance = (feature) => {
                const at = map.project(feature.geometry.coordinates)
                return Math.hypot(at.x - x, at.y - y) + 100 * HOVERABLE.indexOf(feature.layer.id)
            }
            return found.sort((a, b) => distance(a) - distance(b))[0]
        }
        map.on("mousemove", (e) => {
            const feature = under(e.point)
            map.getCanvas().style.cursor = feature?.layer.id == "monitors" ? "pointer" : ""
            handlers.current.onHover(feature ? { kind: feature.layer.id, properties: feature.properties, x: e.point.x, y: e.point.y } : null)
        })
        map.on("mouseout", () => handlers.current.onHover(null))
        map.on("movestart", () => handlers.current.onHover(null))
        map.on("click", (e) => {
            const feature = under(e.point)
            handlers.current.onSelect(feature?.layer.id == "monitors" ? feature.properties.id : null)
        })
        return () => map.remove()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    React.useEffect(() => {
        if (wanted.current == plain) return
        wanted.current = plain
        mapRef.current.setStyle(buildStyle(plain ? "plain" : "sharp", fontOf(container.current)), { diff: false })
    }, [plain])

    React.useEffect(() => {
        if (styled) mapRef.current.getSource("monitors")?.setData(collection(monitorFeatures(monitors, metric)))
    }, [styled, monitors, metric])

    React.useEffect(() => {
        if (!styled) return
        mapRef.current.getSource("smoke")?.setData(collection(smokeFeatures(smoke)))
        mapRef.current.getSource("fires")?.setData(collection(fireFeatures(smoke)))
        mapRef.current.getSource("incidents")?.setData(collection(incidentFeatures(smoke)))
    }, [styled, smoke])

    React.useEffect(() => {
        const map = mapRef.current
        if (!styled || !map.getLayer("photo")) return
        const show = base == "photo" && photoDate != null
        if (show) map.getSource("photo").setTiles([photoTiles(photoDate)])
        map.setLayoutProperty("photo", "visibility", show ? "visible" : "none")
        // The photo already shows the smoke, so the outlines step back
        map.setLayoutProperty("smoke", "visibility", show || !layers.includes("smoke") ? "none" : "visible")
    }, [styled, base, photoDate, layers])

    React.useEffect(() => {
        if (!styled) return
        for (const name of Object.keys(LAYERS)) {
            for (const id of DRAWN_BY[name]) {
                if (id == "smoke") continue  // set together with the photo
                mapRef.current.setLayoutProperty(id, "visibility", layers.includes(name) ? "visible" : "none")
            }
        }
        if (plain) mapRef.current.setLayoutProperty("smoke", "visibility", layers.includes("smoke") ? "visible" : "none")
    }, [styled, layers, plain])

    React.useEffect(() => {
        if (styled) mapRef.current.setFilter("selected", ["==", ["get", "id"], selected?.id ?? ""])
    }, [styled, selected?.id])

    // Keep the part of the globe that matters clear of the panels that are always there
    const { top, right, bottom, left } = padding
    React.useEffect(() => {
        mapRef.current.easeTo({ padding: { top, right, bottom, left }, duration: 0 })
    }, [top, right, bottom, left])

    // Moves a point to the middle of what the open panel leaves free
    const moveTo = (center, zoom) => {
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        const offset = [(right - cover.right) / 2, (bottom - cover.bottom) / 2]
        mapRef.current.easeTo({ center, zoom: Math.max(mapRef.current.getZoom(), zoom), offset, duration: still ? 0 : 900 })
    }

    const target = selected && `${selected.longitude},${selected.latitude}`
    React.useEffect(() => {
        if (!target) return
        const map = mapRef.current
        const center = target.split(",").map(Number)
        const at = map.project(center)
        const { clientWidth, clientHeight } = map.getContainer()
        const visible = at.x > left && at.x < clientWidth - cover.right && at.y > top && at.y < clientHeight - cover.bottom
        // A monitor clicked on the map is already in view. One picked from a list may not be.
        if (visible && map.getZoom() >= 4) return
        moveTo(center, 5.5)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target])

    // A place gets a pin and a closer look
    React.useEffect(() => {
        if (!place) return
        const center = [place.longitude, place.latitude]
        const pin = Object.assign(document.createElement("div"), { innerHTML: PIN, title: place.name })
        const marker = new Marker({ element: pin, anchor: "bottom" }).setLngLat(center).addTo(mapRef.current)
        moveTo(center, 7)
        return () => marker.remove()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [place])

    // MapLibre sets its own position on the element it is given, so the size comes from the one around it
    return (
        <div className="absolute inset-0 isolate" role="region" aria-label="Map of smoke monitors, smoke and fires">
            <div ref={container} className="h-full w-full" />
        </div>
    )
}
