// What monitors can be coloured by. Each step is [lowest value, colour, label]. `calm` is the step for nothing unusual.
// EPA's AQI colours by PM2.5 in µg/m³, 2024 breakpoints
const AQI = [
    [-Infinity, "#00e400", "Good"],
    [9.1, "#ffff00", "Moderate"],
    [35.5, "#ff7e00", "Unhealthy for sensitive groups"],
    [55.5, "#ff0000", "Unhealthy"],
    [125.5, "#8f3f97", "Very unhealthy"],
    [225.5, "#7e0023", "Hazardous"],
]
const BLUES = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#1b64be", "#0e3d7e"]
const ORANGES = ["#fde3d3", "#f9b48d", "#f47230", "#c04d12", "#7d2e05"]

function steps(colors, lows) {
    return colors.map((color, i) => [i == 0 ? -Infinity : lows[i - 1], color])
}

export const METRICS = {
    pm25: { label: "PM2.5", unit: "µg/m³", decimals: 1, calm: 0, steps: AQI },
    excess: {
        label: "Above normal", unit: "µg/m³", decimals: 1, signed: true, calm: 1,
        steps: steps(["#338ced", "#efefef", "#f6b9a8", "#ec7a63", "#d03b32", "#7d1416"], [-2, 2, 10, 25, 50]),
        value: (monitor, reading) => reading == null || monitor.normal == null ? null : reading - monitor.normal,
    },
    // `hidden` keeps these two out of the left panel until there is a live forecast
    predicted: { hidden: true, label: "Forecast", unit: "µg/m³", decimals: 1, calm: 0, steps: AQI },
    chance: {
        hidden: true, label: "Smoke chance", unit: "%", decimals: 0, calm: 0, steps: steps(ORANGES, [10, 25, 50, 75]),
        value: (monitor) => monitor.chance == null ? null : monitor.chance * 100,
    },
    wind: { label: "Wind speed", unit: "m/s", decimals: 1, steps: steps(BLUES, [1, 2, 4, 6, 9]) },
    temp: { label: "Temperature", unit: "°C", decimals: 1, steps: steps(["#0f4a96", "#338ced", "#9dc8f7", "#efefef", "#f6b9a8", "#ec7a63", "#a8201f"], [-10, 0, 10, 18, 25, 32]) },
    humidity: { label: "Humidity", unit: "%", decimals: 0, steps: steps(BLUES, [20, 35, 50, 65, 80]) },
    mixing: {
        label: "Mixing height", unit: "m", decimals: 0, steps: steps(BLUES, [250, 500, 1000, 1500, 2500]),
    },
}

// Charts and tables also show fields that aren't map layers. Tables use shorter headings.
export const FIELDS = {
    ...METRICS,
    max: { ...METRICS.pm25, label: "Peak hour" },
    normal: { ...METRICS.pm25, label: "Normal" },
    smoke: { label: "Smoke" },
    fire_km: { label: "Nearest fire", unit: "km", decimals: 0, limit: 1000 },
    fires_500km: { label: "Fires within 500 km", short: "Fires in 500 km", decimals: 0 },
    fires_upwind: { label: "Fires upwind", decimals: 0 },
    wind: { ...METRICS.wind, label: "Wind" },
    wind_dir: { label: "Wind from" },
    temp: { ...METRICS.temp, short: "Temp." },
}

export function formatNumber(value, { decimals, limit }) {
    if (value == null) return "–"
    if (limit != null && value >= limit) return `${limit.toLocaleString("en-US")}+`
    return value.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).replace("-", "−")
}

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
export const compass = (degrees) => POINTS[Math.round(degrees / 45) % 8]

export const SMOKE = ["None", "Light", "Medium", "Heavy"]
const NO_VALUE = "#aab4b8"

export function stepOf(metric, value) {
    if (value == null) return null
    return METRICS[metric].steps.findLast(([low]) => value >= low)
}

// How much a monitor should stand out, 0 to 1. Clean air stays quiet. Weather has no bad end, so every monitor counts the same.
export function weightOf(metric, value) {
    const { steps, calm } = METRICS[metric]
    if (calm == null) return 0.12
    if (value == null) return 0
    return Math.max(0, steps.indexOf(stepOf(metric, value)) - calm) / (steps.length - 1 - calm)
}

export const colorOf = (metric, value) => stepOf(metric, value)?.[1] ?? NO_VALUE

export function format(metric, value) {
    if (value == null) return "–"
    const { decimals, signed } = METRICS[metric]
    const text = Math.abs(value).toFixed(decimals)
    return (value < 0 ? "−" : signed ? "+" : "") + text
}

const FAULT = 1000  // µg/m³. The training table drops daily means above this as instrument faults, and so does the map.

// The PM2.5 a monitor shows: an hour of the day, today's latest hour, or the day's mean
function readingOf(monitor, hour, live) {
    if (hour != null) return monitor.hourly?.[hour] ?? null
    if (live) return monitor.hourly?.findLast((value) => value != null) ?? null
    return monitor.mean > FAULT ? null : monitor.mean ?? null
}

// Adds `reading` and `value`, the number the colour stands for
export function measure(monitors, metric, hour, live) {
    const { value } = METRICS[metric]
    return monitors.map((monitor) => {
        const reading = readingOf(monitor, hour, live)
        const shown = metric == "pm25" ? reading : value ? value(monitor, reading) : monitor[metric] ?? null
        return { ...monitor, reading, value: shown }
    })
}
