import { colorOf, stepOf } from "../map/scales"

export const NORMAL = "#fff"
export const LINE = "#8cc0f5"
export const SMOKE_DAY = "#d8b08a"

// The map's colours, tuned for thin bars on a dark panel: clean air stays quiet and the two darkest steps are lifted to stay visible
const ON_PANEL = { "Good": "rgb(255 255 255 / 0.36)", "Moderate": "#dccb3f", "Very unhealthy": "#a95cba", "Hazardous": "#bb2450" }
export const barColor = (value) => value == null ? null : ON_PANEL[stepOf("pm25", value)[2]] ?? colorOf("pm25", value)

// A year of these sit side by side, so ordinary days step back further than they do as bars
const IN_GRID = { "Good": "rgb(255 255 255 / 0.14)", "Moderate": "rgb(220 203 63 / 0.5)" }
export const cellColor = (value) => value == null ? null : IN_GRID[stepOf("pm25", value)[2]] ?? barColor(value)

export const barsOf = (values) => ({ values, colors: values.map(barColor) })

// Room above the highest value, and never so little that ordinary air looks like a peak
export const topOf = (...lists) => Math.max(15, ...lists.flat().filter((value) => value != null)) * 1.06
