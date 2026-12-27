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
import { DesktopLayout, PanelTabs, PhoneLayout, Tooltip, useMapLayout } from "./map/Overlays"
import { METRICS, measure } from "./map/scales"
import { findPhoto } from "./map/style"
import { placeText, useView } from "./lib/view"
import { addDays, lastFullDay } from "./lib/dates"
import { fetcher } from "./lib/fetcher"

const publicSans = Public_Sans({ subsets: ["latin", "latin-ext"] })
const Globe = dynamic(() => import("./map/Globe"), { ssr: false })
const NONE = []
const CACHE = { revalidateOnFocus: false }
const KEEP_PREVIOUS = { ...CACHE, keepPreviousData: true }

function useMapData(view) {
    const { data: timeline, error: timelineError } = useSWR("/api/timeline", fetcher, CACHE)
    const latest = timeline?.latest
    const home = timeline && lastFullDay(timeline)
    const date = view.date ?? home
    const live = date != null && date == latest
    const { data: day, error, isLoading } = useSWR(date ? `/api/day/${date}` : null, fetcher, KEEP_PREVIOUS)
    // Fetch the next day early so playing through days does not stutter
    useSWR(date && date < latest ? `/api/day/${addDays(date, 1)}` : null, fetcher, CACHE)
    const { data: photo } = useSWR(view.base == "photo" && date ? ["photo", date] : null, findPhoto, KEEP_PREVIOUS)
    const { data: known } = useSWR(view.monitor ? "/api/monitors" : null, fetcher, CACHE)
    const { data: history, isLoading: historyLoading } = useSWR(view.monitor ? `/api/history/${view.monitor}` : null, fetcher, CACHE)

    const monitors = React.useMemo(
        () => measure(day?.monitors ?? NONE, view.metric, view.hour, live && day?.date == latest),
        [day, view.metric, view.hour, live, latest],
    )
    const selected = monitors.find((monitor) => monitor.id == view.monitor)
    const info = known?.find((monitor) => monitor.id == view.monitor)
    return {
        timeline, latest, home, date, live, day, photo, monitors, selected, info, history, historyLoading,
        isLoading, failed: error ?? timelineError,
    }
}

function Details({ view, data, charts, onSelect, onView }) {
    const { day, date, latest, live, info, selected, history, historyLoading, monitors } = data
    const closePanel = () => onView({ panel: null })

    if (view.panel == "about") return <AboutPanel onClose={closePanel} />
    if (view.panel == "data") {
        return latest && <DataPanel monitor={info} date={date} latest={latest} onSelect={onSelect} onClose={closePanel} />
    }
    if (view.monitor != null) {
        return (
            <MonitorPanel
                id={view.monitor} monitor={selected} info={info} loading={!day} date={date} hour={view.hour} live={live} latest={latest}
                history={history} historyLoading={historyLoading} charts={charts} onView={onView}
                onBack={view.place && (() => onView({ monitor: null }))}
                onClose={() => onView({ monitor: null, charts: null, place: null })}
            />
        )
    }
    return (
        <PlacePanel
            place={view.place} monitors={monitors} loading={!day} hour={view.hour} live={live}
            onSelect={onSelect} onClose={() => onView({ place: null })}
        />
    )
}

function HighestReadings({ view, data, onSelect, onShowAll }) {
    const { day, isLoading, failed, monitors } = data
    const label = view.metric == "pm25" ? "PM2.5" : METRICS[view.metric].label.toLowerCase()
    return (
        <>
            <h2 className="px-4 pb-2 pt-3.5 text-[15px] font-semibold leading-5">Highest {label}</h2>
            {failed ? <p className="flex-1 px-4 py-3">Could not load this day.</p>
                : day && !isLoading && !monitors.length ? <p className="flex-1 px-4 py-3">No readings on this day.</p>
                : <Ranking monitors={monitors} metric={view.metric} selected={view.monitor} onSelect={onSelect} />}
            <button type="button" className="row !h-10 rounded-b-xl border-t border-white/[0.12] text-dim" onClick={onShowAll}>
                All monitors<Icon name="right" className="ml-auto size-3.5 text-dim" />
            </button>
        </>
    )
}

export default function App() {
    const [view, setView] = useView()
    const [hover, setHover] = React.useState(null)
    const [sheet, setSheet] = React.useState(null)  // the panel a phone has open, "layers" or "list"
    const data = useMapData(view)
    const { timeline, latest, home, date, day, photo, monitors, selected, info, isLoading } = data
    const layout = useMapLayout(view, latest)
    const layerKey = view.layers.join()
    const layers = React.useMemo(() => layerKey.split(","), [layerKey])

    // The day the site opens on stays out of the address, so that link keeps up with the data
    const onView = React.useCallback((changes) => setView(changes.date && changes.date == home ? { ...changes, date: null } : changes), [setView, home])
    const onDate = React.useCallback((date) => onView({ date }), [onView])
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
    const onPanel = (panel) => {
        setView({ panel: view.panel == panel ? null : panel })
        setSheet(null)
    }
    const closeTable = React.useCallback(() => setView({ table: null }), [setView])
    const selectRow = (id) => {
        onSelect(id)
        closeTable()
    }

    const controls = {
        layout,
        search: <Search onPick={(monitor) => onSelect(monitor.id)} onPlace={onPlace} />,
        tabs: <PanelTabs panel={view.panel} onPanel={onPanel} />,
        layers: <LayersPanel monitors={monitors} metric={view.metric} base={view.base} layers={layers} smoke={day?.smoke} photo={photo ?? {}} onView={setView} />,
        details: <Details view={view} data={data} charts={layout.charts} onSelect={onSelect} onView={onView} />,
        list: <HighestReadings view={view} data={data} onSelect={onSelect} onShowAll={() => setView({ table: true })} />,
        dateBar: <DateBar timeline={timeline} home={home} date={date} hour={view.hour} loading={isLoading} onDate={onDate} onHour={onHour} />,
    }

    return (
        <main className={`map-page fixed inset-0 overflow-hidden bg-space text-white antialiased ${publicSans.className}`}>
            <Globe
                monitors={monitors} smoke={day?.smoke} metric={view.metric} base={view.base} photoDate={photo?.date}
                layers={layers} selected={selected ?? info} place={view.place} padding={layout.padding} cover={layout.cover}
                onSelect={onSelect} onHover={setHover}
            />
            <Tooltip hover={hover} monitors={monitors} smoke={day?.smoke} metric={view.metric} />
            {layout.wide ? <DesktopLayout {...controls} /> : <PhoneLayout {...controls} panel={view.panel} sheet={sheet} setSheet={setSheet} />}
            {view.table && <TablePanel monitors={monitors} date={date} onSelect={selectRow} onClose={closeTable} />}
        </main>
    )
}
