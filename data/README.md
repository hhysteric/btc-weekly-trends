# BTC/USD 日线和周线数据

`btc-daily.json` 和 `btc-weekly.json` 由 Bitstamp BTC/USD 分钟行情聚合，成交量单位为 BTC。日线按 UTC 午夜分界，周线于每周一 00:00 UTC 开始。日线从 2012-01-01 开始，上游当天从 00:01 UTC 开始记录，首根有成交量的分钟线为 04:16 UTC。周线从 2012-01-02 开始。

开盘和收盘采用周期内第一根和最后一根有成交量的分钟线的开盘价和收盘价，最高和最低取有成交量的分钟线的高低点。零成交量分钟用于检查时间覆盖。整日都只有零成交量记录时，日线沿用最近收盘价并将成交量记为零。

`updatedAt` 是两份数据共同覆盖的 UTC 截止时刻。当前日或当前周已有数据但尚未收盘时，标记为 `complete: false`。上游缺少最近已结束的 UTC 日、数据截止时间倒退、时间戳断档或行情校验失败时，更新流程保留已发布的数据。

## 来源和许可

- 早期历史源于 Zielak (mczielinski), Bitcoin Historical Data, Kaggle，许可为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。[原始数据集](https://www.kaggle.com/datasets/mczielinski/bitcoin-historical-data)
- 自 2025-01-07 00:01 UTC 起采用由 ff137 项目从 Bitstamp 公开接口收集的 Bitstamp BTC/USD minute data，许可为 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。[分钟数据](https://github.com/ff137/bitstamp-btcusd-minute-data) · [数据许可和转换记录](https://github.com/ff137/bitstamp-btcusd-minute-data/blob/main/DATA_LICENSE)
- 本项目将两个来源的分钟行情转换为 UTC 日线和周线，并以 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 发布生成的数据。
