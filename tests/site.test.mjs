import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import test from "node:test"
import { cut, windowAround } from "../app/charts/data.js"
import { everyMonitor } from "../app/lib/csv.js"
import { addDays, hourName, lastFullDay } from "../app/lib/dates.js"
import { loadHours, loadMonitors, loadSmoke } from "../app/lib/days.js"
import { fetcher } from "../app/lib/fetcher.js"
import { findMonitors } from "../app/lib/places.js"
import { FIELDS, format, formatNumber, measure, stepOf } from "../app/map/scales.js"
import { findPhoto } from "../app/map/style.js"

const localArchive = existsSync("app/lib/sample_data")

test("early days and hours use the daily files without a local archive", { skip: localArchive }, async (t) => {
    const monitor = { id: "early", hourly: Array(24).fill(12) }
    t.mock.method(globalThis, "fetch", async (url) => {
        assert.ok(url.endsWith("/days/2012/2012-08-15.json"))
        return Response.json({ monitors: [monitor] })
    })
    assert.deepEqual((await loadMonitors("2012-08-15")).monitors, [monitor])
    assert.deepEqual((await loadHours("early", "2012-08-15", 1)).pm25, monitor.hourly)
})

test("WRCC columns and hourly readings stay aligned", { skip: !localArchive }, async () => {
    const { monitors } = await loadMonitors("2012-08-15")
    const monitor = monitors.find(({ id }) => id == "sm15")
    assert.equal(monitor.hours, 24)
    assert.equal(monitor.hourly[16], 109)
    assert.deepEqual([monitor.mean, monitor.max, monitor.min], [32, 109, 6])
    assert.deepEqual([monitor.wind, monitor.wind_dir, monitor.temp, monitor.humidity], [0.8, 104, 29.9, 15])
    assert.deepEqual((await loadMonitors("2010-01-01")).monitors, [])
})

test("summer readings use local standard time and missing days keep their 24 slots", async (t) => {
    const monitor = { id: "site", timezone: "America/New_York", hourly: Array(24).fill(0) }
    t.mock.method(globalThis, "fetch", async (url) => url.endsWith("2023-06-07.json")
        ? Response.json({ monitors: [monitor] }) : new Response(null, { status: 404 }))
    const hours = await loadHours("site", "2023-06-06", 2)
    assert.equal(hours.utc_offset, -5)
    assert.deepEqual(hours.pm25, [...Array(24).fill(null), ...monitor.hourly])
})

test("live, daily and hourly readings handle missing hours and instrument faults", () => {
    const monitor = { hourly: [2, null, 0, null], mean: 1001, normal: 3, chance: 0.45 }
    const value = (metric, hour, live) => measure([monitor], metric, hour, live)[0].value
    assert.equal(value("pm25", null, true), 0)
    assert.equal(value("pm25", 1, true), null)
    assert.equal(value("pm25", null, false), null)
    assert.equal(value("excess", 0, false), -1)
    assert.equal(value("chance", null, false), 45)
})

test("the site opens on the last day of the timeline", () => {
    const timeline = { first: "2026-12-23", monitors: [5, 5], latest: "2026-12-25" }
    assert.equal(lastFullDay(timeline), "2026-12-24")
    assert.equal(lastFullDay({ ...timeline, latest: "2026-12-23" }), "2026-12-23")
    assert.equal(lastFullDay({ latest: "2026-12-25" }), "2026-12-25")
})

test("map breakpoints and table precision remain distinct", () => {
    assert.equal(stepOf("pm25", 35.4)[2], "Moderate")
    assert.equal(stepOf("pm25", 35.5)[2], "Unhealthy for sensitive groups")
    assert.equal(format("excess", 1), "+1.0")
    assert.equal(formatNumber(-3, FIELDS.temp), "−3.0")
    assert.equal(formatNumber(1000, FIELDS.fire_km), "1,000+")
    assert.equal(formatNumber(0, FIELDS.humidity), "0")
    assert.equal(formatNumber(null, FIELDS.wind), "–")
})

test("chart windows end at the latest day and keep gaps across leap day", () => {
    const first = windowAround("2024-03-01", 3, "2024-03-01")
    assert.equal(first, "2024-02-28")
    const history = { first: addDays(first, 1), columns: { pm25: [0, 5] } }
    assert.deepEqual(cut(history, first, 3).pm25, [null, 0, 5])
    assert.deepEqual([0, 12, 23].map(hourName), ["12 am", "12 pm", "11 pm"])
})

test("search ignores accents, ranks by recent month then prefix, and limits results", () => {
    const monitors = [
        { name: "Montréal West", state: "QC", last: "2020-08-15" },
        { name: "Old Montréal", state: "QC", last: "2024-01-31" },
        { name: "Montréal", state: "QC", last: "2024-01-01" },
    ]
    assert.deepEqual(findMonitors(monitors, "montreal, qc", 2), [monitors[2], monitors[1]])
    assert.deepEqual(findMonitors(monitors, " ", 5), [])
})

test("search can fall back on HTTP errors while downloads and network failures reject", async (t) => {
    const request = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }))
    assert.deepEqual(await fetcher("/api/monitors", { fallback: [] }), [])
    await assert.rejects(fetcher("/api/monitors"), /monitors returned 503/)
    await assert.rejects(loadSmoke(2024, 1, 1), /smoke for 2024-01-01 returned 503/)
    request.mock.mockImplementation(async () => { throw new Error("offline") })
    await assert.rejects(fetcher("/api/monitors", { fallback: [] }), /offline/)
})

test("CSV downloads forward cancellation signals and preserve quotes, zeros and empty values", async (t) => {
    const { signal } = new AbortController()
    t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(options.signal, signal)
        assert.equal(url, "/api/day/2024-02-29?only=monitors")
        return Response.json({ monitors: [{ id: "1", name: 'Site, "A"', mean: 0, hourly: [null, 1] }] })
    })
    const day = "2024-02-29"
    const { rows, parts } = await everyMonitor({ first: day, last: day, hourly: true, signal, onProgress() {} })
    assert.equal(rows, 1)
    assert.ok(parts[1].startsWith('2024-02-29,1,"Site, ""A""",,,,0,'))
    assert.ok(parts[1].endsWith(",,1\n"))
})

test("downloads leave out weather from the day in progress", async (t) => {
    let weather_at
    t.mock.method(globalThis, "fetch", async () => Response.json({ monitors: [{ id: "a", mean: 7, temp: 21.5 }], weather_at }))
    const row = async () => (await everyMonitor({ first: "2026-12-25", last: "2026-12-25", hourly: false, onProgress() {} })).parts[1]
    assert.match(await row(), /^2026-12-25,a,.*,7,.*,21\.5,/)
    weather_at = "2026-12-25T18:00Z"
    assert.match(await row(), /^2026-12-25,a,.*,7,/)
    assert.doesNotMatch(await row(), /21\.5/)
})

test("satellite photos fall back up to three days, including across product changes", async (t) => {
    const request = t.mock.method(globalThis, "fetch", async (url) => ({ ok: url.includes("/2015-12-31/") }))
    assert.deepEqual(await findPhoto(["photo", "2016-01-01"]), { date: "2015-12-31", exact: false })
    assert.match(request.mock.calls[0].arguments[0], /VIIRS/)
    assert.match(request.mock.calls[1].arguments[0], /MODIS/)
    request.mock.resetCalls()
    assert.deepEqual(await findPhoto(["photo", "2016-01-04"]), { date: null })
    assert.equal(request.mock.callCount(), 4)
})
