import { findStreaks, getTurningPoint } from './analytics.js';
import { eventCategories, marketEvents } from './events.js';

const byId = id => document.getElementById(id);
const ranges = [...document.querySelectorAll('[data-range]')];
const intervalButtons = [...document.querySelectorAll('[data-interval]')];
const eventButtons = [...document.querySelectorAll('[data-event-category]')];
const directions = [...document.querySelectorAll('[data-direction]')];
const lengths = [...document.querySelectorAll('[data-length]')];
const chartElement = byId('chart');
const customLength = byId('custom-length');
const matchMode = byId('match-mode');
const lookahead = byId('lookahead');
const logButton = byId('log-scale');
const extremaButton = byId('extrema-toggle');
const viewAtLeast = byId('view-at-least');
const head = byId('results-head');
const body = byId('results-body');
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2,
});
const displayDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const color = { up: '#35c69c', down: '#f47578', extreme: '#f8b85d' };
const day = 24 * 60 * 60 * 1000;
const week = 7 * day;
const intervals = {
  weekly: { key: 'weeks', unit: '周', duration: week, note: '每周一 00:00 UTC 换周' },
  daily: { key: 'days', unit: '日', duration: day, note: '每日 00:00 UTC 换日' },
};
const state = { interval: 'weekly', range: 'all', log: true, direction: 'down', length: 3, extrema: false };
const activeCategories = new Set();
const snapshots = new Map();

let weeks = [];
let candles = [];
let candleByDate = new Map();
let selectedEvent;
let chartFocus;
let intervalRequest = 0;
let chart;
let series;
let markers;
let samples = [];
let selected;
let pinnedDate;

function percentage(value) {
  return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

function tone(element, value) {
  if (value === 0) delete element.dataset.tone;
  else element.dataset.tone = value > 0 ? 'up' : 'down';
}

function updatePressed(button, active) {
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-pressed', String(active));
}

function chartTime(time) {
  return typeof time === 'string' ? time : new Date(Date.UTC(time.year, time.month - 1, time.day))
    .toISOString().slice(0, 10);
}

function isoDate(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function previousClose(candle) {
  const previousDate = isoDate(Date.parse(candle.time) - intervals[state.interval].duration);
  const previous = candleByDate.get(previousDate);
  return previous?.complete && previous.close > 0 ? previous.close : null;
}

function showPriceChange(id, price, baseline) {
  const element = byId(id);
  if (baseline === null) {
    element.textContent = '—';
    delete element.dataset.tone;
    return;
  }
  const change = (price / baseline - 1) * 100;
  element.textContent = percentage(change);
  tone(element, change);
}

function renderOhlc(candle) {
  if (!candle) return;
  byId('ohlc-date').textContent = candle.time;
  byId('ohlc-status').textContent = candle.complete ? '' : '未收盘';
  for (const field of ['open', 'high', 'low', 'close']) {
    byId('ohlc-' + field).textContent = money.format(candle[field]);
  }
  const baseline = previousClose(candle);
  showPriceChange('ohlc-change', candle.close, baseline);
  showPriceChange('ohlc-high-change', candle.high, baseline);
  showPriceChange('ohlc-low-change', candle.low, baseline);
}

function applyRange() {
  const scale = chart.timeScale();
  if (state.range === 'all') {
    scale.fitContent();
    return;
  }
  const last = candles.at(-1).time;
  const start = new Date(last);
  start.setUTCFullYear(start.getUTCFullYear() - Number.parseInt(state.range, 10));
  scale.setVisibleRange({ from: isoDate(start), to: last });
}

function setScale() {
  const { PriceScaleMode } = window.LightweightCharts;
  series.priceScale().applyOptions({ mode: state.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal });
}

function buildChart() {
  const lw = window.LightweightCharts;
  if (!lw) throw new Error('图表组件加载失败');

  chart = lw.createChart(chartElement, {
    autoSize: true,
    layout: {
      background: { type: lw.ColorType.Solid, color: '#10151d' },
      textColor: '#a7b2c5',
      fontFamily: 'IBM Plex Mono, Consolas, monospace',
      attributionLogo: false,
    },
    localization: { locale: 'zh-CN' },
    grid: { vertLines: { color: '#20293a' }, horzLines: { color: '#20293a' } },
    crosshair: { mode: lw.CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#283242', scaleMargins: { top: 0.14, bottom: 0.10 } },
    timeScale: { borderColor: '#283242', minBarSpacing: 0.02, rightOffset: 2, fixLeftEdge: true },
  });
  series = chart.addSeries(lw.CandlestickSeries, {
    upColor: color.up,
    downColor: color.down,
    borderVisible: false,
    wickUpColor: color.up,
    wickDownColor: color.down,
    priceLineStyle: lw.LineStyle.Dotted,
    priceLineColor: '#718099',
  });
  markers = lw.createSeriesMarkers(series, []);
  setScale();
  chartElement.addEventListener('pointermove', () => { pinnedDate = null; }, { capture: true });
  chart.subscribeCrosshairMove(event => {
    const date = pinnedDate ?? (event.time === undefined ? null : chartTime(event.time));
    const candle = candleByDate.get(date);
    renderOhlc(candle ?? candles.at(-1));
  });
  chart.subscribeClick(event => {
    if (event.time === undefined) return;
    const candle = candleByDate.get(chartTime(event.time));
    if (!candle) return;
    pinnedDate = candle.time;
    renderOhlc(candle);
    const events = activeEvents().filter(item => item.time === candle.time);
    const eventAtTime = events.find(item => item.event === selectedEvent) ?? events[0];
    if (eventAtTime) selectEvent(eventAtTime.event);
  });
}

function renderHeader(snapshot) {
  const latest = candles.at(-1);
  const { unit, note } = intervals[state.interval];
  const latestWeek = byId('latest-week');
  byId('instrument-title').textContent = '比特币' + unit + '线';
  byId('instrument-note').textContent = candles[0].time + ' 至今 · ' + note;
  byId('chart-panel').setAttribute('aria-label', 'BTC/USD ' + unit + ' K 线图');
  chartElement.setAttribute('aria-label', 'BTC/USD ' + unit + '线交互式蜡烛图。可通过历史事件和样本日期定位。');
  byId('ohlc-change-label').textContent = unit + '涨跌幅';
  byId('ohlc-high-change-label').textContent = unit + '内最高';
  byId('ohlc-low-change-label').textContent = unit + '内最低';
  byId('ohlc-change-basis').textContent = state.interval === 'weekly' ? '较上周收盘' : '较前一日收盘';
  latestWeek.dateTime = latest.time;
  latestWeek.textContent = latest.time + ' ' + unit + '线' + (latest.complete ? '已收盘' : '未收盘');
  byId('latest-price').textContent = money.format(latest.close);
  showPriceChange('latest-change', latest.close, previousClose(latest));
  renderOhlc(latest);

  const update = new Date(snapshot.updatedAt);
  if (Number.isFinite(update.getTime())) {
    const label = byId('last-update');
    label.dateTime = update.toISOString();
    label.textContent = displayDate.format(update) + ' UTC+8';
  }
  const source = typeof snapshot.source === 'string' ? { name: snapshot.source, url: snapshot.sourceUrl } : snapshot.source;
  const sourceLink = byId('data-source');
  sourceLink.textContent = source?.name ?? 'BTC/USD';
  if (typeof source?.url === 'string' && (source.url.startsWith('https://') || source.url === './data/')) {
    sourceLink.href = source.url;
    sourceLink.target = '_blank';
    sourceLink.rel = 'noopener noreferrer';
  }
}

function median(values) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const index = Math.floor(values.length / 2);
  return values.length % 2 ? values[index] : (values[index - 1] + values[index]) / 2;
}

function showSummary(id, value, format = percentage) {
  const element = byId(id);
  delete element.dataset.tone;
  element.textContent = value === null ? '—' : format(value);
  if (value !== null && format === percentage) tone(element, value);
}

function renderSummary(outcomeLabel, horizon) {
  const exact = matchMode.value === 'exact';
  byId('results-title').textContent = (exact ? '恰好 ' : '至少 ') + state.length
    + (state.direction === 'down' ? ' 周连跌' : ' 周连涨');
  byId('results-meta').textContent = state.extrema
    ? '信号后 ' + horizon + ' 周 · ' + outcomeLabel + '统计'
    : '点击日期，在图表中定位';
  byId('summary-count').textContent = String(samples.length);
  showSummary('summary-change', median(samples.map(({ streak }) => streak.changePct)));

  byId('extrema-summary').hidden = !state.extrema;
  const note = byId('formula-note');
  note.hidden = !state.extrema;
  if (state.extrema) {
    const observed = samples.map(({ extreme }) => extreme).filter(extreme => extreme.complete);
    showSummary('summary-weeks', median(observed.map(extreme => extreme.weeksAfter)), count => count + ' 周');
    showSummary('summary-move', median(observed.map(extreme => extreme.changePct)));
    note.textContent = '极值幅度以信号周收盘价为基准。极值中位数使用观察期已满的 '
      + observed.length + ' 个样本。';
  }
}

function tableHeader(outcomeLabel) {
  const columnLabels = ['连续走势', '周数', '累计涨跌', '信号周'];
  if (state.extrema) columnLabels.push(outcomeLabel + '周', '间隔', outcomeLabel + '价', '信号后幅度', '观察状态');
  const row = document.createElement('tr');
  for (const [index, label] of columnLabels.entries()) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    if ([1, 2, 5, 6, 7].includes(index)) cell.className = 'numeric';
    cell.textContent = label;
    row.append(cell);
  }
  head.replaceChildren(row);
}

function appendCell(row, value, { numeric = false, change } = {}) {
  const cell = document.createElement('td');
  if (numeric) cell.className = 'numeric';
  cell.append(value);
  if (change !== undefined) tone(cell, change);
  row.append(cell);
}

function activeEvents() {
  return marketEvents.filter(event => activeCategories.has(event.category)).map(event => {
    const date = new Date(event.date);
    const monday = isoDate(date.getTime() - ((date.getUTCDay() + 6) % 7) * day);
    return { event, time: state.interval === 'weekly' ? monday : event.date };
  }).filter(({ time }) => candleByDate.has(time));
}

function renderEventList(events) {
  byId('events-panel').hidden = activeCategories.size === 0;
  byId('events-empty').hidden = events.length > 0;
  const fragment = document.createDocumentFragment();
  for (const { event } of [...events].reverse()) {
    const item = document.createElement('li');
    item.dataset.category = event.category;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.eventId = event.id;
    updatePressed(button, event === selectedEvent);
    const date = document.createElement('time');
    date.dateTime = event.date;
    date.textContent = event.date;
    const title = document.createElement('span');
    title.textContent = event.title;
    button.append(date, title);
    button.addEventListener('click', () => selectEvent(event, true, true));
    item.append(button);
    fragment.append(item);
  }
  byId('events-list').replaceChildren(fragment);
}

function selectEvent(event, recenter = false, scroll = false) {
  if (chartFocus?.event && chartFocus.event !== event) chartFocus = null;
  selectedEvent = event;
  for (const button of byId('events-list').querySelectorAll('button')) {
    updatePressed(button, button.dataset.eventId === event?.id);
  }
  const detail = byId('event-detail');
  detail.hidden = !event;
  detail.replaceChildren();
  if (event) {
    const title = document.createElement('strong');
    title.textContent = event.date + ' UTC · ' + event.title;
    detail.append(title, document.createTextNode(' ' + event.description));
    const sources = [{ label: '事件来源', url: event.sourceUrl }, ...(event.additionalSources ?? [])];
    for (const { label, url } of sources) {
      const source = document.createElement('a');
      source.href = url;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      source.textContent = label;
      detail.append(' ', source);
    }
    if (recenter) {
      chartFocus = { event };
      focusEvent(event, scroll);
    }
  }
  renderMarkers();
}

function focusEvent(event, scroll = false) {
  const entry = activeEvents().find(item => item.event === event);
  if (!chart || !entry) return;
  const time = Date.parse(entry.time);
  const padding = state.interval === 'daily' ? 30 * day : 12 * week;
  focusCandle(entry.time, time - padding, time + padding, scroll);
}

function toggleEvents(button) {
  const category = button.dataset.eventCategory;
  const enabled = !activeCategories.has(category);
  if (enabled) activeCategories.add(category);
  else activeCategories.delete(category);
  updatePressed(button, enabled);
  const events = activeEvents();
  renderEventList(events);
  if (!enabled) {
    if (chartFocus?.event?.category === category) chartFocus = null;
    selectEvent(selectedEvent?.category === category ? events.at(-1)?.event : selectedEvent);
    return;
  }
  const matching = events.filter(item => item.event.category === category);
  const range = chart?.timeScale().getVisibleRange();
  const visible = range && matching.findLast(item =>
    item.time >= chartTime(range.from) && item.time <= chartTime(range.to));
  const event = visible?.event ?? matching.at(-1)?.event;
  if (event) selectEvent(event, Boolean(chart && !visible));
  else renderMarkers();
}

function signalCandleDate(weekDate) {
  if (state.interval === 'weekly') return weekDate;
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = isoDate(Date.parse(weekDate) + offset * day);
    if (candleByDate.has(date)) return date;
  }
}

function extremeCandleDate(sample) {
  const { extreme, streak } = sample;
  const weekDate = extreme.candle.time;
  if (state.interval === 'weekly') return weekDate;
  const field = streak.direction === 'down' ? 'low' : 'high';
  for (let offset = 0; offset < 7; offset += 1) {
    const date = isoDate(Date.parse(weekDate) + offset * day);
    if (candleByDate.get(date)?.[field] === extreme.price) return date;
  }
  return signalCandleDate(weekDate);
}

function renderMarkers() {
  if (!markers) return;
  const plotted = samples.map(({ streak }) => ({
    time: signalCandleDate(streak.signal.time),
    position: streak.direction === 'down' ? 'belowBar' : 'aboveBar',
    color: color[streak.direction],
    shape: streak.direction === 'down' ? 'arrowDown' : 'arrowUp',
    size: selected?.streak === streak ? 1.35 : 0.65,
  }));
  if (selected?.extreme?.candle) {
    plotted.push({
      time: extremeCandleDate(selected),
      position: selected.streak.direction === 'down' ? 'belowBar' : 'aboveBar',
      color: color.extreme,
      shape: 'circle',
      size: 1.1,
    });
  }
  for (const { event, time } of activeEvents()) {
    const highlighted = event === selectedEvent;
    plotted.push({
      time,
      position: 'aboveBar',
      color: eventCategories[event.category].color,
      shape: 'circle',
      size: highlighted ? 1.1 : 0.75,
      text: highlighted ? event.date : undefined,
    });
  }
  const available = plotted.filter(marker => candleByDate.has(marker.time));
  available.sort((a, b) => a.time.localeCompare(b.time));
  markers.setMarkers(available);
}

function focusCandle(date, from, to, scroll = false) {
  const candle = candleByDate.get(date);
  if (!chart || !candle) return;
  pinnedDate = date;
  for (const button of ranges) updatePressed(button, false);
  chart.timeScale().setVisibleRange({ from: isoDate(from), to: isoDate(to) });
  if (scroll) chartElement.scrollIntoView({ block: 'center', behavior: 'instant' });
  chart.setCrosshairPosition(candle.close, date, series);
  renderOhlc(candle);
}

function focusSample(sample, date, scroll = false) {
  const target = date === sample.streak.signal.time ? signalCandleDate(date) : extremeCandleDate(sample);
  const previous = sample.extreme?.candle?.time ?? sample.streak.end.time;
  const first = Math.min(Date.parse(sample.streak.start.time), Date.parse(date));
  const last = Math.max(Date.parse(sample.streak.end.time), Date.parse(previous), Date.parse(date));
  focusCandle(target, first - 6 * week, last + 6 * week, scroll);
}

function locate(sample, date) {
  if (!chart) return;
  selected = sample;
  chartFocus = { sampleDate: date };
  for (const row of body.rows) row.classList.toggle('is-selected', row.dataset.signal === sample.streak.signal.time);
  renderMarkers();
  focusSample(sample, date, true);
}

function dateButton(sample, date, label, description) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'table-link';
  button.textContent = label;
  button.setAttribute('aria-label', '在图表定位' + description + ' ' + date);
  button.addEventListener('click', () => locate(sample, date));
  return button;
}

function outcomeStatus(extreme) {
  if (!extreme.complete) return '已观察 ' + extreme.observedWeeks + '/' + extreme.horizon + ' 周';
  if (extreme.boundary === 'both') return '期首与期末并列';
  if (extreme.boundary === 'start') return '观察期首';
  if (extreme.boundary === 'end') return '观察期末';
  return '观察期满';
}

function renderTable(outcomeLabel) {
  tableHeader(outcomeLabel);
  const fragment = document.createDocumentFragment();
  for (const sample of samples) {
    const { streak, extreme } = sample;
    const row = document.createElement('tr');
    row.dataset.signal = streak.signal.time;
    row.classList.toggle('is-selected', selected === sample);
    const dateRange = streak.start.time + ' 至 ' + streak.end.time;
    appendCell(row, dateButton(sample, streak.signal.time, dateRange, '连续走势'));
    appendCell(row, String(streak.length) + (streak.confirmed ? '' : '+'), { numeric: true });
    appendCell(row, percentage(streak.changePct), { numeric: true, change: streak.changePct });
    appendCell(row, streak.signal.time);
    if (extreme) {
      appendCell(row, extreme.candle
        ? dateButton(sample, extreme.candle.time, extreme.candle.time, outcomeLabel + '周')
        : '—');
      appendCell(row, extreme.candle ? extreme.weeksAfter + ' 周' : '—', { numeric: true });
      appendCell(row, extreme.candle ? money.format(extreme.price) : '—', { numeric: true });
      appendCell(row, extreme.candle ? percentage(extreme.changePct) : '—', {
        numeric: true, change: extreme.candle ? extreme.changePct : undefined,
      });
      appendCell(row, outcomeStatus(extreme));
    }
    fragment.append(row);
  }
  body.replaceChildren(fragment);
}

function refreshResults() {
  if (!weeks.length) return;
  const horizon = Number(lookahead.value);
  const filter = {
    direction: state.direction,
    count: state.length,
    mode: matchMode.value === 'exact' ? 'exact' : 'atLeast',
  };
  const streaks = findStreaks(weeks, filter);
  const oldSignal = selected?.streak.signal.time;
  samples = streaks.map(streak => ({ streak, extreme: state.extrema ? getTurningPoint(weeks, streak, horizon) : null }));
  selected = samples.find(({ streak }) => streak.signal.time === oldSignal) ?? null;
  const outcomeLabel = state.direction === 'down' ? '低点' : '高点';
  renderSummary(outcomeLabel, horizon);
  renderTable(outcomeLabel);
  renderMarkers();

  byId('results-empty').hidden = streaks.length > 0;
  if (!streaks.length) {
    const alternatives = filter.mode === 'exact'
      ? findStreaks(weeks, { ...filter, mode: 'atLeast' }).length
      : 0;
    const alternateMode = '至少 ' + filter.count + ' 周';
    byId('results-empty-message').textContent = alternatives
      ? '当前筛选没有匹配的历史样本。按「' + alternateMode + '」筛选有 ' + alternatives + ' 个样本。'
      : '当前筛选没有匹配的历史样本。';
    viewAtLeast.hidden = alternatives === 0;
    viewAtLeast.textContent = '查看' + alternateMode;
  }
}

function setLength(count, isCustom) {
  state.length = count;
  customLength.setCustomValidity('');
  if (!isCustom) customLength.value = '';
  for (const button of lengths) updatePressed(button, !isCustom && Number(button.dataset.length) === count);
  refreshResults();
}

for (const button of lengths) button.addEventListener('click', () => setLength(Number(button.dataset.length), false));
customLength.addEventListener('input', () => {
  customLength.setCustomValidity('');
  const value = customLength.valueAsNumber;
  if (customLength.validity.badInput) return;
  if (!customLength.value && lengths.every(button => button.getAttribute('aria-pressed') === 'false')) {
    setLength(3, false);
  } else if (customLength.validity.valid && Number.isSafeInteger(value) && value >= 3) {
    setLength(value, true);
  }
});
customLength.addEventListener('change', () => {
  if (customLength.value && !Number.isSafeInteger(customLength.valueAsNumber)) {
    customLength.setCustomValidity('请输入 3 或以上的整数');
  }
  customLength.reportValidity();
});

for (const button of directions) button.addEventListener('click', () => {
  state.direction = button.dataset.direction;
  for (const choice of directions) updatePressed(choice, choice === button);
  refreshResults();
});
for (const button of ranges) button.addEventListener('click', () => {
  state.range = button.dataset.range;
  chartFocus = null;
  for (const choice of ranges) updatePressed(choice, choice === button);
  if (chart) {
    pinnedDate = null;
    chart.clearCrosshairPosition();
    applyRange();
    renderOhlc(candles.at(-1));
  }
});
for (const button of intervalButtons) {
  button.addEventListener('click', () => switchInterval(button.dataset.interval));
}
for (const button of eventButtons) {
  button.addEventListener('click', () => toggleEvents(button));
}
logButton.addEventListener('click', () => {
  state.log = !state.log;
  updatePressed(logButton, state.log);
  if (series) setScale();
});
extremaButton.addEventListener('click', () => {
  state.extrema = !state.extrema;
  updatePressed(extremaButton, state.extrema);
  byId('extrema-options').hidden = !state.extrema;
  refreshResults();
});
matchMode.addEventListener('change', refreshResults);
viewAtLeast.addEventListener('click', () => {
  matchMode.value = 'atleast';
  refreshResults();
  byId('results-title').focus({ preventScroll: true });
});
lookahead.addEventListener('change', refreshResults);

function loadSnapshot(interval) {
  if (!snapshots.has(interval)) {
    const request = fetch('./data/btc-' + interval + '.json').then(async response => {
      if (!response.ok) throw new Error('行情文件请求失败');
      const snapshot = await response.json();
      const candles = snapshot[intervals[interval].key];
      if (!Array.isArray(candles) || candles.length < 2) throw new Error('行情文件缺少 K 线');
      return snapshot;
    }).catch(error => {
      snapshots.delete(interval);
      throw error;
    });
    snapshots.set(interval, request);
  }
  return snapshots.get(interval);
}

async function switchInterval(interval) {
  const request = ++intervalRequest;
  const status = byId('chart-status');
  if (chart && state.interval === interval) {
    status.hidden = true;
    return;
  }
  const { key, unit } = intervals[interval];
  status.textContent = '正在加载' + unit + '线行情…';
  status.hidden = false;
  let snapshot;
  try {
    snapshot = await loadSnapshot(interval);
  } catch (error) {
    if (request === intervalRequest) status.textContent = unit + '线行情加载失败，请重新选择周期。';
    console.error(error);
    return;
  }
  if (interval === 'weekly' && weeks !== snapshot.weeks) {
    weeks = snapshot.weeks;
    refreshResults();
  }
  if (request !== intervalRequest) return;
  state.interval = interval;
  candles = snapshot[key];
  candleByDate = new Map(candles.map(candle => [candle.time, candle]));
  pinnedDate = null;
  for (const button of intervalButtons) updatePressed(button, button.dataset.interval === interval);
  renderHeader(snapshot);
  try {
    if (!chart) buildChart();
    chart.clearCrosshairPosition();
    markers.setMarkers([]);
    series.setData(candles.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    for (const button of ranges) updatePressed(button, button.dataset.range === state.range);
    applyRange();
    const events = activeEvents();
    if (!events.some(({ event }) => event === selectedEvent)) selectedEvent = events.at(-1)?.event;
    renderEventList(events);
    selectEvent(selectedEvent);
    if (chartFocus?.event) {
      focusEvent(chartFocus.event);
    } else if (chartFocus?.sampleDate && selected
      && [selected.streak.signal.time, selected.extreme?.candle?.time].includes(chartFocus.sampleDate)) {
      focusSample(selected, chartFocus.sampleDate);
    }
    status.hidden = true;
  } catch (error) {
    status.textContent = '图表加载失败，仍可查看下方历史样本。';
    console.error(error);
  }
}

switchInterval('weekly');
