'use client'

import { MapContainer, TileLayer, useMap, Marker, Popup } from 'react-leaflet'
import React from 'react'
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { useRouter } from 'next/navigation'

const icon = L.icon({ iconUrl: "/images/marker-icon-red.png", iconSize: [18, 30], iconAnchor: [9, 30] });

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

export default function LeafletMap({ data, loaded, zoom, pinType, center, className = "" }) {
    const router = useRouter();

    return (
        <div className={`relative isolate h-full w-full overflow-hidden rounded-xl border border-slate-800 ${className}`}>
            <MapContainer center={center} zoom={zoom} scrollWheelZoom={true} className="h-full w-full">
                <ResizeHandler />
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {
                    (loaded && Array.isArray(data)) && data.map((item) => (
                        <Marker position={[item.latitude, item.longitude]} icon={icon} key={item.stationId}>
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
                                        <button className="mt-2 rounded-lg bg-sky-600 px-4 py-1 text-center font-semibold text-white hover:bg-sky-500" onClick={() => router.push(`/smoke/${item.stationId}`)}>
                                            View Hourly
                                        </button>
                                    </div>
                                }
                            </Popup>
                        </Marker>
                    ))
                }
            </MapContainer>
        </div>
    )
}
