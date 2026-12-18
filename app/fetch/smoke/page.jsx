"use client"

import PageWrapper from "../../PageWrapper"
import PageHeader from "../../PageHeader"
import Link from "next/link"
import React from "react"
import useSWR from "swr"
import { byStateAndName } from "../../lib/stations"
import { writeSingleSmokeData } from "@/app/lib/services/file-methods"
import { IoMdDownload, IoMdEye, IoMdClose } from "react-icons/io"
import { parse } from "csv-parse/sync"

const fetcher = (...args) => fetch(...args).then(res => res.json())

export default function FetchSmokePage() {
    const [startDate, setStartDate] = React.useState("");
    const [endDate, setEndDate] = React.useState("");
    const [selectedId, setSelectedId] = React.useState("");
    const [exporting, setExporting] = React.useState(false);

    const [tablePreviewOpened, setTablePreviewOpened] = React.useState(false);
    const [currPreviewData, setCurrPreviewData] = React.useState([]);

    const [fileList, setFileList] = React.useState([]);

    // Temporary monitors come and go, so list the ones that reported on the last day picked
    const [year, month, day] = (endDate || new Date().toISOString().slice(0, 10)).split("-").map(Number)
    const { data } = useSWR(`/api/day-summaries?year=${year}&month=${month}&day=${day}`, fetcher)
    const stations = byStateAndName(Array.isArray(data?.response) ? data.response : [])

    const canExport = selectedId != "" && startDate != "" && endDate != "" && !exporting

    const dateRangeFetch = async () => {
        const station = stations.find(obj => obj.stationId == selectedId)
        if (!station) return

        setExporting(true);
        setFileList([]);
        const startDateObj = new Date(startDate);
        const endDateObj = new Date(endDate);

        for (var day = startDateObj; day <= endDateObj; day.setDate(day.getDate() + 1)) {
            const res = await writeSingleSmokeData(station, day);
            setFileList(prevFileList => [...prevFileList, res]);
        }
        setExporting(false);
    }

    const previewFile = async (item) => {
        let blob = await fetch(item.url).then(r => r.blob());
        let text = await blob.text();
        setCurrPreviewData(parse(text));
        setTablePreviewOpened(true);
    }

    return (
        <PageWrapper currType={"fetch"}>
            <PageHeader title="Fetch and Export" description="Download daily summaries or single-monitor data as CSV files." />

            <div className="card">
                <div className="card-body flex flex-col gap-5">
                    <div className="seg w-full sm:w-auto sm:self-start">
                        <Link href="/fetch" className="seg-btn sm:px-6">Summary</Link>
                        <Link href="/fetch/smoke" className="seg-btn seg-btn-active sm:px-6">Singular</Link>
                    </div>

                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-[auto_1fr] sm:items-center">
                        <label htmlFor="monitor" className="label">Smoke monitor</label>
                        <select id="monitor" value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="field w-full sm:max-w-md">
                            <option value="" disabled>Select a smoke monitor</option>
                            {stations.map((value) => (
                                <option key={value.stationId} value={value.stationId}>{value.label}</option>
                            ))}
                        </select>

                        <span className="label">Date range</span>
                        <div className="flex flex-wrap items-center gap-2">
                            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field" aria-label="Start date" />
                            <span className="text-slate-400">to</span>
                            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="field" aria-label="End date" />
                        </div>
                    </div>

                    <button className="btn btn-primary w-full sm:w-72 sm:self-center" onClick={dateRangeFetch} disabled={!canExport}>
                        {exporting ? "Exporting..." : "Export"}
                    </button>
                </div>
            </div>

            <div className="card flex min-h-64 flex-1 flex-col lg:min-h-0">
                <div className="card-header">
                    <h2 className="card-title">Exported files</h2>
                </div>
                <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-auto px-4 py-2 sm:px-5">
                    {fileList.length == 0 && (
                        <div className="flex flex-1 items-center justify-center py-10 text-center font-medium text-slate-500">
                            Exported files will appear here.
                        </div>
                    )}
                    {fileList.map((item) => (
                        <div key={item.url} className="flex items-center justify-between gap-4 border-b border-slate-800 py-2 last:border-b-0">
                            <div className="text-sm"><span className="text-slate-400">Day:</span> <span className="font-medium">{item.date}</span></div>
                            <div className="flex items-center gap-1">
                                <button className="btn-icon text-lg" aria-label="Preview" onClick={() => previewFile(item)}><IoMdEye /></button>
                                <a href={item.url} download={`smoke-${item.smokeId}-${item.fileDate}.csv`} className="btn-icon text-lg" aria-label="Download"><IoMdDownload /></a>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {tablePreviewOpened && (
                <div className="modal-backdrop" onClick={() => setTablePreviewOpened(false)}>
                    <div className="modal flex h-[85dvh] max-w-6xl flex-col gap-4" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between">
                            <h2 className="text-xl font-bold text-violet-100">Data Preview</h2>
                            <button className="btn-icon text-2xl" aria-label="Close" onClick={() => setTablePreviewOpened(false)}>
                                <IoMdClose />
                            </button>
                        </div>
                        <div className="scroll-thin min-h-0 flex-1 overflow-auto rounded-lg border border-slate-800">
                            <table className="table-fixed border-collapse text-xs">
                                <tbody>
                                    {currPreviewData.map((val, rowIndex) => (
                                        <tr key={rowIndex} className="h-8">
                                            {val.map((el, colIndex) => (
                                                <td key={colIndex} className="max-w-32 truncate border border-slate-800 p-1.5">
                                                    {
                                                        el.startsWith("http")
                                                            ? <a href={el} target="_blank" rel="noreferrer" className="text-sky-400 underline">Link</a>
                                                            : el
                                                    }
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </PageWrapper>
    )
}
