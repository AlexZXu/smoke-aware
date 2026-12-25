import { addDays } from "../lib/dates.js"

// Map styles and the order things are drawn in. All sources here need no key except Esri's.
const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best"
const ARCGIS_KEY = process.env.NEXT_PUBLIC_ARCGIS_KEY
const NASA_CREDIT = '<a href="https://www.earthdata.nasa.gov/gibs" target="_blank" rel="noreferrer">NASA GIBS</a>'

const SHARP = ARCGIS_KEY
    ? {
        type: "raster", tileSize: 256, maxzoom: 19,
        tiles: [`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${ARCGIS_KEY}`],
        attribution: "Powered by Esri. Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    }
    : {
        type: "raster", tileSize: 256, maxzoom: 8, attribution: NASA_CREDIT,
        tiles: [`${GIBS}/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`],
    }

// NASA's photo of one day. VIIRS is sharper but starts late in 2015.
export function photoTiles(date) {
    const product = date >= "2016-01-01" ? "VIIRS_SNPP_CorrectedReflectance_TrueColor" : "MODIS_Terra_CorrectedReflectance_TrueColor"
    return `${GIBS}/${product}/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`
}

const PHOTO_TRIES = 4

// NASA posts a day's photo some hours after the satellite passes, so step back to the last one there is
export async function findPhoto([, date]) {
    for (let back = 0; back < PHOTO_TRIES; back++) {
        const day = addDays(date, -back)
        const tile = photoTiles(day).replace("{z}/{y}/{x}", "3/3/2")
        const res = await fetch(tile).catch(() => null)
        if (res?.ok) return { date: day, exact: back == 0 }
    }
    return { date: null }
}

// Fainter up close, where one outline can fill the screen
const smokeOpacity = (by) => ["match", ["get", "density"], "heavy", 0.34 * by, "medium", 0.26 * by, 0.17 * by]

const sized = (least, more) => ["+", least, ["*", more, ["sqrt", ["get", "weight"]]]]
const shown = (least) => ["min", 1, ["+", least, ["*", 2.5, ["get", "weight"]]]]

const NAME = ["coalesce", ["get", "name:en"], ["get", "name"]]
const PLACE_FILTER = (kind) => ["==", ["get", "class"], kind]
const empty = () => ({ type: "geojson", data: { type: "FeatureCollection", features: [] } })

function places(dark, font) {
    const text = {
        "text-color": dark ? "rgba(255,255,255,0.92)" : "#47535a",
        "text-halo-color": dark ? "rgba(10,18,22,0.75)" : "#ffffff",
        "text-halo-width": 1.2,
    }
    const label = (id, kind, extra, layout) => ({
        id, type: "symbol", source: "places", "source-layer": "place", filter: PLACE_FILTER(kind), ...extra,
        layout: { "text-field": NAME, "text-font": [font], "text-max-width": 8, ...layout }, paint: text,
    })
    return [
        label("label-country", "country", { maxzoom: 6, filter: ["all", PLACE_FILTER("country"), ["step", ["zoom"], ["in", ["get", "iso_a2"], ["literal", ["US", "CA", "MX"]]], 3.6, true]] }, { "text-size": 12, "text-transform": "uppercase", "text-letter-spacing": 0.09 }),
        label("label-state", "state", { minzoom: 3.8, maxzoom: 7.5 }, { "text-size": 11, "text-transform": "uppercase", "text-letter-spacing": 0.08 }),
        label("label-city", "city", { minzoom: 4.2 }, { "text-size": ["interpolate", ["linear"], ["zoom"], 4, 11, 10, 15], "symbol-sort-key": ["get", "rank"] }),
        label("label-town", "town", { minzoom: 8 }, { "text-size": 12 }),
    ]
}

function borders(dark) {
    const line = (id, level, width, opacity) => ({
        id, type: "line", source: "places", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], level], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": dark ? "#ffffff" : "#8a979d", "line-width": width, "line-opacity": ["interpolate", ["linear"], ["zoom"], 3, opacity * 0.5, 5, opacity] },
    })
    return [line("border-state", 4, 0.6, dark ? 0.45 : 0.8), line("border-country", 2, 1, dark ? 0.75 : 1)]
}

export function buildStyle(base, font) {
    const dark = base != "plain"
    const ground = dark
        ? [
            { id: "sharp", type: "raster", source: "sharp" },
            { id: "photo", type: "raster", source: "photo", layout: { visibility: "none" }, paint: { "raster-fade-duration": 150 } },
        ]
        : [
            { id: "land", type: "background", paint: { "background-color": "#f1f2f0" } },
            { id: "water", type: "fill", source: "places", "source-layer": "water", paint: { "fill-color": "#cfdde4" } },
            { id: "roads", type: "line", source: "places", "source-layer": "transportation", minzoom: 6, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]], paint: { "line-color": "#d5d9da", "line-width": 1 } },
        ]

    return {
        version: 8,
        projection: { type: "globe" },
        sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.7, 5, 0.4, 7, 0] },
        sources: {
            ...(dark ? { sharp: SHARP, photo: { type: "raster", tileSize: 256, maxzoom: 9, attribution: NASA_CREDIT, tiles: [photoTiles("2023-06-07")] } } : {}),
            places: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © OpenMapTiles, data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>' },
            smoke: empty(), fires: empty(), incidents: empty(), monitors: empty(),
        },
        layers: [
            ...ground,
            ...borders(dark),
            // Thicker outlines sit inside thinner ones, so the shading adds up
            {
                id: "smoke", type: "fill", source: "smoke",
                paint: { "fill-color": dark ? "#e9d8bd" : "#6b5a44", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, smokeOpacity(1), 7, smokeOpacity(0.5)] },
            },
            {
                id: "smoke-edge", type: "line", source: "smoke",
                paint: { "line-color": dark ? "#f3e6d0" : "#6b5a44", "line-opacity": 0.22, "line-width": 0.6 },
            },
            {
                // Triangles, so an orange fire is not taken for an orange monitor. Bigger is more fire power, in megawatts.
                id: "fires", type: "symbol", source: "fires",
                layout: {
                    "icon-image": "triangle", "icon-allow-overlap": true, "icon-ignore-placement": true, "symbol-sort-key": ["get", "power"],
                    "icon-size": ["interpolate", ["linear"], ["zoom"],
                        1.8, ["min", 0.3, ["+", 0.07, ["*", 0.005, ["sqrt", ["get", "power"]]]]],
                        3, ["min", 0.5, ["+", 0.12, ["*", 0.009, ["sqrt", ["get", "power"]]]]],
                        5, ["min", 0.9, ["+", 0.28, ["*", 0.018, ["sqrt", ["get", "power"]]]]],
                        8, ["min", 1.6, ["+", 0.55, ["*", 0.035, ["sqrt", ["get", "power"]]]]]],
                },
                paint: { "icon-color": dark ? "#ff6a2b" : "#d9480f", "icon-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.7, 6, 1] },
            },
            ...places(dark, font),
            {
                id: "wind", type: "symbol", source: "monitors", filter: ["has", "wind"],
                layout: {
                    "icon-image": "arrow", "icon-rotation-alignment": "map", "icon-rotate": ["+", ["get", "wind_dir"], 180],
                    "icon-size": ["interpolate", ["linear"], ["get", "wind"], 0, 0.5, 8, 1.2], "icon-padding": 1, "icon-offset": [0, -15],
                },
                paint: { "icon-color": dark ? "#ffffff" : "#1c2326" },
            },
            {
                // Under the monitors. Bigger is more acres burned, and only the largest show from far out.
                id: "incidents", type: "circle", source: "incidents",
                filter: ["step", ["zoom"], [">=", ["get", "acres"], 10000], 4, [">=", ["get", "acres"], 1000], 5, true],
                paint: {
                    "circle-radius": ["interpolate", ["linear"], ["zoom"],
                        2, ["min", 6, ["+", 1.4, ["/", ["sqrt", ["get", "acres"]], 90]]],
                        3, ["min", 8, ["+", 1.8, ["/", ["sqrt", ["get", "acres"]], 65]]],
                        5, ["min", 13, ["+", 4.5, ["/", ["sqrt", ["get", "acres"]], 45]]],
                        8, ["min", 22, ["+", 9, ["/", ["sqrt", ["get", "acres"]], 30]]]],
                    "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": dark ? "#ffffff" : "#1c2326",
                    "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 2, 0.7, 5, 1.2, 8, 1.6],
                },
            },
            {
                id: "monitors", type: "circle", source: "monitors",
                layout: { "circle-sort-key": ["get", "order"] },
                paint: {
                    "circle-color": ["get", "color"],
                    // Worse readings are larger and solid. Clean ones are small and faint until zoomed in.
                    "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, sized(1.6, 2.8), 4, sized(2.7, 3.7), 8, sized(6.5, 4)],
                    "circle-opacity": ["interpolate", ["linear"], ["zoom"], 3, shown(0.7), 6, 1],
                    "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 3, shown(0), 6, 1],
                    "circle-stroke-color": dark ? "rgba(10,18,22,0.85)" : "#47535a",
                    "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 6, 1],
                },
            },
            {
                id: "selected", type: "circle", source: "monitors", filter: ["==", ["get", "id"], ""],
                paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 7, 8, 13], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": dark ? "#ffffff" : "#1c2326", "circle-stroke-width": 2.5 },
            },
        ],
    }
}
