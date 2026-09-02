"use client"

import PageWrapper from "@/app/PageWrapper";
import React from "react";
import Link from "next/link";
import { fetchItemFromStations } from "@/app/lib/services/fetch-methods";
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
const years = Array.from({ length: 2026 - 2010 + 1 }, (_, i) => 2026 - i)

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

function ChartPanel({ attr, onAttrChange, attrList, unitMap, elements, data, view, className = "" }) {
    return (
        <div className={`flex h-80 w-full flex-col items-center gap-3 lg:h-auto lg:min-h-0 lg:flex-1 ${className}`}>
            <select value={attr} onChange={(e) => onAttrChange(e.target.value)} className="field w-full max-w-xs capitalize">
                {attrList.map((value) => (
                    <option key={value} value={value.slice(value.indexOf("(") + 1, -1)} className="capitalize">{value}</option>
                ))}
            </select>
            {
                view == "graph" ?
                <div className="min-h-0 w-full flex-1">
                    {data.length > 0 && (
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart key={attr} data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                                <XAxis dataKey="hour" stroke="#94a3b8" interval={1} tick={{ fontSize: 12 }}>
                                    <Label value="Hour" dy={12} fill="#a1a1aa" />
                                </XAxis>
                                <YAxis type="number" stroke="#94a3b8" tick={{ fontSize: 12 }} domain={[0, dataMax => (Math.ceil(dataMax * 1.1))]}>
                                    <Label value={unitMap[attr]} position="insideLeft" angle={-90} style={{ textAnchor: 'middle' }} dx={2} fill="#a1a1aa" />
                                </YAxis>
                                <Line type="monotone" dataKey={attr} stroke="#a78bfa" strokeWidth={2} dot={{ r: 2 }} />
                                <Tooltip contentStyle={tooltipStyle} />
                            </LineChart>
                        </ResponsiveContainer>
                    )}
                </div>
                :
                <div className="scroll-thin min-h-0 w-full flex-1 overflow-auto rounded-lg border border-slate-800">
                    <table className="data-table table-fixed">
                        <thead>
                            <tr>
                                <th className="py-2">Hour of Day</th>
                                <th className="py-2">{elements?.[attr]}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((value) => (
                                <tr key={value.hour}>
                                    <td>{value.hour}:00</td>
                                    <td className="font-medium text-violet-200">{value[attr]}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            }
        </div>
    )
}

export default function SmokeDetails({params}) {
    const { stationId } = params;
    const searchParams = useSearchParams();
    const day = searchParams.get('day')
    const month = searchParams.get('month')
    const year = searchParams.get('year')
    const item = fetchItemFromStations(stationId)

    const [currYear, setCurrYear] = React.useState(year == null ? todayYear : year);
    const [currMonth, setCurrMonth] = React.useState(month == null ? todayMonth : months[month - 1]);
    const [currDay, setCurrDay] = React.useState(day == null ? todayDay : day);
    const [currAttr1, setCurrAttr1] = React.useState("ECR");
    const [currAttr2, setCurrAttr2] = React.useState("MWS");
    const [currShowAmount, setCurrShowAmount] = React.useState(2);
    const [currView, setCurrView] = React.useState("graph");

    const [editedYear, setEditedYear] = React.useState(currYear);
    const [editedMonth, setEditedMonth] = React.useState(currMonth);
    const [editedDay, setEditedDay] = React.useState(currDay);
    const [flattenedData, setFlattenedData] = React.useState([])
    const [noDataForDate, setNoDataForDate] = React.useState(false);

    const [attrList, setAttrList] = React.useState([]);
    const [unitMap, setUnitMap] = React.useState({})
    const { data, isLoading } = useSWR(`/api/hourly/${stationId}?year=${currYear}&month=${monthMap[currMonth]}&day=${currDay}`, fetcher)

    React.useEffect(() => {
        if (isLoading || !data?.response) return;

        if (data.response.hasOwnProperty("error")) {
            setNoDataForDate(true);
            return;
        }

        setNoDataForDate(false);
        const typeList = Object.getOwnPropertyNames(data.response.elements)

        setAttrList(typeList.map((type) => `${data.response.elements[type]} (${type})`));
        setUnitMap(data.response.units);

        const flatData = [];
        for (let hour = 0; hour < 24; hour++) {
            const dataPoint = { hour };
            for (const type of typeList) {
                dataPoint[type] = data.response.data[type][hour] != null ? Number(data.response.data[type][hour]) : null;
            }
            flatData.push(dataPoint);
        }
        setFlattenedData(flatData);
    }, [data, isLoading])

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

    const chartProps = { attrList, unitMap, elements: data?.response?.elements, data: flattenedData, view: currView }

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
                        <span className="label">Graphs</span>
                        <div className="seg">
                            <button className={`seg-btn w-12 ${currShowAmount == 2 ? "seg-btn-active" : ""}`} onClick={() => setCurrShowAmount(2)}>2</button>
                            <button className={`seg-btn w-12 ${currShowAmount == 1 ? "seg-btn-active" : ""}`} onClick={() => setCurrShowAmount(1)}>1</button>
                        </div>
                    </div>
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
                    noDataForDate ?
                    <div className="flex h-full min-h-40 items-center justify-center text-lg font-semibold text-slate-300">
                        No data for this date.
                    </div>
                    :
                    <div className="flex h-full flex-col gap-6 lg:flex-row lg:gap-4">
                        <ChartPanel attr={currAttr1} onAttrChange={setCurrAttr1} {...chartProps} />
                        {currShowAmount == 2 && (
                            <ChartPanel attr={currAttr2} onAttrChange={setCurrAttr2} {...chartProps} className="border-t border-slate-800 pt-6 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0" />
                        )}
                    </div>
                }
            </div>
        </div>
    </PageWrapper>
    )
}
