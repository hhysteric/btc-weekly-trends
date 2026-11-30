import { findStreaks, getTurningPoint } from './analytics.js';

const byId = id => document.getElementById(id);
const ranges = [...document.querySelectorAll('[data-range]')];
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
const state = { range: 'all', log: true, direction: 'down', length: 3, extrema: false };

let weeks = [];
let candleByDate = new Map();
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

function previousWeeklyClose(candle) {
  const previousDate = new Date(Date.parse(candle.time) - week).toISOString().slice(0, 10);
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
  byId('ohlc-date').textContent = candle.time;
  byId('ohlc-status').textContent = candle.complete ? '' : '未收盘';
  for (const field of ['open', 'high', 'low', 'close']) {
    byId('ohlc-' + field).textContent = money.format(candle[field]);
  }
  const baseline = previousWeeklyClose(candle);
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
  const last = weeks.length - 1;
  const visibleWeeks = Number.parseInt(state.range, 10) * 52;
  scale.setVisibleLogicalRange({ from: Math.max(0, last - visibleWeeks + 1), to: last + 2 });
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
    timeScale: { borderColor: '#283242', minBarSpacing: 0.1, rightOffset: 2, fixLeftEdge: true },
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
  series.setData(weeks.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
  markers = lw.createSeriesMarkers(series, []);
  setScale();
  applyRange();
  chartElement.addEventListener('pointermove', () => { pinnedDate = null; }, { capture: true });
  chart.subscribeCrosshairMove(event => {
    const date = pinnedDate ?? (event.time === undefined ? null : chartTime(event.time));
    const candle = candleByDate.get(date);
    renderOhlc(candle ?? weeks.at(-1));
  });
  chart.subscribeClick(event => {
    if (event.time === undefined) return;
    const candle = candleByDate.get(chartTime(event.time));
    if (!candle) return;
    pinnedDate = candle.time;
    renderOhlc(candle);
  });
}

function renderHeader(snapshot) {
  const latest = weeks.at(-1);
  const latestWeek = byId('latest-week');
  latestWeek.dateTime = latest.time;
  latestWeek.textContent = latest.time + (latest.complete ? ' 周线已收盘' : ' 周线未收盘');
  byId('latest-price').textContent = money.format(latest.close);
  showPriceChange('latest-change', latest.close, previousWeeklyClose(latest));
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

function renderMarkers() {
  const plotted = samples.map(({ streak }) => ({
    time: streak.signal.time,
    position: streak.direction === 'down' ? 'belowBar' : 'aboveBar',
    color: color[streak.direction],
    shape: streak.direction === 'down' ? 'arrowDown' : 'arrowUp',
    size: selected?.streak === streak ? 1.35 : 0.65,
  }));
  if (selected?.extreme?.candle) {
    plotted.push({
      time: selected.extreme.candle.time,
      position: selected.streak.direction === 'down' ? 'belowBar' : 'aboveBar',
      color: color.extreme,
      shape: 'circle',
      size: 1.1,
    });
  }
  plotted.sort((a, b) => a.time.localeCompare(b.time));
  markers?.setMarkers(plotted);
}

function locate(sample, date) {
  if (!chart) return;
  selected = sample;
  pinnedDate = date;
  for (const row of body.rows) row.classList.toggle('is-selected', row.dataset.signal === sample.streak.signal.time);
  for (const button of ranges) updatePressed(button, false);
  const previous = sample.extreme?.candle?.time ?? sample.streak.end.time;
  const first = Math.min(Date.parse(sample.streak.start.time), Date.parse(date));
  const last = Math.max(Date.parse(sample.streak.end.time), Date.parse(previous), Date.parse(date));
  chart.timeScale().setVisibleRange({
    from: new Date(first - 6 * week).toISOString().slice(0, 10),
    to: new Date(last + 6 * week).toISOString().slice(0, 10),
  });
  renderMarkers();
  chartElement.scrollIntoView({ block: 'center', behavior: 'instant' });
  const candle = candleByDate.get(date);
  chart.setCrosshairPosition(candle.close, date, series);
  renderOhlc(candle);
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
  for (const choice of ranges) updatePressed(choice, choice === button);
  if (chart) {
    pinnedDate = null;
    chart.clearCrosshairPosition();
    applyRange();
    renderOhlc(weeks.at(-1));
  }
});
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

async function load() {
  const status = byId('chart-status');
  let snapshot;
  try {
    const response = await fetch('./data/btc-weekly.json');
    if (!response.ok) throw new Error('行情文件请求失败');
    snapshot = await response.json();
    if (!Array.isArray(snapshot.weeks) || snapshot.weeks.length < 2) throw new Error('行情文件缺少周线');
    weeks = snapshot.weeks;
    candleByDate = new Map(weeks.map(candle => [candle.time, candle]));
  } catch (error) {
    status.textContent = '周线行情加载失败，请刷新页面重试。';
    console.error(error);
    return;
  }
  renderHeader(snapshot);
  try {
    buildChart();
    status.hidden = true;
  } catch (error) {
    status.textContent = '图表加载失败，仍可查看下方历史样本。';
    console.error(error);
  }
  refreshResults();
}

load();
