"use client"

import PageWrapper from "../PageWrapper"
import PageHeader from "../PageHeader"
import Link from "next/link"
import React from "react"
import { writeData } from "../lib/services/file-methods"
import { IoMdDownload, IoMdEye, IoMdClose } from "react-icons/io"
import { parse } from "csv-parse/sync"
import JSZip from "jszip"

const HOURLY_OPTIONS = [
    { id: "concentration", label: "Concentration", field: "Concentration(ug/m3)" },
    { id: "wind", label: "Wind Speed", field: "Wind (m/s)" },
    { id: "temp", label: "Air Temp", field: "Temperature (Deg C)" },
    { id: "humidity", label: "Humidity", field: "Humidity (%)" },
]

export default function FetchPage() {
    const [startDate, setStartDate] = React.useState("");
    const [endDate, setEndDate] = React.useState("");
    const [fileList, setFileList] = React.useState([]);
    const [exporting, setExporting] = React.useState(false);

    const [hourlyChecked, setHourlyChecked] = React.useState({ concentration: false, wind: false, temp: false, humidity: false });

    const [tablePreviewOpened, setTablePreviewOpened] = React.useState(false);
    const [currPreviewData, setCurrPreviewData] = React.useState([]);

    const [zipDownloadUrl, setZipDownloadUrl] = React.useState("");

    const canExport = startDate != "" && endDate != "" && !exporting

    const dateRangeFetch = async () => {
        const zip = new JSZip();
        const options = Object.fromEntries(HOURLY_OPTIONS.map((opt) => [opt.field, hourlyChecked[opt.id]]))

        setExporting(true);
        setFileList([]);
        setZipDownloadUrl("");

        const startDateObj = new Date(startDate);
        const endDateObj = new Date(endDate);

        for (var day = startDateObj; day <= endDateObj; day.setDate(day.getDate() + 1)) {
            const res = await writeData(day, options, zip);
            setFileList(prevFileList => [...prevFileList, res]);
        }

        zip.generateAsync({ type: 'blob' }).then(function (content) {
            setZipDownloadUrl(URL.createObjectURL(content));
        });

        sessionStorage.setItem("startDate", startDate)
        sessionStorage.setItem("endDate", endDate)
        setExporting(false);
    }

    const previewFile = async (item) => {
        let blob = await fetch(item.url).then(r => r.blob());
        let text = await blob.text();
        setCurrPreviewData(parse(text));
        setTablePreviewOpened(true);
    }

    React.useEffect(() => {
        sessionStorage.setItem("fileList", JSON.stringify(fileList))
    }, [fileList])

    return (
        <PageWrapper currType={"fetch"}>
            <PageHeader title="Fetch and Export" description="Download daily summaries or single-monitor data as CSV files." />

            <div className="card">
                <div className="card-body flex flex-col gap-5">
                    <div className="seg w-full sm:w-auto sm:self-start">
                        <Link href="/fetch" className="seg-btn seg-btn-active sm:px-6">Summary</Link>
                        <Link href="/fetch/smoke" className="seg-btn sm:px-6">Singular</Link>
                    </div>

                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-[auto_1fr] sm:items-center">
                        <span className="label">Date range</span>
                        <div className="flex flex-wrap items-center gap-2">
                            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field" aria-label="Start date" />
                            <span className="text-slate-400">to</span>
                            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="field" aria-label="End date" />
                        </div>

                        <span className="label">Hourly additions</span>
                        <div className="flex flex-wrap gap-x-5 gap-y-2">
                            {HOURLY_OPTIONS.map((opt) => (
                                <label key={opt.id} className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-100">
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4 rounded accent-sky-500"
                                        checked={hourlyChecked[opt.id]}
                                        onChange={(e) => setHourlyChecked({ ...hourlyChecked, [opt.id]: e.target.checked })}
                                    />
                                    {opt.label}
                                </label>
                            ))}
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
                    {fileList.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {zipDownloadUrl && (
                                <a className="btn btn-accent btn-sm" href={zipDownloadUrl} download={"summary-download.zip"}>Download Zip</a>
                            )}
                            <Link className="btn btn-secondary btn-sm" href="/ai">Analyze with AI</Link>
                        </div>
                    )}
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
                                <a href={item.url} download={`summary-${item.fileDate}.csv`} className="btn-icon text-lg" aria-label="Download"><IoMdDownload /></a>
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
                                                        (colIndex == 5 || colIndex == 23)
                                                            ? (rowIndex >= 2 && <a href={el} target="_blank" rel="noreferrer" className="text-sky-400 underline">Link</a>)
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
