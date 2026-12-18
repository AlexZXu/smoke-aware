# Smoke Aware overhaul

Status: Phase 1 built and tested locally, not published yet. Written 2026-12-18.

## Where things stand

- `wrcc.dri.edu/cgi-bin/smoke.pl` now redirects to `wrcc-archive.dri.edu` and returns 404. Daily Summary, Smoke Monitoring and Fetch all scrape WRCC, so any day not already in Firestore fails.
- AirFire (US Forest Service) publishes the same kind of data as plain CSV. Its AirNow file has 1,384 monitors, 1,338 of them reporting in the last 24 hours. The site shows about 100.
- AirFire's CSVs are PM2.5 only. The old wind, temperature and humidity columns need a separate weather source or they go away.
- `app/lib/sample_data` holds about 5,300 WRCC daily summaries, 2010 to 2024. That page is gone, so these are worth keeping.

## Data sources

All of the "use" rows answered without an API key on 2026-12-18.

| Source | What it adds | History checked | Decision |
|---|---|---|---|
| AirFire: AirNow monitors | Hourly PM2.5, US and Canada | 2014 on | Use, main source |
| AirFire: WRCC and AIRSIS | Temporary monitors placed near fires | 2010 / 2014 on | Use. Quiet in winter (8 live today) |
| AirNow hourly files | PM2.5 direct from EPA | recent | Use as fallback if AirFire is down |
| NOAA HMS smoke polygons | Where analysts see smoke from satellite, by density | 2006 on | Use |
| NOAA HMS fire points | Satellite fire detections with fire power | same archive | Use |
| NIFC incidents | Names and locations of current fires | current only | Use on the page, not in the model |
| HRRR-Smoke | NOAA's forecast of near-surface smoke, wind, mixing height | Dec 2020 on | Use. Large files, so added after a first model works |
| Open-Meteo air quality (CAMS) | PM2.5 and aerosol forecast by point | not confirmed | Maybe. Check history and usage limits first |
| EPA AQS hourly | Validated PM2.5, months late | 2014 on | Use to check the AirNow history |
| PurpleAir | Many more sensors | paid by usage | Skip. Cost, and terms on derived data |
| NASA FIRMS | Fire detections | needs a key | Skip. Overlaps HMS |

## How it fits together

    GitHub Actions (Python, every 3 hours)
      fetch sources -> clean -> wavelet features -> XGBoost -> one JSON file per day
                                                                    |
    Next.js on Vercel  <---------------- reads the JSON ------------+

    GitHub Actions (weekly): retrain, compare with the live model, promote only if better

- Python never runs on Vercel. The site only reads finished files.
- Daily JSON goes on a separate `data` branch. Models and training tables go in GitHub Releases. Firestore becomes a read-only archive, partly because one day of 1,400 monitors with hourly values may not fit its 1 MiB document limit.
- The site always shows when the data was last updated and which sources failed.

## The model

**Predicts**, for each monitor: tomorrow's mean PM2.5, and the chance tomorrow is a smoke day.

**Smoke day**: an HMS polygon covers the monitor and daily PM2.5 is well above that monitor's normal for the season on smoke-free days. Task 2.3 sets the exact threshold.

Why predict tomorrow instead of labelling today: today's label is built from PM2.5 and HMS. A model given the same two inputs would only relearn the rule and score unrealistically well. For today, the page shows the rule's result and calls it that.

**Wavelets**: db4, 4 levels, the same bands as the demo on alexxu.me. Each is computed on the 192 hours before the forecast is made. Decomposing a whole year at once would leak future hours into the features. AirFire's live file holds about 240 hours, so 192 fits.

**Testing**: train through 2024, tune on 2025, test once on 2026. No random folds, because neighbouring days and monitors are nearly copies of each other. The F1 will therefore not be comparable to the 0.52 from the research.

**It has to beat**: "tomorrow equals today", then the same model without wavelets, then HRRR-Smoke. If wavelets don't help, the site says so.

**Known trap**: the 2024 archive has no negative readings, but 2.8% of live AirNow readings are negative. The archive is cleaned and the live feed isn't. Both must go through one cleaning function.

## Tasks

Each phase ends with something you can look at. I stop there until you say go.

### Phase 1: get the site working again
- [x] 1.1 Save every existing Firestore day to a local file. **Check:** the day count and date range are printed, and three days match the site.
- [x] 1.2 Python fetcher for the three AirFire feeds, with one cleaning function. **Check:** `python -m pipeline.fetch --date 2026-12-17` prints monitors per feed, and five readings match AirNow's own hourly file.
- [x] 1.3 Daily JSON with mean, max, hourly values, name, state and position, using each monitor's local day. **Check:** open the file. A test covers a day with a clock change.
- [x] 1.4 Switch Daily Summary, Smoke Monitoring and Fetch to the new data. **Check:** no live code calls wrcc.dri.edu, and all three pages load for yesterday and for 2020-09-10.
- [ ] 1.5 Scheduled job writing to the `data` branch. **Check:** two scheduled runs pass. With one source's URL broken on purpose, the job still publishes and names the missing source.

### Phase 2: more data and history
- [ ] 2.1 HMS smoke and fire points, NIFC incidents. **Check:** smoke drawn for 2024-09-10 matches NOAA's own map.
- [ ] 2.2 Backfill 2018 to 2026. **Check:** a table of monitors, hours and percent missing by year, plus agreement with EPA AQS for one year.
- [ ] 2.3 Smoke-day labels. **Check:** a table of smoke days by state and year. You review 20 labelled days, including September 2020 in Oregon and June 2023 in New York.

### Phase 3: model
- [ ] 3.1 Wavelet features. **Check:** the bands add back up to the original series, and changing future readings doesn't change any feature.
- [ ] 3.2 Baselines. **Check:** their scores are written down before XGBoost is trained.
- [ ] 3.3 XGBoost with and without wavelets. **Check:** one results table with error, F1, precision, recall and calibration, also split by region and season.
- [ ] 3.4 Add HRRR-Smoke and weather. **Check:** a new row in the same table. Kept only if it helps.
- [ ] 3.5 Daily predictions. **Check:** features computed live equal features computed from saved copies of the same hours.

### Phase 4: keep improving it
- [ ] 4.1 Save every prediction, then score it once the day is over. **Check:** a running log with one line per day.
- [ ] 4.2 Weekly retrain. A new model goes live only if it beats the current one on both recent weeks and the last full fire season. Recent weeks alone would let a quiet winter pick the model. **Check:** a deliberately bad model is rejected, and going back to the old one takes one command.

### Phase 5: the page
- [ ] 5.1 Daily Summary rebuilt. **Check:** you compare it side by side with the current one before it replaces it.
- [ ] 5.2 Monitor page: hourly line, wavelet bands underneath, tomorrow's forecast. **Check:** the numbers match the JSON.
- [ ] 5.3 "How well does this work" page with live scores against the baselines, including bad weeks. **Check:** matches the log from 4.1.
- [ ] 5.4 Restyle the other pages and remove unused packages. **Check:** screenshots at 390, 820 and 1440 px, with `globals.css` under 60 lines (120 now).
- [ ] 5.5 Update the README and the alexxu.me write-up. **Check:** every claim matches something in the repo.

## What the Daily Summary becomes

Placeholder numbers:

    Smoke Aware                        Summary  Monitors  Download  Ask  Near you  About

    Thursday, December 17, 2026                                        [date picker]
    Smoke was over 12 of 1,338 monitors. The highest daily average was
    41 µg/m³ in Quincy, California. Tomorrow looks similar.

    [map: smoke outlines, fires, monitors coloured by AQI]

    Monitor          State   Mean   Max   Smoke   Tomorrow
    Quincy           CA        41    88   heavy   35 (likely smoke)
    ...25 rows, filter by state, show all

    Updated 15:10 UTC. AIRSIS did not respond. AirNow data is preliminary.

Design rules:
- Plain light page, system font, one column, a line of text links in place of the sidebar.
- Colour only where it means something (AQI, smoke density).
- No gradient, cards, shadows, pills, popups or icons. Browser date picker and `<details>` in place of custom ones.
- The summary sentence is filled in from numbers by ordinary code, not written by an LLM.

## Not in this plan

PurpleAir, accounts, alerts, changes to the AI assistant beyond its styling, and anything from Emory's servers. The model is a fresh version built from public data.
