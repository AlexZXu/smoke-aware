"use client"

import PageWrapper from "@/app/PageWrapper";
import React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import useSWR from "swr";
import { LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Label } from "recharts";
import { useSearchParams } from "next/navigation";

const LeafletMap = dynamic(() => import('../../LeafletMap'), {
    ssr: false,
});

const days = Array.from({ length: 31 }, (_, i) => i + 1)
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthMap = Object.fromEntries(months.map((m, i) => [m, i + 1]))
const years = Array.from({ length: new Date().getFullYear() - 2010 + 1 }, (_, i) => new Date().getFullYear() - i)

const today = new Date();

const todayDay = today.getDate();
const todayMonth = months[today.getMonth()];
const todayYear = today.getFullYear();

const fetcher = (...args) => fetch(...args).then(res => res.json())

// recharts 2.x logs a defaultProps deprecation warning under React 18; hide it.
const error = console.error;
console.error = (...args) => {
  if (/defaultProps/.test(args[0])) return;
  error(...args);
};

const tooltipStyle = { backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: "0.5rem", color: "#f1f5f9" }

function ChartPanel({ data, view }) {
    if (view == "graph") {
        return (
            <div className="h-80 w-full lg:h-full">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="hour" stroke="#94a3b8" interval={1} tick={{ fontSize: 12 }}>
                            <Label value="Hour (local standard time)" dy={12} fill="#a1a1aa" />
                        </XAxis>
                        <YAxis type="number" stroke="#94a3b8" tick={{ fontSize: 12 }} domain={[0, dataMax => (Math.ceil(dataMax * 1.1))]}>
                            <Label value="PM2.5 (µg/m³)" position="insideLeft" angle={-90} style={{ textAnchor: 'middle' }} dx={2} fill="#a1a1aa" />
                        </YAxis>
                        <Line type="linear" dataKey="pm25" name="PM2.5" stroke="#a78bfa" strokeWidth={2} dot={{ r: 2 }} />
                        <Tooltip contentStyle={tooltipStyle} labelFormatter={(hour) => `${hour}:00`} />
                    </LineChart>
                </ResponsiveContainer>
            </div>
        )
    }

    return (
        <div className="scroll-thin h-full w-full overflow-auto rounded-lg border border-slate-800">
            <table className="data-table table-fixed">
                <thead>
                    <tr>
                        <th className="py-2">Hour (local standard time)</th>
                        <th className="py-2">PM2.5 (µg/m³)</th>
                    </tr>
                </thead>
                <tbody>
                    {data.map((value) => (
                        <tr key={value.hour}>
                            <td>{value.hour}:00</td>
                            <td className="font-medium text-violet-200">{value.pm25}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

export default function SmokeDetails({params}) {
    const { stationId } = params;
    const searchParams = useSearchParams();
    const day = searchParams.get('day')
    const month = searchParams.get('month')
    const year = searchParams.get('year')

    const [currYear, setCurrYear] = React.useState(year == null ? todayYear : year);
    const [currMonth, setCurrMonth] = React.useState(month == null ? todayMonth : months[month - 1]);
    const [currDay, setCurrDay] = React.useState(day == null ? todayDay : day);
    const [currView, setCurrView] = React.useState("graph");

    const [editedYear, setEditedYear] = React.useState(currYear);
    const [editedMonth, setEditedMonth] = React.useState(currMonth);
    const [editedDay, setEditedDay] = React.useState(currDay);

    const { data, isLoading } = useSWR(`/api/hourly/${stationId}?year=${currYear}&month=${monthMap[currMonth]}&day=${currDay}`, fetcher)

    const item = data?.response?.error ? undefined : data?.response
    const hourly = (item?.hourly ?? []).map((pm25, hour) => ({ hour, pm25 }))

    const dateDirty = editedYear != currYear || editedMonth != currMonth || editedDay != currDay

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

    return (
    <PageWrapper currType="smoke">
        {/* Station header: map + details + date */}
        <div className="flex w-full shrink-0 flex-col gap-4 lg:min-h-36 lg:flex-row lg:items-stretch">
            <div className="h-44 w-full shrink-0 lg:h-auto lg:w-80">
                {item?.stationId != undefined &&
                    <LeafletMap data={[item]} loaded={true} zoom={5} pinType="basic" center={[item.latitude, item.longitude]} />
                }
            </div>
            <div className="card flex flex-1 flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Smoke monitor</div>
                    <h1 className="truncate text-xl font-bold text-white sm:text-2xl">{item?.name ?? `Station ${stationId}`}</h1>
                    <div className="text-sm text-slate-400">Id {stationId}</div>
                </div>
                <div className="flex flex-col gap-2 md:items-end">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="label mr-1">Date</span>
                        <select value={editedMonth} onChange={(e) => setEditedMonth(e.target.value)} className="field" aria-label="Month">
                            {months.map((value) => <option key={value}>{value}</option>)}
                        </select>
                        <select value={editedDay} onChange={(e) => setEditedDay(e.target.value)} className="field" aria-label="Day">
                            {days.map((value) => <option key={value}>{value}</option>)}
                        </select>
                        <select value={editedYear} onChange={(e) => setEditedYear(e.target.value)} className="field" aria-label="Year">
                            {years.map((value) => <option key={value}>{value}</option>)}
                        </select>
                    </div>
                    {dateDirty && (
                        <div className="flex gap-2">
                            <button onClick={onDateSubmit} className="btn btn-primary btn-sm flex-1">Update</button>
                            <button onClick={onDateReset} className="btn btn-secondary btn-sm flex-1">Reset</button>
                        </div>
                    )}
                </div>
            </div>
        </div>

        {/* Charts */}
        <div className="card flex min-h-0 flex-1 flex-col">
            <div className="card-header">
                <Link href="/fetch/smoke" className="btn btn-accent">
                    Fetch Hourly
                </Link>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="flex items-center gap-2">
                        <span className="label">View</span>
                        <div className="seg">
                            <button className={`seg-btn w-20 ${currView == "graph" ? "seg-btn-active" : ""}`} onClick={() => setCurrView("graph")}>Graph</button>
                            <button className={`seg-btn w-20 ${currView == "table" ? "seg-btn-active" : ""}`} onClick={() => setCurrView("table")}>Table</button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="min-h-0 flex-1 p-4 sm:p-5">
                {
                    isLoading ?
                    <div className="flex h-full min-h-40 items-center justify-center">
                        <div className="spinner" role="status" aria-label="loading">
                            <span className="sr-only">Loading...</span>
                        </div>
                    </div>
                    :
                    hourly.length == 0 ?
                    <div className="flex h-full min-h-40 items-center justify-center text-lg font-semibold text-slate-300">
                        No data for this date.
                    </div>
                    :
                    <ChartPanel data={hourly} view={currView} />
                }
            </div>
        </div>
    </PageWrapper>
    )
}
