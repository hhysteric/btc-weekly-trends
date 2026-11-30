# BTC/USD 周线数据

`btc-weekly.json` 由 Bitstamp BTC/USD 分钟行情聚合，成交量单位为 BTC。每根周线从周一 00:00 UTC 开始，直到下周一 00:00 UTC。上游首笔有成交量的分钟行情出现在 2012-01-01 04:16 UTC，序列从首个完整 UTC 周的 2012-01-02 开始。开盘和收盘取该周第一根和最后一根有成交量的分钟 K 线的开盘价和收盘价，最高和最低取有成交量的分钟 K 线高低点。零成交量分钟用于检查时间覆盖，其中包括上游补齐的记录。

`updatedAt` 是已覆盖数据的 UTC 截止时刻。上游按日提供已结束的分钟 K 线。有当周数据时，尚未收盘的周线标记为 `complete: false`。上游数据缺少最新已结束的一周、时间戳断档或行情校验失败时，更新流程保留已发布数据。

## 来源和许可

- 早期历史源于 Zielak (mczielinski), Bitcoin Historical Data, Kaggle，许可为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。[原始数据集](https://www.kaggle.com/datasets/mczielinski/bitcoin-historical-data)
- 自 2025-01-07 00:01 UTC 起采用由 ff137 项目从 Bitstamp 公开接口收集的 Bitstamp BTC/USD minute data，许可为 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。[分钟数据](https://github.com/ff137/bitstamp-btcusd-minute-data) · [数据许可和转换记录](https://github.com/ff137/bitstamp-btcusd-minute-data/blob/main/DATA_LICENSE)
- 本项目将两个来源的分钟行情转换为 UTC 周线，并以 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 发布生成的数据。
