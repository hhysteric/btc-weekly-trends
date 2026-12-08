export const eventCategories = {
  halving: { label: '减半', color: '#f8b85d' },
  fork: { label: '分叉', color: '#c2a7f6' },
  etf: { label: '现货 ETF', color: '#7fc9ff' },
};

// Dates use UTC so that the events align with the chart's weekly candles.
export const marketEvents = [
  {
    id: 'halving-2012',
    category: 'halving',
    date: '2012-11-28',
    title: '第一次比特币减半',
    description: '自区块 210,000 起，比特币的每区块补贴由 50 BTC 降至 25 BTC。',
    sourceUrl: 'https://blockstream.info/block/000000000000048b95347e83192f69cf0366076336c639f9b7228e9ba171342e',
  },
  {
    id: 'halving-2016',
    category: 'halving',
    date: '2016-07-09',
    title: '第二次比特币减半',
    description: '自区块 420,000 起，比特币的每区块补贴由 25 BTC 降至 12.5 BTC。',
    sourceUrl: 'https://blockstream.info/block/000000000000000002cce816c0ab2c5c269cb081896b7dcb34b8422d6b74ffa1',
  },
  {
    id: 'bitcoin-cash-fork',
    category: 'fork',
    date: '2017-08-01',
    title: 'Bitcoin Cash 硬分叉',
    description: '比特币主链和 Bitcoin Cash（BCH）在共同区块 478,558 之后开始各自出块。',
    sourceUrl: 'https://bitcoincash.org/',
  },
  {
    id: 'bitcoin-gold-snapshot',
    category: 'fork',
    date: '2017-10-24',
    title: 'Bitcoin Gold 分叉快照',
    description: 'Bitcoin Gold（BTG）以当日的比特币区块 491,407 为余额快照，独立网络于 11 月 12 日开放。',
    sourceUrl: 'https://blockstream.info/block/000000000000000000e5438564434edaf41e63829a637521a96235adf4653e1b',
    additionalSources: [
      { label: 'Bitcoin Gold 源代码', url: 'https://github.com/BTCGPU/BTCGPU/blob/master/src/chainparams.cpp' },
      { label: '主网上线公告', url: 'https://www.bitcoingold.org/bitcoin-gold-blockchain-is-live/' },
    ],
  },
  {
    id: 'halving-2020',
    category: 'halving',
    date: '2020-05-11',
    title: '第三次比特币减半',
    description: '自区块 630,000 起，比特币的每区块补贴由 12.5 BTC 降至 6.25 BTC。',
    sourceUrl: 'https://blockstream.info/block/000000000000000000024bead8df69990852c202db0e0097c1a12ea637d7e96d',
  },
  {
    id: 'us-spot-etf-approval',
    category: 'etf',
    date: '2024-01-10',
    title: '美国 SEC 批准现货比特币 ETF',
    description: '美国证券交易委员会批准 11 份交易所规则变更申请，允许在美国交易所上市和交易一批现货比特币交易所交易产品。',
    sourceUrl: 'https://www.govinfo.gov/content/pkg/FR-2024-01-17/html/2024-00743.htm',
  },
  {
    id: 'halving-2024',
    category: 'halving',
    date: '2024-04-20',
    title: '第四次比特币减半',
    description: 'UTC 00:09，区块 840,000 出块，比特币的每区块补贴由 6.25 BTC 降至 3.125 BTC。',
    sourceUrl: 'https://blockstream.info/block/0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5',
  },
  {
    id: 'hk-spot-etf-listing',
    category: 'etf',
    date: '2024-04-30',
    title: '香港首批现货比特币 ETF 上市',
    description: '香港交易所迎来首批现货虚拟资产 ETF，其中包括跟踪现货比特币价格的产品。',
    sourceUrl: 'https://www.hkex.com.hk/News/News-Release/2024/240430news?sc_lang=zh-HK',
  },
];
