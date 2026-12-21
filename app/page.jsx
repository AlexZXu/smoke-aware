'use client'

import React from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import useSWR from 'swr'
import { IoMdInformationCircleOutline } from 'react-icons/io'
import { IoClose } from 'react-icons/io5'
import PageWrapper from './PageWrapper'
import PageHeader from './PageHeader'
import Toggle from './Toggle'

const LeafletMap = dynamic(() => import('./LeafletMap'), { ssr: false })

const fetcher = (...args) => fetch(...args).then(res => res.json())

const days = Array.from({ length: 31 }, (_, i) => i + 1)
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const monthMap = Object.fromEntries(months.map((m, i) => [m, i + 1]))
const years = Array.from({ length: new Date().getFullYear() - 2010 + 1 }, (_, i) => new Date().getFullYear() - i)

const today = new Date()
const todayDay = today.getDate()
const todayMonth = months[today.getMonth()]
const todayYear = today.getFullYear()

// Table definition. `toggle` marks optional columns; `subs` are the second header row.
// `emph` marks the cell index that gets highlighted (the mean/primary reading).
const COLUMNS = [
  {
    key: "name", title: "Station Name",
    info: ["Station Name", "Each smoke monitor is given a unique station name.", ""],
    cells: [(item) => item.name],
  },
  {
    key: "state", title: "State",
    cells: [(item) => item.state],
  },
  {
    key: "hourly", title: "Hourly Data",
    cells: [(item, ctx) => (
      <button className="btn btn-primary btn-sm" onClick={() => ctx.openDetail(item)}>
        View
      </button>
    )],
  },
  {
    key: "id", title: "Id", toggle: "id",
    info: ["Station Id", "Each smoke monitor is given a unique identification code, ID.", ""],
    cells: [(item) => <span className="text-slate-400">{item.stationId}</span>],
  },
  {
    key: "location", title: "Location",
    info: ["Location", "Location is broken up into standard latitude and longitude.", ""],
    subs: ["Latitude", "Longitude"],
    cells: [(item) => `${item.latitude.toFixed(3)}°`, (item) => `${item.longitude.toFixed(3)}°`],
  },
  {
    key: "concentration", title: "Concentration", unit: "µg/m3",
    info: ["Concentration", "Concentration tracks PM2.5 pollution, which is pollutants that are 2.5 micrometers or less in diameter.", "Wildfire smoke has heavy amounts of PM2.5 pollution, which is especially dangerous because of its smaller size that can get inside the body."],
    subs: ["Mean", "Max", "Min"], emph: 0,
    cells: [(item) => item.ConcentrationMean, (item) => item.ConcentrationMax, (item) => item.ConcentrationMin],
  },
  {
    key: "hours", title: "Hours",
    info: ["Hours", "How many of the day's 24 hours have a reading.", "A mean from only a few hours can be far from the full day's mean."],
    cells: [(item) => item.hours],
  },
  {
    key: "wind", title: "Wind",
    info: ["Wind", "Wind tracks the average velocity of the wind and the direction of the wind.", "Wind impacts the concentration of smoke and where the smoke will travel."],
    subs: ["Ave. V", "Dir."], emph: 0,
    cells: [(item) => item.WindAvg, (item) => item.WindDir ? `${item.WindDir}°` : ""],
  },
  {
    key: "airtemp", title: "Air Temp", unit: "°C",
    info: ["Air Temperature", "Air temperature is tracked in degrees C.", "Air temperature often has an impact on the formation of wildfires."],
    subs: ["Mean", "Max", "Min"], emph: 0,
    cells: [(item) => item.TempMean, (item) => item.TempMax, (item) => item.TempMin],
  },
  {
    key: "humidity", title: "Humidity", unit: "%",
    info: ["Humidity", "Low humidity usually makes it easier for wildfires to start.", "When relative humidity drops, fine fuels like grass and pine needles become drier much quicker and fire behavior increases."],
    subs: ["Mean", "Max", "Min"], emph: 0,
    cells: [(item) => item.HumidityMean, (item) => item.HumidityMax, (item) => item.HumidityMin],
  },
  {
    key: "barometer", title: "Barometer", unit: "mbars", toggle: "barometer",
    info: ["Barometer", "Barometer measures the atmospheric pressure in millibars.", "Air pressure affects the movement of smoke and weather patterns that can create fires."],
    subs: ["Press."],
    cells: [(item) => item.BaroPress],
  },
  {
    key: "airflow", title: "Air Flow", toggle: "airflow",
    info: ["Air Flow", "Air flow measures the amount of air flowing through the monitor.", "Air flow has impacts on wind speed and direction, which impacts the spread of wildfires and smoke. Greater air flow also brings more oxygen supply fueling fires more."],
    subs: ["Mean"],
    cells: [(item) => item.AirFlowMean],
  },
  {
    key: "lastob", title: "Last Ob", toggle: "lastob",
    info: ["Last Observation", "Last observation shows the last time the smoke monitor measured the data.", ""],
    subs: ["Time"],
    cells: [(item) => item.LastObv],
  },
  {
    key: "qcreport", title: "QC Report",
    info: ["QC Report", "The QC report is the WRCC smoke monitor's raw data and other details.", "Click the link to open the QC report for this smoke monitor."],
    subs: ["View"],
    cells: [(item) => item.qcReportLink != "" && (
      <a href={item.qcReportLink} target="_blank" rel="noreferrer" className="text-sky-400 underline">Link</a>
    )],
  },
]

const OPTIONAL_COLUMNS = [
  { key: "id", label: "Id" },
  { key: "barometer", label: "Barometer" },
  { key: "airflow", label: "Airflow" },
  { key: "lastob", label: "Last Observation" },
]

// The newer source only reports PM2.5, so drop columns nobody filled in that day
function hasData(col, rows) {
  return rows.length == 0 || col.key == "hourly" || rows.some((item) => col.cells.some((cell) => !["", null, undefined, false].includes(cell(item))))
}

function InfoButton({ onClick }) {
  return (
    <button type="button" className="mr-1 align-middle text-xs text-slate-400 hover:text-white" onClick={onClick} aria-label="More information">
      <IoMdInformationCircleOutline />
    </button>
  )
}

export default function Summary() {
  const [mapExpanded, setMapExpanded] = React.useState(false)
  const [shown, setShown] = React.useState({ id: false, barometer: false, airflow: false, lastob: false })

  const [detail, setDetail] = React.useState(null)
  const [about, setAbout] = React.useState(null)

  const [currYear, setCurrYear] = React.useState(todayYear)
  const [currMonth, setCurrMonth] = React.useState(todayMonth)
  const [currDay, setCurrDay] = React.useState(todayDay)

  const [editedYear, setEditedYear] = React.useState(currYear)
  const [editedMonth, setEditedMonth] = React.useState(currMonth)
  const [editedDay, setEditedDay] = React.useState(currDay)

  const dateDirty = editedYear != currYear || editedMonth != currMonth || editedDay != currDay
  const dateQuery = `day=${currDay}&month=${monthMap[currMonth]}&year=${currYear}`

  const { data, isLoading } = useSWR(`/api/day-summaries?year=${currYear}&month=${monthMap[currMonth]}&day=${currDay}`, fetcher)
  const { data: smokeData } = useSWR(`/api/smoke?year=${currYear}&month=${monthMap[currMonth]}&day=${currDay}`, fetcher)
  const smoke = smokeData?.response

  function onDateSubmit() {
    setCurrYear(editedYear)
    setCurrMonth(editedMonth)
    setCurrDay(editedDay)
  }

  function onDateReset() {
    setEditedYear(currYear)
    setEditedMonth(currMonth)
    setEditedDay(currDay)
  }

  const cellContext = { openDetail: setDetail }

  const rows = Array.isArray(data?.response) ? data.response : []
  const failed = (data?.sources ?? []).filter((source) => !source.ok).map((source) => source.name.toUpperCase())
  const visibleColumns = COLUMNS.filter((col) => (!col.toggle || shown[col.toggle]) && hasData(col, rows))
  const totalCells = visibleColumns.reduce((n, col) => n + col.cells.length, 0)
  const emptyMessage =
    data?.response == "In future" ? "That date is in the future." :
    (Array.isArray(data?.response) && data.response.length == 0) ? "No monitor readings for this day. Try another date." :
    (!isLoading && !Array.isArray(data?.response)) ? "Could not load the summary for this day." :
    null

  return (
    <PageWrapper currType="summary">
      <PageHeader title="Daily Summary" description="Readings from wildfire smoke monitors across the country for a single day." />

      {/* Map */}
      <div className={`relative w-full shrink-0 transition-[height] duration-200 ${mapExpanded ? "h-72 sm:h-96 lg:h-2/5" : "h-40 sm:h-48 lg:h-1/6"}`}>
        <LeafletMap data={rows} loaded={!isLoading} zoom={3} pinType="non-basic" dateQuery={dateQuery} smoke={smoke} center={[39.0902, -95.723]} />
        <button className="btn btn-secondary btn-sm absolute right-3 top-3 z-10 shadow-md" onClick={() => setMapExpanded(!mapExpanded)}>
          {mapExpanded ? "Collapse map" : "Expand map"}
        </button>
      </div>

      {/* Summary table */}
      <div className="card flex min-h-0 flex-1 flex-col">
        <div className="card-header">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="card-title mr-1">Summary for</h2>
            <select value={editedMonth} onChange={(e) => setEditedMonth(e.target.value)} className="field" aria-label="Month">
              {months.map((value) => <option key={value}>{value}</option>)}
            </select>
            <select value={editedDay} onChange={(e) => setEditedDay(e.target.value)} className="field" aria-label="Day">
              {days.map((value) => <option key={value}>{value}</option>)}
            </select>
            <select value={editedYear} onChange={(e) => setEditedYear(e.target.value)} className="field" aria-label="Year">
              {years.map((value) => <option key={value}>{value}</option>)}
            </select>
            <button onClick={onDateSubmit} disabled={!dateDirty} className="btn btn-primary">
              Update
            </button>
            {dateDirty && (
              <button onClick={onDateReset} className="btn btn-secondary">
                Reset
              </button>
            )}
          </div>
          <Link href="/fetch" className="btn btn-accent">
            Fetch and Export
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 sm:px-5">
          <span className="label">Show columns</span>
          {OPTIONAL_COLUMNS.filter((col) => hasData(COLUMNS.find((c) => c.key == col.key), rows)).map((col) => (
            <Toggle key={col.key} label={col.label} checked={shown[col.key]} onChange={(value) => setShown({ ...shown, [col.key]: value })} />
          ))}
        </div>

        <div className="scroll-thin mx-4 mb-4 min-h-0 flex-1 overflow-auto rounded-lg border border-slate-800 sm:mx-5 sm:mb-5">
          {
            isLoading ?
            <div className="flex h-full min-h-40 items-center justify-center">
              <div className="spinner" role="status" aria-label="loading">
                <span className="sr-only">Loading...</span>
              </div>
            </div>
            :
            <table className="data-table">
              <thead>
                <tr>
                  {visibleColumns.map((col) => (
                    <th key={col.key} colSpan={col.subs ? col.subs.length : 1} rowSpan={col.subs ? 1 : 2} className={col.subs ? "" : "px-3"}>
                      {col.info && <InfoButton onClick={() => setAbout(col.info)} />}
                      {col.title}
                      {col.unit && <span className="ml-1 font-normal text-slate-400">({col.unit})</span>}
                    </th>
                  ))}
                </tr>
                <tr>
                  {visibleColumns.flatMap((col) => (col.subs ?? []).map((sub) => (
                    <th key={`${col.key}-${sub}`} className="font-medium text-slate-400">
                      {sub}
                    </th>
                  )))}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.stationId} className="hover:bg-slate-900/60">
                    {visibleColumns.flatMap((col) => col.cells.map((cell, i) => (
                      <td key={`${col.key}-${i}`} className={col.emph === i ? "font-medium text-violet-200" : ""}>
                        {cell(item, cellContext)}
                      </td>
                    )))}
                  </tr>
                ))}
                {emptyMessage && (
                  <tr>
                    <td colSpan={totalCells} className="p-6 text-left font-semibold text-violet-200">
                      {emptyMessage}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          }
        </div>
      </div>

      {data?.updated && (
        <p className="text-sm text-slate-400">
          {rows.length} monitors. Updated {data.updated.slice(11, 16)} UTC on {data.updated.slice(0, 10)}.
          {failed.length > 0 && ` ${failed.join(" and ")} did not respond.`}
          {" "}Days run midnight to midnight in local standard time. Data from AirNow and AirFire is preliminary.
        </p>
      )}

      {smoke && (
        <p className="text-sm text-slate-400">
          {smoke.plumes ? `Grey shading is smoke seen from satellite, darker where it is thicker (${smoke.plumes.length} outlines).` : "NOAA has not published smoke outlines for this day yet."}
          {smoke.fires && ` Red dots are satellite fire detections (${smoke.fires.length} places).`}
          {smoke.incidents && ` Rings are the ${smoke.incidents.length} fires and prescribed burns of 100 acres or more being managed.`}
          {smoke.sources.some((source) => !source.ok) && ` ${smoke.sources.filter((source) => !source.ok).map((source) => source.name.replace("_", " ").toUpperCase()).join(" and ")} did not respond.`}
          {" "}From NOAA HMS and NIFC, by UTC day.
        </p>
      )}

      {/* Station detail modal */}
      {detail && (
        <div className="modal-backdrop" onClick={() => setDetail(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon absolute right-3 top-3 text-xl" aria-label="Close" onClick={() => setDetail(null)}>
              <IoClose />
            </button>
            <div className="flex flex-col items-center gap-3 px-4 text-center">
              <h2 className="text-lg text-slate-100">
                See <span className="font-bold">hourly data</span> for <span className="font-semibold text-violet-200">{detail.name}</span>
              </h2>
              <div className="text-sm text-slate-300">
                <div>Id: <span className="text-slate-400">{detail.stationId}</span></div>
                <div>Position: <span className="text-slate-400">({detail.latitude.toFixed(3)}, {detail.longitude.toFixed(3)})</span></div>
              </div>
              <Link className="btn btn-primary mt-1" href={`/smoke/${detail.stationId}?${dateQuery}`}>
                View Hourly
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Column info modal */}
      {about && (
        <div className="modal-backdrop" onClick={() => setAbout(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon absolute right-3 top-3 text-xl" aria-label="Close" onClick={() => setAbout(null)}>
              <IoClose />
            </button>
            <div className="flex flex-col items-center gap-2 px-4 text-center">
              <h2 className="text-2xl font-bold">About {about[0]}</h2>
              <p className="font-semibold text-slate-100">{about[1]}</p>
              {about[2] && <p className="text-sm text-slate-300">{about[2]}</p>}
            </div>
          </div>
        </div>
      )}
    </PageWrapper>
  )
}
