import React from "react"
import Icon from "../panels/icons"
import { METRICS, SMOKE, format, stepOf } from "./scales"

const WIDE = "(min-width: 1024px)"
const PANEL = 300  // px, the width of every panel on the right except the charts

function onWide(update) {
    const query = window.matchMedia(WIDE)
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
}

// Known on the first draw, so a phone never shows the desktop layout for a moment
const useWide = () => React.useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => true)

export function Tooltip({ hover, monitors, smoke, metric }) {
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

// The map and its overlays must agree on how much space the panels take up.
// `padding` never depends on what is open, so the map stays still. `cover` is what is hidden right now.
export function useMapLayout(view, latest) {
    const wide = useWide()
    const charts = view.monitor != null && !view.panel && latest ? view.charts : null
    const open = view.monitor != null || view.place != null || view.panel != null
    const width = charts ? Math.round(Math.min(460, Math.max(380, window.innerWidth * 0.32))) : PANEL
    const padding = wide
        ? { top: 0, left: 280, right: PANEL + 16, bottom: 40 }
        : { top: 64, left: 0, right: 0, bottom: 90 }
    const cover = wide ? { ...padding, right: width + 16 } : { ...padding, bottom: open ? 380 : 90 }
    return { wide, charts, open, width, padding, cover }
}

const TABS = [["data", "Download data", "download"], ["about", "About", "info"]]

export function PanelTabs({ panel, onPanel }) {
    return TABS.map(([name, label, icon]) => (
        <button
            key={name} type="button" aria-pressed={panel == name} onClick={() => onPanel(name)}
            className="flex h-9 items-center justify-center gap-2 rounded-lg px-3 font-medium hover:bg-white/10 aria-pressed:bg-white/[0.16] max-[1023px]:h-10 max-[1023px]:flex-1"
        >
            <Icon name={icon} className="size-4" />{label}
        </button>
    ))
}

export function DesktopLayout({ layout, search, layers, tabs, list, details, dateBar }) {
    const { width, charts, open } = layout
    const room = "calc(100% - 80px)"
    const size = { width, minHeight: `min(527px, ${room})`, maxHeight: room, height: charts ? 820 : open ? "auto" : 527 }
    return (
        <>
            <div className="panel absolute left-4 top-4 z-10 flex max-h-[calc(100%-32px)] w-64 flex-col">
                <h1 className="flex items-center gap-2.5 px-4 pb-3 pt-3.5 text-base font-semibold leading-6">
                    <img src="/icon.svg" alt="" className="size-6" />Smoke Aware
                </h1>
                <div className="mx-3 mb-1 rounded-md bg-white/[0.09]">{search}</div>
                <div className="min-h-0 overflow-auto">{layers}</div>
            </div>
            <nav aria-label="More" className="panel absolute left-[284px] top-4 z-10 flex gap-1 p-1">{tabs}</nav>
            <div className="panel absolute right-4 top-4 flex flex-col" style={size}>
                {open ? details : list}
            </div>
            {/* On a narrow window the space the charts need is kept free all the time, so the bar never moves */}
            <div className="pointer-events-none absolute bottom-4 left-[288px] right-[332px] z-10 flex justify-center max-[1180px]:right-[412px]">
                <div className="pointer-events-auto w-[400px] max-w-full">{dateBar}</div>
            </div>
        </>
    )
}

export function PhoneLayout({ layout, search, layers, tabs, list, details, dateBar, panel, sheet, setSheet }) {
    const toggle = (name) => setSheet(sheet == name ? null : name)
    const height = layout.charts ? "panel-solid flex-1" : panel ? "panel-solid max-h-full" : "h-1/2"
    return (
        <>
            <div className="panel absolute inset-x-2 top-2 z-10 flex items-center p-1">
                {search}
                <button type="button" className="icon-button" aria-label="Layers" aria-expanded={sheet == "layers"} onClick={() => toggle("layers")}>
                    <Icon name="layers" />
                </button>
                <button type="button" className="icon-button" aria-label="Highest readings" aria-expanded={sheet == "list"} onClick={() => toggle("list")}>
                    <Icon name="list" />
                </button>
            </div>
            <div className="pointer-events-none absolute inset-x-2 bottom-2 top-[66px] flex flex-col justify-end gap-2 [&>*]:pointer-events-auto">
                {sheet && (
                    <div className="panel panel-solid flex min-h-0 flex-1 flex-col">
                        {sheet == "layers" ? (
                            <>
                                <div className="min-h-0 overflow-auto">{layers}</div>
                                <nav aria-label="More" className="flex shrink-0 gap-1 border-t border-white/[0.12] p-1">{tabs}</nav>
                            </>
                        ) : list}
                    </div>
                )}
                {layout.open && !sheet && <div className={`panel flex min-h-0 flex-col ${height}`}>{details}</div>}
                {dateBar}
            </div>
        </>
    )
}
