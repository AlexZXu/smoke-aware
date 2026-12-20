"use client"

import PageWrapper from "../PageWrapper";
import PageHeader from "../PageHeader";
import dynamic from 'next/dynamic'
import React from "react";
import useSWR from "swr";
import { byStateAndName } from "../lib/stations";
import Link from 'next/link'

const LeafletMap = dynamic(() => import('../LeafletMap'), {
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

export default function SmokeOverview() {
    const [selectedId, setSelectedId] = React.useState("");

    const [currYear, setCurrYear] = React.useState(todayYear);
    const [currMonth, setCurrMonth] = React.useState(todayMonth);
    const [currDay, setCurrDay] = React.useState(todayDay);

    const dateQuery = `day=${currDay}&month=${monthMap[currMonth]}&year=${currYear}`
    const { data, isLoading } = useSWR(`/api/day-summaries?${dateQuery}`, fetcher)
    const stations = Array.isArray(data?.response) ? data.response : []

    const onThisDay = stations.some((station) => station.stationId == selectedId)
    const detailHref = `/smoke/${selectedId}?${dateQuery}`

    return (
        <PageWrapper currType="smoke">
            <PageHeader title="Smoke Monitoring" description="Hourly readings from an individual wildfire smoke monitor." />

            <div className="card">
                <div className="card-body flex flex-col gap-4 lg:flex-row lg:items-end lg:gap-8">
                    <div className="flex flex-col gap-1.5">
                        <span className="label">Date</span>
                        <div className="flex flex-wrap gap-2">
                            <select value={currMonth} onChange={(e) => setCurrMonth(e.target.value)} className="field" aria-label="Month">
                                {months.map((value) => <option key={value}>{value}</option>)}
                            </select>
                            <select value={currDay} onChange={(e) => setCurrDay(e.target.value)} className="field" aria-label="Day">
                                {days.map((value) => <option key={value}>{value}</option>)}
                            </select>
                            <select value={currYear} onChange={(e) => setCurrYear(e.target.value)} className="field" aria-label="Year">
                                {years.map((value) => <option key={value}>{value}</option>)}
                            </select>
                        </div>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <label htmlFor="monitor" className="label">Smoke monitor</label>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <select id="monitor" value={onThisDay ? selectedId : ""} onChange={(e) => setSelectedId(e.target.value)} className="field w-full sm:max-w-md">
                                <option value="" disabled>Select a smoke monitor</option>
                                {byStateAndName(stations).map((value) => (
                                    <option key={value.stationId} value={value.stationId}>{value.label}</option>
                                ))}
                            </select>
                            {
                                onThisDay ?
                                <Link className="btn btn-primary" href={detailHref}>View Hourly Data</Link>
                                :
                                <button className="btn btn-primary" disabled>View Hourly Data</button>
                            }
                        </div>
                    </div>
                </div>
            </div>

            <div className="card flex min-h-0 flex-1 flex-col">
                <div className="card-header">
                    <h2 className="card-title">Select a monitor on the map</h2>
                    <span className="text-sm text-slate-400">Click a dot, then choose View Hourly.</span>
                </div>
                <div className="min-h-0 flex-1 p-3 sm:p-4">
                    <div className="h-[55dvh] w-full lg:h-full">
                        <LeafletMap data={stations} loaded={!isLoading} dateQuery={dateQuery} zoom={4} pinType="non-basic" center={[39.0902, -95.723]} />
                    </div>
                </div>
            </div>
        </PageWrapper>
    )
}
