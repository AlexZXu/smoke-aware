"use client"

import React from "react"
import dynamic from "next/dynamic"
import useSWR from "swr"
import { Public_Sans } from "next/font/google"
import AboutPanel from "./panels/AboutPanel"
import DataPanel from "./panels/DataPanel"
import DateBar from "./panels/DateBar"
import LayersPanel from "./panels/LayersPanel"
import MonitorPanel from "./panels/MonitorPanel"
import { Ranking } from "./panels/MonitorList"
import PlacePanel from "./panels/PlacePanel"
import Search from "./panels/Search"
import TablePanel from "./panels/TablePanel"
import Icon from "./panels/icons"
import { METRICS, SMOKE, format, measure, stepOf } from "./map/scales"
import { photoTiles } from "./map/style"
import { placeText, useView } from "./lib/view"
import { addDays } from "./lib/dates"

const publicSans = Public_Sans({ subsets: ["latin", "latin-ext"] })
const Globe = dynamic(() => import("./map/Globe"), { ssr: false })

const NONE = []
const PHOTO_TRIES = 4

async function fetcher(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url} returned ${res.status}`)
    return res.json()
}

// NASA posts a day's photo some hours after the satellite passes, so step back to the last one there is
async function findPhoto([, date]) {
    for (let back = 0; back < PHOTO_TRIES; back++) {
        const day = addDays(date, -back)
        const tile = photoTiles(day).replace("{z}/{y}/{x}", "3/3/2")
        const res = await fetch(tile).catch(() => null)
        if (res?.ok) return { date: day, exact: back == 0 }
    }
    return { date: null }
}

function useWide() {
    const [wide, setWide] = React.useState(true)
    React.useEffect(() => {
        const query = window.matchMedia("(min-width: 1024px)")
        const update = () => setWide(query.matches)
        update()
        query.addEventListener("change", update)
        return () => query.removeEventListener("change", update)
    }, [])
    return wide
}

function Tooltip({ hover, monitors, smoke, metric }) {
    if (!hover) return null
    const { kind, properties, x, y } = hover
    let title, lines, value
    if (kind == "monitors") {
        const monitor = monitors.find((item) => item.id == properties.id)
        if (!monitor) return null
        title = monitor.state ? `${monitor.name}, ${monitor.state}` : monitor.name
        value = format(metric, monitor.value)
        lines = [stepOf(metric, monitor.value)?.[2] ?? METRICS[metric].label]
        if (monitor.smoke > 0) lines.push(`${SMOKE[monitor.smoke]} smoke overhead`)
    }
    else if (kind == "incidents") {
        const item = smoke?.incidents?.find((incident) => incident.id == properties.index)
        if (!item) return null
        title = `${item.name}, ${item.state}`
        lines = [`${item.type == "RX" ? "Prescribed burn" : "Wildfire"}, ${item.acres.toLocaleString("en-US")} acres`]
        if (item.contained != null) lines.push(`${item.contained}% contained`)
    }
    else {
        title = "Fire seen by satellite"
        lines = [`${properties.count} ${properties.count == 1 ? "detection" : "detections"} here that day`]
        if (properties.power) lines.push(`Strongest ${properties.power.toLocaleString("en-US")} MW`)
    }
    const right = x > window.innerWidth - 260
    return (
        <div className="panel panel-solid pointer-events-none absolute z-10 max-w-64 px-3 py-2 text-[13px] leading-relaxed" style={{ top: Math.min(y + 14, window.innerHeight - 110), ...(right ? { right: window.innerWidth - x + 12 } : { left: x + 12 }) }}>
            <div className={value ? "text-dim" : "font-semibold"}>{title}</div>
            {value && <div className="text-xl font-semibold leading-7">{value}</div>}
            {lines.map((line) => <div key={line}>{line}</div>)}
        </div>
    )
}

export default function App() {
    const [view, setView] = useView()
    const [hover, setHover] = React.useState(null)
    const [sheet, setSheet] = React.useState(null)  // the panel a phone has open, "layers" or "list"
    const wide = useWide()

    const { data: timeline, error: timelineError } = useSWR("/api/timeline", fetcher, { revalidateOnFocus: false })
    const latest = timeline?.latest
    const date = view.date ?? latest
    const live = date != null && date == latest
    const { data: day, error, isLoading } = useSWR(date ? `/api/day/${date}` : null, fetcher, { keepPreviousData: true, revalidateOnFocus: false })
    // Fetch the next day early so playing through days does not stutter
    useSWR(date && date < latest ? `/api/day/${addDays(date, 1)}` : null, fetcher, { revalidateOnFocus: false })
    const { data: photo } = useSWR(view.base == "photo" && date ? ["photo", date] : null, findPhoto, { keepPreviousData: true, revalidateOnFocus: false })
    const { data: known } = useSWR(view.monitor ? "/api/monitors" : null, fetcher, { revalidateOnFocus: false })

    const { data: history, isLoading: historyLoading } = useSWR(view.monitor ? `/api/history/${view.monitor}` : null, fetcher, { revalidateOnFocus: false })

    const monitors = React.useMemo(() => measure(day?.monitors ?? NONE, view.metric, view.hour, live && day?.date == latest), [day, view.metric, view.hour, live, latest])
    const selected = monitors.find((monitor) => monitor.id == view.monitor)
    const info = known?.find((monitor) => monitor.id == view.monitor)

    const onDate = React.useCallback((next) => setView({ date: next == latest ? null : next }), [setView, latest])
    const onHour = React.useCallback((hour) => setView({ hour }), [setView])
    // While downloading, a click on the map chooses the monitor to download. Clicking on nothing closes whatever is open.
    const keep = view.panel == "data" ? "data" : null
    const onSelect = React.useCallback((id) => {
        setView({ monitor: id, panel: keep, ...(id == null && !keep ? { place: null, charts: null } : {}) })
        setSheet(null)
    }, [setView, keep])
    const onPlace = React.useCallback((place) => {
        setView({ place: placeText(place), monitor: null, charts: null, panel: null })
        setSheet(null)
    }, [setView])
    const layerKey = view.layers.join()
    const layers = React.useMemo(() => layerKey.split(","), [layerKey])

    const charts = view.monitor != null && !view.panel && latest ? view.charts : null
    const open = view.monitor != null || view.place != null || view.panel != null
    // px, the width of the right panel. Charts need more of it than numbers do.
    const side = charts ? Math.round(Math.min(460, Math.max(380, window.innerWidth * 0.32))) : view.panel ? 320 : 284
    const padding = wide ? { top: 0, left: 280, right: side + 16, bottom: 40 } : { top: 64, left: 0, right: 0, bottom: open ? 380 : 90 }
    const failed = error ?? timelineError
    const onClose = React.useCallback(() => setView({ table: null }), [setView])

    const layersPanel = <LayersPanel monitors={monitors} metric={view.metric} base={view.base} layers={layers} smoke={day?.smoke} photo={photo ?? {}} onView={setView} />
    const monitorPanel = <MonitorPanel id={view.monitor} monitor={selected} info={info} date={date} hour={view.hour} live={live} latest={latest} history={history} historyLoading={historyLoading} charts={charts} fetcher={fetcher} onView={setView} onBack={view.place && (() => setView({ monitor: null }))} onClose={() => setView({ monitor: null, charts: null, place: null })} />
    const dateBar = <DateBar timeline={timeline} date={date} hour={view.hour} loading={isLoading} onDate={onDate} onHour={onHour} />
    const onPanel = (panel) => { setView({ panel: view.panel == panel ? null : panel }); setSheet(null) }
    const closePanel = () => setView({ panel: null })
    const openPanel = view.panel == "about" ? <AboutPanel onClose={closePanel} />
        : view.panel == "data" ? latest && <DataPanel monitor={info} date={date} latest={latest} onSelect={onSelect} onClose={closePanel} />
        : view.monitor != null ? monitorPanel
        : view.place && <PlacePanel place={view.place} monitors={monitors} hour={view.hour} live={live} onSelect={onSelect} onClose={() => setView({ place: null })} />
    const tabs = [["data", "Download data", "download"], ["about", "About", "info"]].map(([name, label, icon]) => (
        <button key={name} type="button" aria-pressed={view.panel == name} className="flex h-9 items-center justify-center gap-2 rounded-lg px-3 font-medium hover:bg-white/10 aria-pressed:bg-white/[0.16] max-[1023px]:h-10 max-[1023px]:flex-1" onClick={() => onPanel(name)}><Icon name={icon} className="size-4" />{label}</button>
    ))
    const listPanel = (
        <>
            <h2 className="px-4 pb-2 pt-3.5 text-[15px] font-semibold leading-5">Highest {view.metric == "pm25" ? "PM2.5" : METRICS[view.metric].label.toLowerCase()}</h2>
            {failed ? <p className="flex-1 px-4 py-3">Could not load this day.</p>
                : day && !isLoading && !monitors.length ? <p className="flex-1 px-4 py-3">No readings on this day.</p>
                : <Ranking monitors={monitors} metric={view.metric} selected={view.monitor} onSelect={onSelect} />}
            <button type="button" className="row !h-10 rounded-b-xl border-t border-white/[0.12] text-dim" onClick={() => setView({ table: true })}>All monitors<Icon name="right" className="ml-auto size-3.5 text-dim" /></button>
        </>
    )

    return (
        <main className={`map-page fixed inset-0 overflow-hidden bg-space text-white antialiased ${publicSans.className}`}>
            <Globe monitors={monitors} smoke={day?.smoke} metric={view.metric} base={view.base} photoDate={photo?.date} layers={layers} selected={selected ?? info} place={view.place} padding={padding} onSelect={onSelect} onHover={setHover} />
            <Tooltip hover={hover} monitors={monitors} smoke={day?.smoke} metric={view.metric} />

            {wide ? (
                <>
                    <div className="panel absolute left-4 top-4 z-10 flex max-h-[calc(100%-32px)] w-64 flex-col">
                        <h1 className="flex items-center gap-2.5 px-4 pb-3 pt-3.5 text-base font-semibold leading-6"><img src="/icon.svg" alt="" className="size-6" />Smoke Aware</h1>
                        <div className="mx-3 mb-1 rounded-md bg-white/[0.09]"><Search onPick={(monitor) => onSelect(monitor.id)} onPlace={onPlace} /></div>
                        <div className="min-h-0 overflow-auto">{layersPanel}</div>
                    </div>
                    <nav aria-label="More" className="panel absolute left-[284px] top-4 z-10 flex gap-1 p-1">{tabs}</nav>
                    <div className="panel absolute right-4 top-4 flex flex-col" style={{ width: side, maxHeight: "calc(100% - 80px)", height: charts ? 820 : open ? "auto" : 527 }}>{open ? openPanel : listPanel}</div>
                    <div className="pointer-events-none absolute bottom-4 left-[288px] z-10 flex justify-center" style={{ right: side + 32 }}><div className="pointer-events-auto w-[340px] max-w-full">{dateBar}</div></div>
                </>
            ) : (
                <>
                    <div className="panel absolute inset-x-2 top-2 z-10 flex items-center p-1">
                        <Search onPick={(monitor) => onSelect(monitor.id)} onPlace={onPlace} />
                        <button type="button" className="icon-button" aria-label="Layers" aria-expanded={sheet == "layers"} onClick={() => setSheet(sheet == "layers" ? null : "layers")}><Icon name="layers" /></button>
                        <button type="button" className="icon-button" aria-label="Highest readings" aria-expanded={sheet == "list"} onClick={() => setSheet(sheet == "list" ? null : "list")}><Icon name="list" /></button>
                    </div>
                    <div className="pointer-events-none absolute inset-x-2 bottom-2 top-[66px] flex flex-col justify-end gap-2 [&>*]:pointer-events-auto">
                        {sheet && (
                            <div className="panel panel-solid flex min-h-0 flex-1 flex-col">
                                {sheet == "layers" ? <><div className="min-h-0 overflow-auto">{layersPanel}</div><nav aria-label="More" className="flex shrink-0 gap-1 border-t border-white/[0.12] p-1">{tabs}</nav></> : listPanel}
                            </div>
                        )}
                        {open && !sheet && <div className={`panel flex min-h-0 flex-col ${charts ? "panel-solid flex-1" : view.panel ? "panel-solid max-h-full" : "max-h-[50%]"}`}>{openPanel}</div>}
                        {dateBar}
                    </div>
                </>
            )}
            {view.table && <TablePanel monitors={monitors} date={date} onSelect={(id) => { onSelect(id); onClose() }} onClose={onClose} />}
        </main>
    )
}
