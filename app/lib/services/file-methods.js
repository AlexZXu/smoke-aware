const GENERAL_FIELDS = ",,,,Position (Deg.),,Concentration (ug/m3),,,Wind,,Air Temperature (Deg C),,,Humidity (Percent),,,Barometer,Battery Voltage (volts),,,Air Flow (totalizer),,"
const SPECIFIC_FIELDS = "Date,Station,Station Id,State,Latitude,Longitude,Mean,Max,Min,Ave Vel. (m/s),V. Dir. (Deg),Mean,Max,Min,Mean,Max,Min,Baro. Pressure (mbars),Mean,Max,Min,Mean,Time of latest ob,Airfire QC Report"
const ROW_FIELDS = ["name", "stationId", "state", "latitude", "longitude", "ConcentrationMean", "ConcentrationMax", "ConcentrationMin", "WindAvg", "WindDir", "TempMean", "TempMax", "TempMin", "HumidityMean", "HumidityMax", "HumidityMin", "BaroPress", "VoltageMean", "VoltageMax", "VoltageMin", "AirFlowMean", "LastObv", "qcReportLink"]
const HOURS = Array.from({ length: 24 }, (_, i) => i)

function csvLine(cells) {
    return cells.map((cell) => {
        const text = String(cell ?? "")
        return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
    }).join(",") + "\n"
}

function dateParts(day) {
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth() + 1;
    const date = day.getUTCDate();
    return {
        query: `year=${year}&month=${month}&day=${date}`,
        dateString: month + "/" + date + "/" + year,
        fileDateString: month + "-" + date + "-" + year,
    }
}

export async function writeData(day, hourly, zip) {
    const { query, dateString, fileDateString } = dateParts(day)
    const res = await fetch(`/api/day-summaries?${query}${hourly ? "&hourly=1" : ""}`)
    const data = await res.json();
    const rows = Array.isArray(data.response) ? data.response : []

    let csv = GENERAL_FIELDS + (hourly ? ",Concentration by hour (ug/m3)" + ",".repeat(23) : "") + "\n"
    csv += SPECIFIC_FIELDS + (hourly ? HOURS.map((hour) => `,${hour}:00`).join("") : "") + "\n"
    for (const row of rows) {
        csv += csvLine([dateString, ...ROW_FIELDS.map((field) => row[field]), ...(hourly ? row.hourly : [])])
    }

    zip.file(`summary-${fileDateString}.csv`, csv);
    const url = URL.createObjectURL(new File([csv], "file.csv"))
    return {date: dateString, fileDate: fileDateString, url: url};
}

export async function writeSingleSmokeData(station, day) {
    const { query, dateString, fileDateString } = dateParts(day)
    const res = await fetch(`/api/hourly/${station.stationId}?${query}`)
    const data = await res.json();

    let csv = csvLine([`Name: ${station.name}`, `Id: ${station.stationId}`, ""])
    csv += csvLine([`Latitude: ${station.latitude}`, `Longitude: ${station.longitude}`, ""])
    if (data.response.error) {
        csv += "No data available for this monitor and date,,\n"
    }
    else {
        csv += "Date,Hour,Concentration (ug/m3)\n"
        for (const hour of HOURS) {
            csv += csvLine([dateString, `${hour}:00`, data.response.hourly[hour]])
        }
    }

    const url = URL.createObjectURL(new File([csv], "file.csv"))
    return {date: dateString, fileDate: fileDateString, url: url, smokeId: station.stationId};
}
