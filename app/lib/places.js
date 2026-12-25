// Finding a city or ZIP, and the air there. Both come from Open-Meteo, straight from the visitor's browser.
const COUNTRIES = ["US", "CA", "MX"]
const REGIONS = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida",
    GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
    MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
    TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
    AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut",
    ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon",
}
const AIR = { us_aqi: "us_aqi", pm25: "pm2_5", pm10: "pm10", ozone: "ozone", no2: "nitrogen_dioxide", so2: "sulphur_dioxide", co: "carbon_monoxide" }

const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")

// Most recent month first, then names starting with the first search term.
export function findMonitors(monitors, text, limit) {
    const words = plain(text).split(/[\s,]+/).filter(Boolean)
    if (!words.length) return []

    const starts = (monitor) => plain(monitor.name).startsWith(words[0])
    const matches = monitors.filter(({ name, state }) => {
        const full = plain(`${name} ${state}`)
        return words.every((word) => full.includes(word))
    })
    return matches.sort((a, b) =>
        b.last.slice(0, 7).localeCompare(a.last.slice(0, 7)) ||
        starts(b) - starts(a) ||
        a.name.localeCompare(b.name)
    ).slice(0, limit)
}

// "Ashland, OR", "ashland or" and "Ashland, Oregon" all mean the same. The search service only knows names.
function split(text) {
    const zip = text.match(/^\s*(\d{5})(-\d{4})?\s*$/)
    if (zip) return { name: zip[1] }
    const comma = text.lastIndexOf(",")
    if (comma > 0) {
        const region = text.slice(comma + 1).trim()
        return { name: text.slice(0, comma).trim(), region: REGIONS[region.toUpperCase()] ?? region }
    }
    const words = text.trim().split(/\s+/)
    const region = words.length > 1 ? REGIONS[words.at(-1).toUpperCase()] : undefined
    return region ? { name: words.slice(0, -1).join(" "), region } : { name: text.trim() }
}

export async function findPlaces(text) {
    const { name, region = "" } = split(text)
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: region ? 50 : 20, language: "en" })}`)
    if (!res.ok) throw new Error(`Place search returned ${res.status}`)
    const { results = [] } = await res.json()
    return results
        .filter((item) => COUNTRIES.includes(item.country_code) && item.feature_code?.startsWith("PPL") && plain(item.admin1 ?? "").startsWith(plain(region)))
        .map((item) => ({ name: item.admin1 ? `${item.name}, ${item.admin1}` : item.name, latitude: item.latitude, longitude: item.longitude }))
        .filter((item, i, all) => all.findIndex((other) => other.name == item.name) == i)
}

// The next 48 hours in the place's own time: { times, columns }
export async function fetchAir([, latitude, longitude]) {
    const params = new URLSearchParams({ latitude, longitude, hourly: Object.values(AIR).join(), forecast_hours: 48, timezone: "auto", timeformat: "unixtime" })
    const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`)
    if (!res.ok) throw new Error(`Air quality returned ${res.status}`)
    const { hourly, utc_offset_seconds: offset } = await res.json()
    return { times: hourly.time.map((time) => time + offset), columns: Object.fromEntries(Object.entries(AIR).map(([name, key]) => [name, hourly[key]])) }
}

export function kilometers(a, b) {
    const rad = Math.PI / 180
    const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2
    return 12742 * Math.asin(Math.sqrt(h))
}
