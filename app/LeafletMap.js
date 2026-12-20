'use client'

import { MapContainer, TileLayer, useMap, CircleMarker, Popup } from 'react-leaflet'
import React from 'react'
import "leaflet/dist/leaflet.css"
import { useRouter } from 'next/navigation'

// EPA's AQI colors by daily PM2.5 (ug/m3, 2024 breakpoints)
const AQI_COLORS = [[225.5, "#7e0023"], [125.5, "#8f3f97"], [55.5, "#ff0000"], [35.5, "#ff7e00"], [9.1, "#ffff00"], [-Infinity, "#00e400"]]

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

export default function LeafletMap({ data, loaded, zoom, pinType, center, dateQuery, className = "" }) {
    const router = useRouter();

    return (
        <div className={`relative isolate h-full w-full overflow-hidden rounded-xl border border-slate-800 ${className}`}>
            <MapContainer center={center} zoom={zoom} scrollWheelZoom={true} preferCanvas={true} className="h-full w-full">
                <ResizeHandler />
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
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
