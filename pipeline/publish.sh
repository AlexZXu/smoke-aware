#!/bin/bash
# Rebuilds the last few days and pushes them to the data branch.
# Usage: pipeline/publish.sh <git remote url of the data repo>
# The branch is always a single commit, so three-hourly updates don't pile up in history.
set -euo pipefail

remote=$1
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

# Only the folders that can change are downloaded, not the whole history
git clone --quiet --depth 1 --branch data --filter=blob:none --no-checkout "$remote" "$out"
this_year=$(date -u +%Y)
git -C "$out" sparse-checkout set --no-cone /index.json "/days/$this_year/" "/days/$((this_year - 1))/" \
    "/smoke/$this_year/" "/smoke/$((this_year - 1))/" \
    "/conditions/$this_year/" "/conditions/$((this_year - 1))/" /history/ /history-now/ /monitors.json /timeline.json
git -C "$out" checkout --quiet data

python3 -m pipeline.build --out "$out"
# The monitor readings are still published if the smoke files cannot be built
python3 -m pipeline.build_smoke --out "$out" || echo "smoke files were not updated" >&2
# Weather, history, timeline and search, once a day. If this fails the rest is still published, then the job fails.
daily=0
python3 -m pipeline.daily --out "$out" || daily=$?
# The day in progress. The next run tries again if this fails.
python3 -m pipeline.current --out "$out" || echo "today's weather was not updated" >&2

git -C "$out" add -A
git -C "$out" -c user.name="smoke-aware data" -c user.email="actions@users.noreply.github.com" \
    commit --quiet --amend --reset-author -m "Data up to $(date -u +%Y-%m-%dT%H:%MZ)"
git -C "$out" push --quiet --force-with-lease origin data
exit $daily
