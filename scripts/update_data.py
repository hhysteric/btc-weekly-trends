"""Refresh daily and weekly BTC/USD candles from the Bitstamp minute data mirror."""

import argparse
import csv
import gzip
import json
import math
import os
import shutil
import time
from datetime import UTC, datetime
from itertools import groupby
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


SOURCE = "Bitstamp BTC/USD"
SOURCE_URL = "https://github.com/ff137/bitstamp-btcusd-minute-data"
RAW_URL = "https://raw.githubusercontent.com/ff137/bitstamp-btcusd-minute-data/main/data/"
HISTORY_URL = RAW_URL + "historical/btcusd_bitstamp_1min_2012-2025.csv.gz"
UPDATES_URL = RAW_URL + "updates/btcusd_bitstamp_1min_latest.csv"
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/"
FIRST_MINUTE = datetime(2012, 1, 1, 0, 1, tzinfo=UTC)
FIRST_WEEK = datetime(2012, 1, 2, tzinfo=UTC)
UPDATES_BEGIN = datetime(2025, 1, 7, 0, 1, tzinfo=UTC)
DAY_SECONDS = 24 * 60 * 60
WEEK_SECONDS = 7 * DAY_SECONDS
PRICE_FIELDS = ("open", "high", "low", "close", "volume")
MONDAY_EPOCH = int(datetime(1970, 1, 5, tzinfo=UTC).timestamp())
MINUTE_HEADERS = ["timestamp", "open", "high", "low", "close", "volume"]
DATA_DIR = Path(__file__).resolve().parents[1] / "data"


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


def price_candle(start, trades, complete, previous_close=None):
    if trades:
        opened = trades[0][0]
        high = max(trade[1] for trade in trades)
        low = min(trade[2] for trade in trades)
        closed = trades[-1][3]
    else:
        opened = high = low = closed = previous_close
    return {
        "time": datetime.fromtimestamp(start, UTC).date().isoformat(),
        "open": opened,
        "high": high,
        "low": low,
        "close": closed,
        "volume": math.fsum(trade[4] for trade in trades),
        "complete": complete,
    }


def aggregate_days(minutes, previous_close):
    days = []
    through = None
    for day, rows in groupby(minutes, lambda row: row[0] // DAY_SECONDS):
        trades = []
        for timestamp, prices in rows:
            if prices[4] > 0:
                trades.append(prices)
        through = datetime.fromtimestamp(timestamp + 60, UTC)
        start = day * DAY_SECONDS
        complete = timestamp + 60 == start + DAY_SECONDS
        candle = price_candle(start, trades, complete, previous_close or prices[3])
        days.append(candle)
        previous_close = candle["close"]
    return days, through


def aggregate_weeks(days, through):
    weeks = []
    first_week = FIRST_WEEK.date().isoformat()
    eligible = (day for day in days if day["time"] >= first_week)
    for start, group in groupby(eligible, lambda day: monday_timestamp(date_timestamp(day["time"]))):
        trades = [tuple(day[field] for field in PRICE_FIELDS) for day in group if day["volume"] > 0]
        complete = through.timestamp() >= start + WEEK_SECONDS
        if not trades:
            if complete:
                raise ValueError(f"BTC week {datetime.fromtimestamp(start, UTC).date()} has no traded minutes")
            continue
        weeks.append(price_candle(start, trades, complete))
    return weeks


def date_timestamp(value):
    return int(datetime.fromisoformat(value).replace(tzinfo=UTC).timestamp())


def read_existing(path, bucket, rebuild):
    if not path.exists():
        return [], None
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload["source"] != SOURCE or payload["sourceUrl"] != SOURCE_URL:
        if rebuild:
            return [], None
        raise ValueError("This file uses a different BTC/USD data source. Rebuild with --rebuild.")
    return payload[bucket], datetime.fromisoformat(payload["updatedAt"])


def write_data(path, through, bucket, candles):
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
    content = json.dumps(header, indent=2).removesuffix("\n}")
    candle_lines = ",\n".join(
        "    " + json.dumps({**candle, "volume": round(candle["volume"], 8)})
        for candle in candles
    )
    content += f',\n  "{bucket}": [\n' + candle_lines + "\n  ]\n}\n"
    path.write_text(content, encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history-file", type=Path, help="Use a local historical .csv.gz")
    parser.add_argument("--updates-file", type=Path, help="Use a local updates .csv")
    parser.add_argument("--rebuild", action="store_true", help="Rebuild all candles from the source files")
    args = parser.parse_args()
    now = datetime.now(UTC)
    daily_path = DATA_DIR / "btc-daily.json"
    weekly_path = DATA_DIR / "btc-weekly.json"
    prior_days, daily_through = read_existing(daily_path, "days", args.rebuild)
    prior_weeks, weekly_through = read_existing(weekly_path, "weeks", args.rebuild)
    start = FIRST_MINUTE
    preserved_days = []
    preserved_weeks = []
    if not args.rebuild and prior_days and len(prior_weeks) >= 2 and daily_through == weekly_through:
        resume_week = prior_weeks[-2]["time"]
        resume_at = datetime.fromtimestamp(date_timestamp(resume_week), UTC)
        if resume_at >= UPDATES_BEGIN:
            start = resume_at
            preserved_days = [day for day in prior_days if day["time"] < resume_week]
            preserved_weeks = prior_weeks[:-2]

    with TemporaryDirectory(prefix="btc-market-") as scratch:
        scratch = Path(scratch)
        paths = []
        if start < UPDATES_BEGIN:
            paths.append(args.history_file or download(HISTORY_URL, scratch / "history.csv.gz"))
        paths.append(args.updates_file or download(UPDATES_URL, scratch / "updates.csv"))
        previous_close = preserved_days[-1]["close"] if preserved_days else None
        refreshed_days, through = aggregate_days(read_minutes(paths, start, now), previous_close)

    if through is None:
        raise ValueError("Upstream data contains no minutes in the refresh window.")
    published_through = max(
        (cutoff for cutoff in (daily_through, weekly_through) if cutoff is not None),
        default=None,
    )
    if published_through is not None and through < published_through:
        print(
            f"::notice::Upstream covers through {through.isoformat()}; "
            f"already published through {published_through.isoformat()}."
        )
        return
    days = preserved_days + refreshed_days
    weeks = preserved_weeks + aggregate_weeks(refreshed_days, through)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".btc-market-", dir=DATA_DIR) as scratch:
        staged_daily = Path(scratch) / daily_path.name
        staged_weekly = Path(scratch) / weekly_path.name
        write_data(staged_daily, through, "days", days)
        write_data(staged_weekly, through, "weeks", weeks)
        os.replace(staged_daily, daily_path)
        os.replace(staged_weekly, weekly_path)
    print(f"Verified {len(days)} daily and {len(weeks)} weekly candles through {through.isoformat()}.")


if __name__ == "__main__":
    main()
