"use client"

import PageWrapper from "../PageWrapper"
import PageHeader from "../PageHeader"
import React from "react"
import Image from "next/image"
import { IoMdInformationCircleOutline } from "react-icons/io"
import { IoClose } from "react-icons/io5"

//information about various pollutants
const pollutantInformation = {
  co: {
    sources: "Typically originates from incomplete combustion of carbon fuels, such as that which occurs in car engines and power plants.",
    effects: "When inhaled, carbon monoxide can prevent the blood from carrying oxygen. Exposure may cause dizziness, nausea and headaches. Exposure to extreme concentrations can lead to loss of consciousness.",
    average: "100 ppb",
  },
  no2: {
    sources: "Main sources are fuel burning processes, such as those used in industry and transportation.",
    effects: "Exposure may cause increased bronchial reactivity in patients with asthma, lung function decline in patients with Chronic Obstructive Pulmonary Disease (COPD), and increased risk of respiratory infections, especially in young children.",
    average: "53 ppb",
  },
  o3: {
    sources: "Ozone is created in a chemical reaction between atmospheric oxygen, nitrogen oxides, carbon monoxide and organic compounds, in the presence of sunlight.",
    effects: "Ozone can irritate the airways and cause coughing, a burning sensation, wheezing and shortness of breath. Additionally, ozone is one of the major components of photochemical smog.",
    average: "50 ppb",
  },
  pm10: {
    sources: "Main sources are combustion processes (e.g. indoor heating, wildfires), mechanical processes (e.g. construction, mineral dust, agriculture) and biological particles (e.g. pollen, bacteria, mold).",
    effects: "Inhalable particles can penetrate into the lungs. Short term exposure can cause irritation of the airways, coughing, and aggravation of heart and lung diseases, expressed as difficulty breathing, heart attacks and even premature death.",
    average: "50 ug/m3",
  },
  pm25: {
    sources: "Main sources are combustion processes (e.g. power plants, indoor heating, car exhausts, wildfires), mechanical processes (e.g. construction, mineral dust) and biological particles (e.g. bacteria, viruses).",
    effects: "Fine particles can penetrate into the lungs and bloodstream. Short term exposure can cause irritation of the airways, coughing and aggravation of heart and lung diseases, expressed as difficulty breathing, heart attacks and even premature death.",
    average: "7.8 ug/m3",
  },
  so2: {
    sources: "Main sources are burning processes of sulfur-containing fuel in industry, transportation and power plants.",
    effects: "Exposure causes irritation of the respiratory tract, coughing and generates local inflammatory reactions. These in turn, may cause aggravation of lung diseases, even with short term exposure.",
    average: "3 ppb",
  },
}

//pollutants default state (before a ZIP is submitted)
const defaultPollutants = [
  { code: "co", displayName: "CO", fullName: "Carbon monoxide", concentration: { value: 0, units: "PARTS_PER_BILLION" } },
  { code: "no2", displayName: "NO2", fullName: "Nitrogen dioxide", concentration: { value: 0, units: "PARTS_PER_BILLION" } },
  { code: "o3", displayName: "O3", fullName: "Ozone", concentration: { value: 0, units: "PARTS_PER_BILLION" } },
  { code: "pm10", displayName: "PM10", fullName: "Inhalable particulate matter", concentration: { value: 0, units: "ug/m3" } },
  { code: "pm25", displayName: "PM2.5", fullName: "Fine particulate matter", concentration: { value: 0, units: "ug/m3" } },
  { code: "so2", displayName: "SO2", fullName: "Sulfur dioxide", concentration: { value: 0, units: "PARTS_PER_BILLION" } },
]

const aqiLevels = [
  { range: "0-50", label: "Good", color: "#00E400" },
  { range: "51-100", label: "Moderate", color: "#FFFF00" },
  { range: "101-150", label: "Unhealthy for Sensitive Groups", color: "#FF7E00" },
  { range: "151-200", label: "Unhealthy", color: "#FF0000" },
  { range: "201-300", label: "Very Unhealthy", color: "#8F3F97" },
  { range: "300+", label: "Hazardous", color: "#7E0023" },
]

function determineColor(currAqi) {
  if (currAqi <= 50) return "#00E400"
  if (currAqi <= 100) return "#FFFF00"
  if (currAqi <= 150) return "#FF7E00"
  if (currAqi <= 200) return "#FF0000"
  if (currAqi <= 300) return "#8F3F97"
  return "#7E0023"
}

const unitLabel = (units) => units == "PARTS_PER_BILLION" ? "ppb" : "ug/m3"

export default function AroundYou() {
  const [zip, setZip] = React.useState("")
  const [currZip, setCurrZip] = React.useState("")
  const [aqi, setAqi] = React.useState(0)
  const [color, setColor] = React.useState("#ffffff")
  const [forecastData, setForecastData] = React.useState([])
  const [forecastField, setForecastField] = React.useState("aqi")
  const [pollutants, setPollutants] = React.useState(defaultPollutants)
  const [loading, setLoading] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState("")

  //pollutant selected for the info modal
  const [about, setAbout] = React.useState(null)

  async function getData(e) {
    e?.preventDefault()
    if (zip.trim() == "") return

    setLoading(true)
    setErrorMessage("")

    try {
      //fetch current air quality data
      const res = await fetch(`/api/current-aqi?zip=${zip}`)
      const data = await res.json()
      const result = data.current
      const currentAqi = result.indexes[1].aqi

      setCurrZip(zip)
      setAqi(currentAqi)
      setColor(determineColor(currentAqi))
      setPollutants(result.pollutants)

      //fetch forecast
      const forecastRes = await fetch(`/api/forecast?zip=${zip}`)
      const forecastJson = await forecastRes.json()

      //for each data point in forecast result create a more convenient accessible object
      const parsedData = forecastJson.forecast.map((dataPoint) => {
        const point = {
          dateTime: new Date(dataPoint.dateTime),
          aqi: dataPoint.indexes[1].aqi, //current aqi using US index
          data: { aqi: { value: dataPoint.indexes[1].aqi } },
        }
        for (const p of dataPoint.pollutants) {
          point.data[p.code] = { value: p.concentration.value, units: p.concentration.units, displayName: p.displayName }
        }
        return point
      })

      setForecastData(parsedData)
    } catch (err) {
      console.error(err)
      setErrorMessage("Could not find air quality data for that ZIP. Check the ZIP and try again.")
    } finally {
      setLoading(false)
    }
  }

  const forecastPollutant = pollutants.find((item) => item.code == forecastField)
  const forecastHeader = forecastField == "aqi"
    ? "AQI"
    : `${forecastPollutant?.displayName ?? forecastField.toUpperCase()} (${unitLabel(forecastPollutant?.concentration.units)})`

  return (
    <PageWrapper currType="around">
      <PageHeader title="Around You" description="Current air quality and a 48-hour forecast for your ZIP code." />

      <div className="card">
        <form className="card-body flex flex-col gap-3 sm:flex-row sm:items-center" onSubmit={getData}>
          <label htmlFor="zip" className="label sm:mr-2">Find information about your ZIP</label>
          <div className="flex flex-1 gap-3">
            <input
              id="zip"
              inputMode="numeric"
              placeholder="ZIP code"
              value={zip}
              className="field w-full sm:max-w-xs"
              onChange={(e) => setZip(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Loading..." : "Submit"}
            </button>
          </div>
        </form>
      </div>

      <div className="card flex min-h-0 flex-1 flex-col">
        <div className="card-header">
          <div className="font-medium text-slate-200">
            {
              errorMessage ? <span className="text-rose-300">{errorMessage}</span> :
              currZip == "" ? "Enter a ZIP for results." :
              <>Showing results for <span className="font-semibold text-white">{currZip}</span></>
            }
          </div>
          <div className="flex items-center gap-2 text-sm text-slate-400">
            Attribution to:
            <Image src="/images/google_on_non_white_hdpi.png" alt="Google" width={65} height={20} />
          </div>
        </div>

        <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-8 overflow-auto p-4 sm:p-6">
          {/* AQI + legend */}
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-center sm:gap-10">
            <div className="flex flex-col items-center">
              <div className="text-lg text-slate-300">AQI</div>
              <div className="text-6xl font-semibold leading-none" style={{ color }}>{aqi}</div>
            </div>
            <div className="hidden h-20 border-l border-slate-700 sm:block" />
            <div className="grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm text-slate-300 sm:grid-flow-col sm:grid-rows-3">
              {aqiLevels.map((level) => (
                <div key={level.range} className="flex items-center gap-2">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: level.color }} />
                  <span className="w-16 font-bold text-white">{level.range}</span>
                  <span>{level.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Pollutants */}
          <section className="flex flex-col items-center gap-3">
            <h2 className="text-lg font-semibold text-slate-100">Pollutants</h2>
            <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {pollutants.map((val) => (
                <div className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-3 text-center" key={val.code}>
                  <div className="flex items-center gap-1">
                    <span className="font-bold">{val.displayName}</span>
                    <button
                      type="button"
                      className="text-sm text-slate-400 hover:text-white"
                      aria-label={`About ${val.displayName}`}
                      onClick={() => setAbout({ ...val, ...pollutantInformation[val.code] })}
                    >
                      <IoMdInformationCircleOutline />
                    </button>
                  </div>
                  <div className="text-xs text-slate-400">{val.fullName}</div>
                  <div className="mt-1 font-bold">{val.concentration.value} <span className="font-normal text-slate-300">{unitLabel(val.concentration.units)}</span></div>
                </div>
              ))}
            </div>
          </section>

          {/* Forecast */}
          <section className="flex w-full flex-col items-center gap-4">
            <h2 className="text-center text-lg font-semibold text-slate-100">
              Forecast <span className="font-normal text-slate-400">(next 48 hours)</span>
            </h2>
            <div className="flex items-center gap-2">
              <label htmlFor="forecast-field" className="label">Field</label>
              <select id="forecast-field" value={forecastField} onChange={(e) => setForecastField(e.target.value)} className="field">
                <option value="aqi">AQI</option>
                <option value="co">CO</option>
                <option value="no2">NO2</option>
                <option value="o3">O3</option>
                <option value="pm10">PM10</option>
                <option value="pm25">PM2.5</option>
                <option value="so2">SO2</option>
              </select>
            </div>
            <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-slate-800">
              <table className="data-table table-fixed">
                <thead>
                  <tr>
                    <th className="py-2">Hour of Day</th>
                    <th className="py-2">{forecastHeader}</th>
                  </tr>
                </thead>
                <tbody>
                  {forecastData.length == 0 && (
                    <tr>
                      <td colSpan={2} className="py-4 text-slate-500">Submit a ZIP to see the forecast.</td>
                    </tr>
                  )}
                  {forecastData.map((dataPoint, index) => {
                    const value = dataPoint.data[forecastField]?.value
                    return (
                      <tr key={index}>
                        <td className="text-slate-300">
                          {dataPoint.dateTime.toLocaleTimeString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', hour12: true })}
                        </td>
                        <td className="font-medium text-violet-200" style={forecastField == "aqi" ? { color: determineColor(value) } : {}}>
                          {value}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      {about && (
        <div className="modal-backdrop" onClick={() => setAbout(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon absolute right-3 top-3 text-xl" aria-label="Close" onClick={() => setAbout(null)}>
              <IoClose />
            </button>
            <div className="flex flex-col items-center gap-3 px-4 text-center">
              <div>
                <h2 className="text-2xl font-bold">About {about.displayName}</h2>
                <div className="text-lg font-semibold text-slate-200">{about.fullName}</div>
              </div>
              <p className="text-sm text-slate-300"><span className="font-bold text-slate-100">Sources:</span> {about.sources}</p>
              <p className="text-sm text-slate-300"><span className="font-bold text-slate-100">Effects:</span> {about.effects}</p>
              <p className="font-semibold text-slate-100">The global average is {about.average}</p>
            </div>
          </div>
        </div>
      )}
    </PageWrapper>
  )
}
