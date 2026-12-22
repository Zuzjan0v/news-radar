// Catalog of assets the user can follow, and the aspects of news to follow for each.
// Names are how news refers to the asset (English and Russian). People (CEOs) are deliberately not
// built in: they change — the user adds them as «свои слова» per asset.
// Shared by the browser (settings list) and the collector (matching).

const s = (symbol, name, names = [], ru = []) => ({symbol, type: 'stock', name, names: [name, ...names], ru});
const c = (symbol, name, names = [], ru = []) => ({symbol, type: 'crypto', name, names: [name, ...names], ru});

export const CATALOG = [
  // Chips, AI and big tech
  s('NVDA', 'NVIDIA', ['Nvidia'], ['Нвидиа', 'Нвидия']),
  s('AMD', 'AMD', ['Advanced Micro Devices'], []),
  s('AVGO', 'Broadcom', [], ['Бродком']),
  s('TSM', 'TSMC', ['Taiwan Semiconductor'], []),
  s('ASML', 'ASML', [], []),
  s('ARM', 'Arm Holdings', ['Arm'], []),
  s('INTC', 'Intel', [], ['Интел']),
  s('QCOM', 'Qualcomm', [], []),
  s('MU', 'Micron', [], []),
  s('MRVL', 'Marvell', [], []),
  s('SMCI', 'Super Micro', ['Supermicro', 'Super Micro Computer'], []),
  s('AAPL', 'Apple', [], ['Эппл']),
  s('MSFT', 'Microsoft', [], ['Майкрософт']),
  s('GOOGL', 'Alphabet', ['Google'], ['Гугл']),
  s('AMZN', 'Amazon', [], ['Амазон']),
  s('META', 'Meta Platforms', ['Meta'], []),
  s('TSLA', 'Tesla', [], ['Тесла']),
  s('NFLX', 'Netflix', [], []),
  s('ORCL', 'Oracle', [], []),
  s('PLTR', 'Palantir', [], []),
  s('CRM', 'Salesforce', [], []),
  s('ADBE', 'Adobe', [], []),
  s('NOW', 'ServiceNow', [], []),
  s('SNOW', 'Snowflake', [], []),
  s('CRWD', 'CrowdStrike', [], []),
  s('PANW', 'Palo Alto Networks', [], []),
  s('IBM', 'IBM', [], []),
  s('CSCO', 'Cisco', [], []),
  s('DELL', 'Dell', [], []),
  s('CRWV', 'CoreWeave', [], []),
  s('NBIS', 'Nebius', [], []),
  s('IREN', 'IREN', ['Iris Energy'], []),
  s('SHOP', 'Shopify', [], []),
  s('UBER', 'Uber', [], []),
  s('ABNB', 'Airbnb', [], []),
  // Crypto-related stocks
  s('COIN', 'Coinbase', [], []),
  s('MSTR', 'Strategy', ['MicroStrategy'], []),
  s('HOOD', 'Robinhood', [], []),
  s('MARA', 'MARA Holdings', ['Marathon Digital'], []),
  s('RIOT', 'Riot Platforms', [], []),
  // Finance
  s('JPM', 'JPMorgan', ['JPMorgan Chase', 'J.P. Morgan'], []),
  s('GS', 'Goldman Sachs', [], []),
  s('MS', 'Morgan Stanley', [], []),
  s('BAC', 'Bank of America', [], []),
  s('WFC', 'Wells Fargo', [], []),
  s('BRK.B', 'Berkshire Hathaway', ['Berkshire'], []),
  s('V', 'Visa', [], []),
  s('MA', 'Mastercard', [], []),
  s('PYPL', 'PayPal', [], []),
  // Consumer, industry, energy, health
  s('WMT', 'Walmart', [], []),
  s('COST', 'Costco', [], []),
  s('KO', 'Coca-Cola', [], []),
  s('MCD', "McDonald's", [], []),
  s('NKE', 'Nike', [], []),
  s('DIS', 'Disney', [], []),
  s('BA', 'Boeing', [], ['Боинг']),
  s('LMT', 'Lockheed Martin', [], []),
  s('XOM', 'Exxon Mobil', ['Exxon', 'ExxonMobil'], []),
  s('CVX', 'Chevron', [], []),
  s('F', 'Ford', [], []),
  s('GM', 'General Motors', [], []),
  s('RIVN', 'Rivian', [], []),
  s('LLY', 'Eli Lilly', ['Lilly'], []),
  s('NVO', 'Novo Nordisk', [], []),
  s('PFE', 'Pfizer', [], []),
  s('UNH', 'UnitedHealth', [], []),
  // China
  s('BABA', 'Alibaba', [], []),
  s('PDD', 'PDD Holdings', ['Temu'], []),
  s('BIDU', 'Baidu', [], []),
  s('NIO', 'NIO', [], []),
  // Index funds
  s('SPY', 'S&P 500', ['SPDR S&P 500', 'S&P500'], []),
  s('QQQ', 'Nasdaq 100', ['Nasdaq-100', 'Invesco QQQ'], []),
  // Crypto
  c('BTC', 'Bitcoin', ['bitcoin'], ['Биткоин', 'биткоин', 'Биткойн', 'биткойн']),
  c('ETH', 'Ethereum', ['Ether'], ['Эфириум', 'эфириум']),
  c('SOL', 'Solana', [], ['Солана', 'солана']),
  c('XRP', 'XRP', ['Ripple'], []),
  c('BNB', 'BNB', ['Binance Coin'], []),
  c('DOGE', 'Dogecoin', [], []),
  c('ADA', 'Cardano', [], []),
  c('TRX', 'Tron', ['TRON'], []),
  c('AVAX', 'Avalanche', [], []),
  c('LINK', 'Chainlink', [], []),
  c('DOT', 'Polkadot', [], []),
  c('TON', 'Toncoin', ['TON'], []),
  c('SUI', 'Sui', [], []),
  c('APT', 'Aptos', [], []),
  c('NEAR', 'NEAR Protocol', [], []),
  c('LTC', 'Litecoin', [], []),
  c('BCH', 'Bitcoin Cash', [], []),
  c('XLM', 'Stellar', [], []),
  c('HBAR', 'Hedera', [], []),
  c('ATOM', 'Cosmos', [], []),
  c('UNI', 'Uniswap', [], []),
  c('AAVE', 'Aave', [], []),
  c('ARB', 'Arbitrum', [], []),
  c('OP', 'Optimism', [], []),
  c('SHIB', 'Shiba Inu', [], []),
  c('PEPE', 'Pepe', [], []),
  c('TAO', 'Bittensor', [], []),
  c('FIL', 'Filecoin', [], []),
  c('ETC', 'Ethereum Classic', [], [])
];

export const ASPECTS = {
  stock: [
    {id: 'all', label: 'Все новости о компании', words: []},
    {id: 'price', label: 'Акции и цена', words: ['shares', 'stock', 'rally', 'surge', 'plunge', 'tumble', 'soar', 'market cap', 'premarket', 'акции', 'котировк', 'капитализац']},
    {id: 'leaders', label: 'Руководство (CEO, глава)', words: ['CEO', 'chief executive', 'founder', 'chairman', 'CFO', 'president', 'глава', 'гендиректор', 'генеральный директор', 'основател']},
    {id: 'earnings', label: 'Отчёты и прогнозы', words: ['earnings', 'revenue', 'guidance', 'quarter', 'quarterly', 'results', 'EPS', 'outlook', 'forecast', 'отчёт', 'отчет', 'выручк', 'прибыл', 'прогноз']},
    {id: 'analysts', label: 'Рейтинги аналитиков', words: ['upgrade', 'downgrade', 'price target', 'rating', 'overweight', 'underweight', 'outperform', 'analyst', 'рейтинг', 'целевая цена', 'аналитик']},
    {id: 'products', label: 'Продукты и технологии', words: ['launch', 'unveil', 'chip', 'GPU', 'product', 'model', 'platform', 'AI', 'запуск', 'представил', 'чип']},
    {id: 'deals', label: 'Сделки и партнёрства', words: ['acquire', 'acquisition', 'deal', 'partnership', 'partner', 'stake', 'merger', 'invest', 'сделк', 'покупк', 'партнёр', 'партнер', 'слияни']},
    {id: 'regulation', label: 'Регулирование, суды, экспорт', words: ['SEC', 'lawsuit', 'antitrust', 'probe', 'ban', 'export', 'tariff', 'sanction', 'regulator', 'court', 'суд', 'иск', 'запрет', 'экспорт', 'пошлин', 'санкц']},
    {id: 'insiders', label: 'Инсайдеры и крупные держатели', words: ['insider', 'sells shares', 'sold shares', 'buyback', 'repurchase', 'stake', '13F', 'выкуп', 'продал акции']}
  ],
  crypto: [
    {id: 'all', label: 'Все новости о монете', words: []},
    {id: 'price', label: 'Цена и рынок', words: ['price', 'rally', 'surge', 'falls', 'drops', 'plunge', 'all-time high', 'ATH', 'liquidation', 'support', 'resistance', 'цена', 'курс', 'ликвидац']},
    {id: 'etf', label: 'ETF и фонды', words: ['ETF', 'inflow', 'outflow', 'fund', 'BlackRock', 'Fidelity', 'фонд', 'приток', 'отток']},
    {id: 'regulation', label: 'Регулирование и законы', words: ['SEC', 'CFTC', 'regulation', 'regulator', 'ban', 'lawsuit', 'bill', 'law', 'Congress', 'регулир', 'закон', 'запрет']},
    {id: 'network', label: 'Сеть и обновления', words: ['upgrade', 'fork', 'mainnet', 'testnet', 'network', 'outage', 'validator', 'hashrate', 'обновлени', 'сеть', 'сбой']},
    {id: 'exchanges', label: 'Биржи, взломы, листинги', words: ['hack', 'exploit', 'exchange', 'delist', 'listing', 'Binance', 'Coinbase', 'stolen', 'взлом', 'биржа', 'листинг']},
    {id: 'whales', label: 'Киты и крупные покупки', words: ['whale', 'treasury', 'holdings', 'buys', 'bought', 'accumulat', 'кит', 'покупк', 'запас']}
  ]
};

export const catalogBySymbol = new Map(CATALOG.map(asset => [asset.symbol, asset]));
