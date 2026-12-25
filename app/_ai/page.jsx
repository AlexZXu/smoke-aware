"use client"

import PageWrapper from "../PageWrapper";
import PageHeader from "../PageHeader";
import React from "react";
import { FaArrowUp } from "react-icons/fa";

export default function AnalyzePage() {
    const [currMessage, setCurrMessage] = React.useState("");
    const [streamId, setStreamId] = React.useState("");
    const [startDate, setStartDate] = React.useState("");
    const [endDate, setEndDate] = React.useState("");
    const [fileList, setFileList] = React.useState([]);
    const [messagesList, setMessagesList] = React.useState([]);
    const [sending, setSending] = React.useState(false);
    const [threadError, setThreadError] = React.useState("");
    const messagesEndRef = React.useRef(null);

    React.useEffect(() => {
        const startThread = async () => {
            try {
                const res = await fetch("/api/ai/create-thread")
                const data = await res.json()
                if (!res.ok || !data.streamId) {
                    throw new Error(data.error || `Request failed (${res.status})`)
                }
                setStreamId(data.streamId)
            } catch (err) {
                console.warn("Could not start an assistant thread", err)
                setThreadError("The assistant is unavailable right now. Please try again later.")
            }
        }

        startThread()

        //get variables from session storage & consume
        const retrievedFileList = JSON.parse(sessionStorage.getItem("fileList"))
        sessionStorage.removeItem("fileList");

        const retrievedStartDate = sessionStorage.getItem("startDate")
        sessionStorage.removeItem("startDate")

        const retrievedEndDate = sessionStorage.getItem("endDate")
        sessionStorage.removeItem("endDate")

        const retrievedMessageList = JSON.parse(localStorage.getItem("messageList") || "[]")
        if (retrievedFileList != null) {
            setFileList(retrievedFileList)
        }
        if (retrievedStartDate != null) {
            setStartDate(retrievedStartDate)
        }
        if (retrievedEndDate != null) {
            setEndDate(retrievedEndDate)
        }
        if (retrievedMessageList != null) {
            setMessagesList(retrievedMessageList)
        }
    }, [])

    //keep the newest message in view
    React.useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ block: "end" })
    }, [messagesList])

    async function messageAi() {
        const message = currMessage.trim()
        if (message == "" || streamId == "" || sending) return

        setSending(true)
        const userMessage = { type: "user", id: `user-${Date.now()}`, message }
        setMessagesList((messageList) => [...messageList, userMessage, { type: "assistant", id: "temp", message: "" }]);
        setCurrMessage("");

        try {
            const res = await fetch(`/api/ai/thread/${streamId}/run`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message }),
            })
            const data = await res.json()
            if (!res.ok) {
                throw new Error(data.error || `Request failed (${res.status})`)
            }

            const assistantMessage = { type: "assistant", id: data.response.id, message: data.response.message }
            setMessagesList((messageList) => [...messageList.slice(0, -1), assistantMessage])

            const currState = JSON.parse(localStorage.getItem("messageList") || "[]");
            currState.push(userMessage, assistantMessage)
            localStorage.setItem("messageList", JSON.stringify(currState))
        } catch (err) {
            console.error("Assistant request failed", err)
            const errorMessage = { type: "assistant", id: `error-${Date.now()}`, message: "Sorry, I couldn't answer that. Please try again." }
            setMessagesList((messageList) => [...messageList.slice(0, -1), errorMessage])
        } finally {
            setSending(false)
        }
    }

    function resetMessages() {
        localStorage.removeItem("messageList");
        setMessagesList([]);
    }

    function onComposerKeyDown(e) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            messageAi()
        }
    }

    return (
        <PageWrapper currType={"ai"}>
            <PageHeader title="Analyze with AI" description="Ask the assistant about wildfire smoke, air quality, or data you exported." />

            <div className="card flex min-h-[55dvh] flex-1 flex-col lg:min-h-0">
                <div className="card-header">
                    <h2 className="card-title">Smoke Aware Assistant</h2>
                    <button className="btn btn-secondary btn-sm" onClick={resetMessages}>
                        Reset Messages
                    </button>
                </div>
                <div className={`scroll-thin flex min-h-0 w-full flex-1 flex-col gap-5 overflow-auto p-4 sm:p-6 ${messagesList.length == 0 ? "justify-center" : ""}`}>
                    {messagesList.map((el) => (
                        <div key={el.id} className={`flex w-full flex-col gap-1 ${el.type == "user" ? "items-end" : "items-start"}`}>
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                {el.type == "user" ? "You" : "Assistant"}
                            </div>
                            <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl border px-4 py-2.5 text-sm leading-relaxed sm:max-w-[70%] sm:text-base ${
                                el.type == "user"
                                    ? "rounded-tr-sm border-sky-800/60 bg-sky-900/40 text-slate-50"
                                    : "rounded-tl-sm border-slate-700 bg-slate-800 text-slate-100"
                            }`}>
                                {el.message == "" ?
                                    <div className="spinner size-5 border-2" role="status" aria-label="loading">
                                        <span className="sr-only">Loading...</span>
                                    </div>
                                    :
                                    el.message
                                }
                            </div>
                        </div>
                    ))}
                    {messagesList.length == 0 && (
                        <div className="text-center text-lg font-semibold text-slate-500">
                            {threadError || "Ask the assistant something!"}
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>
            </div>

            <div className="card">
                <div className="card-body flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="label">Date range</span>
                            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field" aria-label="Start date" />
                            <span className="text-slate-400">to</span>
                            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="field" aria-label="End date" />
                        </div>
                        {fileList.length > 0 && (
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="label">Imported files</span>
                                {fileList.map((el) => (
                                    <span key={el.url} className="rounded-full bg-slate-700 px-2.5 py-1 text-xs">{el.fileDate}-summary.csv</span>
                                ))}
                            </div>
                        )}
                    </div>
                    <div className="flex items-end gap-3">
                        <textarea
                            value={currMessage}
                            onChange={(e) => setCurrMessage(e.target.value)}
                            onKeyDown={onComposerKeyDown}
                            placeholder="Ask something..."
                            rows="2"
                            className="field w-full resize-none text-base"
                        />
                        <button className="btn btn-primary h-fit" onClick={messageAi} disabled={sending || streamId == "" || currMessage.trim() == ""}>
                            <FaArrowUp />
                            Send
                        </button>
                    </div>
                </div>
            </div>
        </PageWrapper>
    )
}
