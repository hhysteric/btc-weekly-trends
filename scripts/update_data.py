"""Refresh weekly BTC/USD candles from the Bitstamp minute data mirror."""

import argparse
import csv
import gzip
import json
import math
import os
import shutil
import time
from datetime import UTC, datetime, timedelta
from itertools import groupby
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


SOURCE = "Bitstamp BTC/USD"
SOURCE_URL = "https://github.com/ff137/bitstamp-btcusd-minute-data"
RAW_URL = "https://raw.githubusercontent.com/ff137/bitstamp-btcusd-minute-data/main/data/"
HISTORY_URL = RAW_URL + "historical/btcusd_bitstamp_1min_2012-2025.csv.gz"
UPDATES_URL = RAW_URL + "updates/btcusd_bitstamp_1min_latest.csv"
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/"
FIRST_WEEK = datetime(2012, 1, 2, tzinfo=UTC)
UPDATES_BEGIN = datetime(2025, 1, 7, 0, 1, tzinfo=UTC)
WEEK = timedelta(days=7)
WEEK_SECONDS = int(WEEK.total_seconds())
MONDAY_EPOCH = int(datetime(1970, 1, 5, tzinfo=UTC).timestamp())
MINUTE_HEADERS = ["timestamp", "open", "high", "low", "close", "volume"]
OUTPUT_PATH = Path(__file__).resolve().parents[1] / "data" / "btc-weekly.json"


def download(url, path):
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "btc-weekly-site/1.0"})
            with urlopen(request, timeout=90) as response, path.open("wb") as stream:
                shutil.copyfileobj(response, stream)
            return path
        except (URLError, TimeoutError, ConnectionError) as error:
            if attempt == 2 or isinstance(error, HTTPError) and error.code in (403, 404):
                raise
            time.sleep(2 ** attempt)


def monday_timestamp(timestamp):
    return timestamp - (timestamp - MONDAY_EPOCH) % WEEK_SECONDS


def read_minutes(paths, start, now):
    start_timestamp = int(start.timestamp())
    expected = start_timestamp
    cutoff = int(now.timestamp()) // 60 * 60

    for path in paths:
        open_data = gzip.open if path.suffix == ".gz" else open
        with open_data(path, "rt", encoding="utf-8", newline="") as stream:
            rows = csv.reader(stream)
            if next(rows, None) != MINUTE_HEADERS:
                raise ValueError(f"Unexpected BTC minute data header in {path.name}")
            for row in rows:
                timestamp = int(row[0])
                if timestamp < start_timestamp:
                    continue
                if timestamp != expected:
                    raise ValueError(f"Missing, repeated or unordered BTC minute at {expected} (got {timestamp})")
                if timestamp >= cutoff:
                    raise ValueError(f"BTC minute at {timestamp} is ahead of the refresh time")
                prices = tuple(map(float, row[1:]))
                opened, high, low, closed, volume = prices
                if not all(map(math.isfinite, prices)) or not 0 < low <= min(opened, closed):
                    raise ValueError(f"Invalid BTC prices at {timestamp}")
                if high < max(opened, closed) or volume < 0:
                    raise ValueError(f"Invalid BTC prices or volume at {timestamp}")
                expected += 60
                yield timestamp, prices


def aggregate_weeks(minutes):
    weeks = []
    through = None
    for start, rows in groupby(minutes, lambda row: monday_timestamp(row[0])):
        trades = []
        for timestamp, prices in rows:
            if prices[4] > 0:
                trades.append(prices)
        through = datetime.fromtimestamp(timestamp + 60, UTC)
        complete = timestamp + 60 == start + WEEK_SECONDS
        date = datetime.fromtimestamp(start, UTC).date().isoformat()
        if not trades:
            if complete:
                raise ValueError(f"BTC week {date} has no traded minutes")
            continue
        weeks.append({
            "time": date,
            "open": trades[0][0],
            "high": max(trade[1] for trade in trades),
            "low": min(trade[2] for trade in trades),
            "close": trades[-1][3],
            "volume": round(math.fsum(trade[4] for trade in trades), 8),
            "complete": complete,
        })
    return weeks, through


def read_existing(path):
    if not path.exists():
        return [], None
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload["source"] != SOURCE or payload["sourceUrl"] != SOURCE_URL:
        raise ValueError("This file uses a different BTC/USD data source. Rebuild with --rebuild.")
    return payload["weeks"], datetime.fromisoformat(payload["updatedAt"])


def write_data(path, through, weeks):
    header = {
        "source": SOURCE,
        "sourceUrl": SOURCE_URL,
        "updatedAt": through.isoformat(timespec="seconds").replace("+00:00", "Z"),
        "timezone": "UTC",
        "license": "CC BY-SA 4.0",
        "licenseUrl": LICENSE_URL,
        "attribution": [
            {
                "name": "Zielak (mczielinski), Bitcoin Historical Data, Kaggle",
                "url": "https://www.kaggle.com/datasets/mczielinski/bitcoin-historical-data",
            },
            {"name": "Bitstamp BTC/USD minute data", "url": SOURCE_URL},
        ],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(header, indent=2).removesuffix("\n}")
    week_lines = ",\n".join("    " + json.dumps(week) for week in weeks)
    content += ',\n  "weeks": [\n' + week_lines + "\n  ]\n}\n"
    with NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", newline="\n", delete=False) as stream:
        temp_path = Path(stream.name)
        stream.write(content)
    try:
        os.replace(temp_path, path)
    finally:
        temp_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history-file", type=Path, help="Use a local historical .csv.gz")
    parser.add_argument("--updates-file", type=Path, help="Use a local updates .csv")
    parser.add_argument("--rebuild", action="store_true", help="Rebuild every week from the source files")
    args = parser.parse_args()
    now = datetime.now(UTC)
    prior, prior_through = ([], None) if args.rebuild else read_existing(OUTPUT_PATH)
    start = FIRST_WEEK
    preserved = []
    if prior:
        recent = prior[max(0, len(prior) - 2)]
        recent_start = datetime.fromisoformat(recent["time"]).replace(tzinfo=UTC)
        if recent_start >= UPDATES_BEGIN:
            start = recent_start
            preserved = prior[:-2]

    with TemporaryDirectory(prefix="btc-weekly-") as scratch:
        scratch = Path(scratch)
        paths = []
        if start < UPDATES_BEGIN:
            paths.append(args.history_file or download(HISTORY_URL, scratch / "history.csv.gz"))
        paths.append(args.updates_file or download(UPDATES_URL, scratch / "updates.csv"))
        refreshed, through = aggregate_weeks(read_minutes(paths, start, now))

    current_week = datetime.fromtimestamp(monday_timestamp(int(now.timestamp())), UTC)
    if through is None or through < current_week or prior_through and through < prior_through:
        raise ValueError(f"Upstream data is stale (through {through}). Kept the published data.")
    weeks = preserved + refreshed
    write_data(OUTPUT_PATH, through, weeks)
    print(f"Verified {len(weeks)} weekly candles, from {weeks[0]['time']} through {through.isoformat()}.")


if __name__ == "__main__":
    main()
