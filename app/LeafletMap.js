'use client'

import { MapContainer, TileLayer, useMap, CircleMarker, Popup, Pane, Polygon } from 'react-leaflet'
import React from 'react'
import "leaflet/dist/leaflet.css"
import { useRouter } from 'next/navigation'

// EPA's AQI colors by daily PM2.5 (ug/m3, 2024 breakpoints)
const AQI_COLORS = [[225.5, "#7e0023"], [125.5, "#8f3f97"], [55.5, "#ff0000"], [35.5, "#ff7e00"], [9.1, "#ffff00"], [-Infinity, "#00e400"]]

// NOAA's analysts grade smoke by how thick it looks from orbit. Thicker outlines sit inside
// thinner ones, so the shading adds up.
const SMOKE_OPACITY = { light: 0.2, medium: 0.3, heavy: 0.4 }

function aqiColor(mean) {
    if (typeof mean != "number") return "#94a3b8"
    return AQI_COLORS.find(([low]) => mean >= low)[1]
}

// Leaflet only measures its container once; re-measure whenever the container
// changes size (responsive layout, expand/collapse, drawer open, etc.).
function ResizeHandler() {
    const map = useMap();

    React.useEffect(() => {
        const container = map.getContainer();
        const observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(container);
        return () => observer.disconnect();
    }, [map]);

    return null;
}

export default function LeafletMap({ data, loaded, zoom, pinType, center, dateQuery, smoke, className = "" }) {
    const router = useRouter();

    return (
        <div className={`relative isolate h-full w-full overflow-hidden rounded-xl border border-slate-800 ${className}`}>
            <MapContainer center={center} zoom={zoom} scrollWheelZoom={true} preferCanvas={true} className="h-full w-full">
                <ResizeHandler />
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {/* Its own pane keeps smoke under the monitors however late it loads */}
                <Pane name="smoke" style={{ zIndex: 350 }}>
                    {
                        (smoke?.plumes ?? []).map((plume, i) => (
                            <Polygon positions={plume.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]))} interactive={false} pathOptions={{ color: "#334155", weight: 0.5, fillColor: "#334155", fillOpacity: SMOKE_OPACITY[plume.density] }} key={`${smoke.date}-${i}`} />
                        ))
                    }
                    {
                        (smoke?.fires ?? []).map(([lon, lat]) => (
                            <CircleMarker center={[lat, lon]} radius={1.5} interactive={false} pathOptions={{ stroke: false, fillColor: "#b91c1c", fillOpacity: 0.85 }} key={`${smoke.date}-${lon}-${lat}`} />
                        ))
                    }
                </Pane>
                {
                    (smoke?.incidents ?? []).map((item) => (
                        <CircleMarker center={[item.latitude, item.longitude]} radius={6} pathOptions={{ color: "#111827", weight: 1.5, fillOpacity: 0 }} key={item.id}>
                            <Popup>
                                <div className="font-bold text-slate-950">
                                    {item.name}, {item.state}
                                </div>
                                <div className="text-gray-700">
                                    {item.type == "RX" ? "Prescribed burn" : "Wildfire"}, {item.acres.toLocaleString()} acres
                                    {item.contained != null && `, ${item.contained}% contained`}
                                </div>
                            </Popup>
                        </CircleMarker>
                    ))
                }
                {
                    (loaded && Array.isArray(data)) && data.map((item) => (
                        <CircleMarker center={[item.latitude, item.longitude]} radius={5} pathOptions={{ color: "#1e293b", weight: 1, fillColor: aqiColor(item.ConcentrationMean), fillOpacity: 0.9 }} key={item.stationId}>
                            <Popup>
                                {
                                    pinType == "basic" ?
                                    <div className="font-bold text-slate-950">
                                        {item.name}
                                    </div>
                                    :
                                    <div className="flex flex-col">
                                        <div className="font-bold text-slate-950">
                                            {item.name}
                                        </div>
                                        <div className="text-gray-700">
                                            id: {item.stationId}
                                        </div>
                                        <button className="mt-2 rounded-lg bg-sky-600 px-4 py-1 text-center font-semibold text-white hover:bg-sky-500" onClick={() => router.push(`/smoke/${item.stationId}${dateQuery ? `?${dateQuery}` : ""}`)}>
                                            View Hourly
                                        </button>
                                    </div>
                                }
                            </Popup>
                        </CircleMarker>
                    ))
                }
            </MapContainer>
        </div>
    )
}
