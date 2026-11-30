const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function isNextWeek(previous, next) {
  return Date.parse(next.time) - Date.parse(previous.time) === WEEK_MS;
}

function percentChange(price, baseline) {
  return ((price - baseline) / baseline) * 100;
}

// Both functions expect candles in ascending chronological order.
export function findStreaks(weeks, { direction, count, mode }) {
  if (!['up', 'down'].includes(direction) ||
      !['exact', 'atLeast'].includes(mode) ||
      !Number.isInteger(count) || count < 1) {
    throw new RangeError('Invalid streak filter.');
  }

  const completed = weeks.filter(week => week.complete === true);
  const results = [];
  let run = null;

  function record(confirmation = null) {
    if (!run || run.weeks.length < count) return;
    if (mode === 'exact' && (!confirmation || run.weeks.length !== count)) return;

    const end = run.weeks.at(-1);
    const signal = mode === 'exact' ? end : run.weeks[count - 1];
    results.push({
      direction,
      length: run.weeks.length,
      start: run.weeks[0],
      end,
      signal,
      baseline: run.baseline,
      confirmation,
      confirmed: confirmation !== null,
      changePct: percentChange(end.close, run.baseline.close),
      signalChangePct: percentChange(signal.close, run.baseline.close),
    });
  }

  for (let index = 1; index < completed.length; index += 1) {
    const previous = completed[index - 1];
    const current = completed[index];

    if (!isNextWeek(previous, current)) {
      record();
      run = null;
      continue;
    }

    const change = current.close - previous.close;
    const matches = direction === 'up' ? change > 0 : change < 0;
    if (!matches) {
      record(current);
      run = null;
      continue;
    }

    run ??= { baseline: previous, weeks: [] };
    run.weeks.push(current);
  }

  record();
  return results.reverse();
}

export function getTurningPoint(weeks, streak, horizon = 12) {
  if (!Number.isInteger(horizon) || horizon < 1) {
    throw new RangeError('The lookahead must be a positive integer.');
  }

  const signalIndex = weeks.findIndex(week => week.time === streak.signal.time && week.complete === true);
  const field = streak.direction === 'down' ? 'low' : 'high';
  const observed = [];
  let candle = null;
  let weeksAfter = null;
  let previous = streak.signal;

  if (signalIndex !== -1) {
    for (const week of weeks.slice(signalIndex + 1, signalIndex + 1 + horizon)) {
      if (week.complete !== true || !isNextWeek(previous, week)) break;
      observed.push(week);
      previous = week;
      const isMoreExtreme = candle === null || (
        field === 'low' ? week.low < candle.low : week.high > candle.high
      );
      if (isMoreExtreme) {
        candle = week;
        weeksAfter = observed.length;
      }
    }
  }

  const complete = observed.length === horizon;
  const price = candle ? candle[field] : null;
  let boundary = null;
  let status = 'pending';

  if (candle) {
    const atStart = observed[0][field] === price;
    const atEnd = observed.at(-1)[field] === price;
    if (atStart && atEnd) boundary = 'both';
    else if (atStart) boundary = 'start';
    else if (atEnd) boundary = 'end';

    status = 'tracking';
    if (complete) status = boundary ? 'boundary' : 'complete';
  }

  return {
    candle,
    price,
    weeksAfter,
    changePct: candle ? percentChange(price, streak.signal.close) : null,
    observedWeeks: observed.length,
    horizon,
    complete,
    boundary,
    onBoundary: boundary !== null,
    status,
  };
}
