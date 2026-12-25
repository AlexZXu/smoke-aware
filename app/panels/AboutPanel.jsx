"use client"

import Icon from "./icons"

const SOURCES = [
    ["Monitors", [["AirFire", "https://portal.airfire.org"], ["AirNow", "https://www.airnow.gov"], ["WRCC", "https://wrcc.dri.edu"]]],
    ["Smoke and fires", [["NOAA HMS", "https://www.ospo.noaa.gov/products/land/hms.html"], ["NIFC", "https://data-nifc.opendata.arcgis.com"]]],
    ["Weather", [["NOAA NARR", "https://psl.noaa.gov/data/gridded/data.narr.html"], ["Open-Meteo", "https://open-meteo.com"]]],
    ["Air quality ahead", [["Copernicus", "https://atmosphere.copernicus.eu"], ["Open-Meteo", "https://open-meteo.com"]]],
    ["Map", [["NASA GIBS", "https://www.earthdata.nasa.gov/gibs"], ["OpenFreeMap", "https://openfreemap.org"]]],
]
const TERMS = [
    ["Normal", "The middle daily average for that monitor at that time of year, on days without smoke."],
    ["Smoke day", "Smoke overhead, and air worse than 95% of that monitor’s smoke-free days at that time of year."],
    ["Mixing height", "How high air mixes above the ground. When it is low, smoke stays near the surface."],
    ["Forecast", "What our model expected the day before. In 2025 it caught 87% of smoke days, and 51% of those that followed a clear day. It misses most sudden large spikes."],
]
const Out = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="underline decoration-white/40 underline-offset-2 hover:decoration-white">{children}</a>

export default function AboutPanel({ onClose }) {
    return (
        <section aria-label="About" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between pl-4 pr-1.5 pt-1.5">
                <h2 className="py-2 text-[15px] font-semibold leading-5">About Smoke Aware</h2>
                <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" className="size-4" /></button>
            </div>
            <div className="min-h-0 overflow-auto px-4 pb-4 text-[13px] leading-relaxed">
                <p className="pb-4 pt-1">Smoke Aware shows wildfire smoke and air quality across North America since 2010, so that more people can see the smoke around them and how it is changing.</p>
                <dl className="border-t border-white/[0.12] py-3">
                    {TERMS.map(([term, meaning]) => <div key={term} className="py-1.5"><dt className="font-semibold">{term}</dt><dd className="text-dim">{meaning}</dd></div>)}
                </dl>
                <h3 className="border-t border-white/[0.12] pb-1 pt-3 font-semibold">Sources</h3>
                <dl className="pb-3">
                    {SOURCES.map(([what, links]) => (
                        <div key={what} className="flex justify-between gap-4 py-1">
                            <dt className="text-dim">{what}</dt>
                            <dd className="text-right">{links.map(([name, href], i) => <span key={name}>{i > 0 && ", "}<Out href={href}>{name}</Out></span>)}</dd>
                        </div>
                    ))}
                </dl>
                <p className="border-t border-white/[0.12] pt-3">Made by Alexander Xu. <Out href="https://agu.confex.com/agu/agu25/meetingapp.cgi/Paper/1951581">Research</Out>, <Out href="https://github.com/AlexZXu/smoke-aware-data">data</Out>, <a href="mailto:xualex008@gmail.com" className="underline decoration-white/40 underline-offset-2 hover:decoration-white">email</a></p>
            </div>
        </section>
    )
}
