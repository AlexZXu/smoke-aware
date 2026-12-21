# Copies every day in the old Firestore "day-summaries" collection to a local file.
# Read only. Usage: python3 -m pipeline.backup_firestore
import gzip
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter

URL = "https://firestore.googleapis.com/v1/projects/smoke-tracker-app/databases/(default)/documents/day-summaries"
OUT = "backup/day-summaries.jsonl.gz"
PAGE_SIZE = 100


def decode(value):
    # Firestore wraps every value in its type, e.g. {"doubleValue": 1.5}
    kind, inner = next(iter(value.items()))
    if kind == "integerValue":
        return int(inner)
    if kind == "arrayValue":
        return [decode(v) for v in inner.get("values", [])]
    if kind == "mapValue":
        return {k: decode(v) for k, v in inner.get("fields", {}).items()}
    return inner


def get_page(token):
    params = {"pageSize": PAGE_SIZE}
    if token:
        params["pageToken"] = token
    for attempt in range(5):
        try:
            with urllib.request.urlopen(f"{URL}?{urllib.parse.urlencode(params)}", timeout=120) as res:
                return json.load(res)
        except (urllib.error.URLError, TimeoutError) as e:
            # a refusal will not fix itself, so only wait out server trouble
            if isinstance(e, urllib.error.HTTPError) and e.code < 500 or attempt == 4:
                raise
            time.sleep(2**attempt)


def main():
    os.makedirs("backup", exist_ok=True)
    days, rows, token = [], 0, None
    with gzip.open(OUT + ".part", "wt") as f:
        while True:
            page = get_page(token)
            for doc in page.get("documents", []):
                day = doc["name"].split("/")[-1]
                fields = {k: decode(v) for k, v in doc["fields"].items()}
                f.write(json.dumps({"day": day, **fields}) + "\n")
                days.append(day)
                rows += len(fields.get("items") or [])
            token = page.get("nextPageToken")
            if not token:
                break
    os.replace(OUT + ".part", OUT)

    by_year = Counter(day[:2] for day in days)
    print(f"{len(days)} days, {min(days)} to {max(days)}, {rows} station rows")
    print(dict(by_year))


if __name__ == "__main__":
    main()
