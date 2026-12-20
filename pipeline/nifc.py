# Reads the fires that are being managed right now from the National Interagency Fire Center.
# There is no history here: an incident leaves the list soon after it is out.
# Usage: python3 -m pipeline.nifc
import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timezone

URL = os.environ.get("NIFC_URL", "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query")
FIELDS = ["IrwinID", "IncidentName", "IncidentTypeCategory", "POOState", "IncidentSize", "PercentContained",
          "FireDiscoveryDateTime", "ModifiedOnDateTime_dt"]
MIN_ACRES = 100  # most of the list is small fires that never put up much smoke


def stamp(ms):
    if (ms is None):
        return None
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def load_incidents():
    incidents = []
    while (True):
        # The service hands out a page at a time and says when there is more
        query = urllib.parse.urlencode({"where": f"IncidentSize >= {MIN_ACRES}", "outFields": ",".join(FIELDS),
                                        "orderByFields": "IncidentSize DESC", "resultOffset": len(incidents), "f": "geojson"})
        with urllib.request.urlopen(f"{URL}?{query}", timeout=120) as res:
            page = json.load(res)
        if ("features" not in page):
            raise ValueError(f"NIFC answered {page}")
        for feature in page["features"]:
            info = feature["properties"]
            lon, lat = feature["geometry"]["coordinates"]
            incidents.append({
                "id": info["IrwinID"].strip("{}"),
                "name": info["IncidentName"].strip(),
                "type": info["IncidentTypeCategory"],  # WF wildfire, RX prescribed burn
                "state": (info["POOState"] or "").removeprefix("US-"),
                "latitude": round(lat, 4),
                "longitude": round(lon, 4),
                "acres": round(info["IncidentSize"]),
                "contained": info["PercentContained"],  # percent, often not reported
                "discovered": stamp(info["FireDiscoveryDateTime"]),
                "modified": stamp(info["ModifiedOnDateTime_dt"]),
            })
        if (not page.get("properties", {}).get("exceededTransferLimit")):
            return incidents


def main():
    incidents = load_incidents()
    print(f"{len(incidents)} incidents of {MIN_ACRES} acres or more")
    for i in incidents[:5]:
        print(f"  {i['name']}, {i['state']}: {i['acres']} acres, {i['contained']}% contained, found {i['discovered']}")


if (__name__ == "__main__"):
    main()
