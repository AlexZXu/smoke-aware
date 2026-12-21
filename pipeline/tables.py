"""Shared conventions for the annual training tables."""

import argparse
from datetime import date
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc

EPOCH = date(1970, 1, 1).toordinal()


def parse_years(description, through_help, **paths):
    parser = argparse.ArgumentParser(description=description)
    for name, default in paths.items():
        parser.add_argument(f"--{name}", type=Path, default=Path(default))
    parser.add_argument("--from-year", type=int, default=2018)
    parser.add_argument("--through", type=date.fromisoformat, required=True, help=through_help)
    args = parser.parse_args()
    if not 1 <= args.from_year <= args.through.year:
        parser.error("--from-year must be a valid year no later than --through")
    args.years = range(args.from_year, args.through.year + 1)
    return args


def ordinals(dates):
    return dates.cast(pa.int32()).to_numpy() + EPOCH


def codes(strings):
    return pc.dictionary_encode(strings).combine_chunks().indices.to_numpy()
