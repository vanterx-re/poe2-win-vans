const userAgent = 'PoE2-Win-Effects-PriceCheck/0.1';
const currencyTypes = [
  'Currency', 'Fragments', 'Runes', 'Essences', 'SoulCores', 'Idols', 'Ritual', 'Breach',
  'Delirium', 'Expedition', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Verisium',
];
const uniqueTypes = [
  'UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueJewels',
  'UniqueCharms', 'UniqueTablets', 'UniqueSanctumRelics',
];

export class PriceClient {
  constructor() {
    this.league = '';
    this.rates = { divine: 1 };
    this.currency = new Map();
    this.uniques = [];
    this.loadedAt = 0;
    this.tradeCache = new Map();
    this.tradeCacheLimit = 100;
    this.blockedUntil = 0;
  }

  pruneTradeCache() {
    const now = Date.now();
    for (const [key, value] of this.tradeCache) {
      if (!value || now - value.at >= 300_000) this.tradeCache.delete(key);
    }
    while (this.tradeCache.size > this.tradeCacheLimit) {
      const oldest = this.tradeCache.keys().next().value;
      this.tradeCache.delete(oldest);
    }
  }

  setLeague(value) {
    if (this.league === value) return;
    this.league = value;
    this.loadedAt = 0;
    this.currency = new Map();
    this.uniques = [];
    this.tradeCache = new Map();
    this.rates = { divine: 1 };
  }

  async leagues() {
    const json = await this.object('https://www.pathofexile.com/api/trade2/data/leagues');
    return (json.result ?? []).map(item => item.id).filter(Boolean);
  }

  async loadPrices() {
    if (this.loadedAt) {
      if (Date.now() - this.loadedAt >= 3600_000) this.refreshPrices().catch(() => {});
      return;
    }
    await this.refreshPrices();
  }

  async refreshPrices() {
    const current = this.league;
    const currency = new Map();
    const uniques = [];
    let rates = {};
    const values = {};
    let succeeded = 0;
    let lastError;
    for (const [path, types] of [['exchange/current/overview', currencyTypes], ['stash/current/item/overview', uniqueTypes]]) {
      for (const type of types) {
        const url = new URL(`https://poe.ninja/poe2/api/economy/${path}`);
        url.searchParams.set('league', current);
        url.searchParams.set('type', type);
        try {
          const json = await this.object(url);
          succeeded++;
          if (type === 'Currency' && json.core?.rates) rates = json.core.rates;
          const idNames = new Map();
          for (const entry of json.items ?? []) {
            if (entry.id && entry.name) idNames.set(entry.id, entry.name);
          }
          for (const line of json.lines ?? []) {
            const spark = line.sparkline ?? line.sparkLine;
            const quote = {
              divine: line.primaryValue, change: spark?.totalChange, count: line.listingCount, variant: line.variant,
            };
            if (line.id && idNames.has(line.id)) {
              quote.market = line.maxVolumeCurrency;
              if (type === 'Currency' && quote.divine > 0) values[line.id] = quote.divine;
              currency.set(idNames.get(line.id).toLowerCase(), quote);
            } else if (line.name) {
              quote.variant = quote.variant ?? line.baseType;
              uniques.push({ name: line.name, base: line.baseType ?? '', corrupted: Boolean(line.corrupted), quote });
            }
          }
        } catch (error) {
          lastError = error;
        }
      }
    }
    if (this.league !== current) throw new Error('聯盟已更換');
    if (!succeeded) throw lastError ?? new Error('無法取得參考價。');
    this.currency = currency;
    this.uniques = uniques;
    for (const [id, perDivine] of Object.entries(rates)) {
      if (perDivine > 0) values[id] = 1 / perDivine;
    }
    if (Object.keys(values).length) this.rates = { divine: 1, ...values };
    this.loadedAt = lastError ? Date.now() - 3300_000 : Date.now();
  }

  quoteCurrency(name) {
    return this.currency.get(name.toLowerCase());
  }

  quoteUnique(name, base, corrupted) {
    const matches = this.uniques.filter(item => item.name === name);
    const sameBase = matches.filter(item => item.base === base);
    const pool = sameBase.length ? sameBase : matches;
    return (pool.find(item => item.corrupted === corrupted) ?? pool[0])?.quote;
  }

  uniqueQuotes(base) {
    return this.uniques.filter(item => item.base === base && !item.corrupted)
      .map(item => ({ name: item.name, quote: item.quote }))
      .sort((a, b) => (b.quote.divine ?? 0) - (a.quote.divine ?? 0));
  }

  async trade(query) {
    const body = JSON.stringify({ query, sort: { price: 'asc' } });
    this.pruneTradeCache();
    const cached = this.tradeCache.get(body);
    if (cached) return cached.result;
    const league = encodeURIComponent(this.league);
    const found = await this.object(`https://www.pathofexile.com/api/trade2/search/poe2/${league}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    }, true);
    if (!found.id) throw new Error('市集沒有回傳搜尋結果。');
    const hashes = (found.result ?? []).slice(0, 10);
    const result = {
      listings: [],
      total: found.total ?? hashes.length,
      page: `https://www.pathofexile.com/trade2/search/poe2/${league}/${found.id}`,
    };
    if (hashes.length) {
      const fetched = await this.object(`https://www.pathofexile.com/api/trade2/fetch/${hashes.join(',')}?query=${found.id}&realm=poe2`, {}, true);
      for (const entry of fetched.result ?? []) {
        const price = entry?.listing?.price;
        if (!entry?.id || price?.amount == null || !price.currency) continue;
        result.listings.push({
          id: entry.id, amount: Number(price.amount), currency: price.currency,
          indexed: entry.listing.indexed ? Date.parse(entry.listing.indexed) : null,
        });
      }
    }
    this.tradeCache.set(body, { at: Date.now(), result });
    this.pruneTradeCache();
    return result;
  }

  async object(url, init = {}, limited = false) {
    const pause = this.blockedUntil - Date.now();
    if (limited && pause > 0 && pause <= 10_000) await new Promise(resolve => setTimeout(resolve, pause + 100));
    if (limited && this.blockedUntil > Date.now()) {
      throw new Error(`官方市集限制查詢次數，請 ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} 秒後再試。`);
    }
    const response = await fetch(url, {
      ...init,
      headers: { 'User-Agent': userAgent, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
    });
    if (limited) this.updateLimit(response);
    if (response.status === 429) {
      const wait = Number(response.headers.get('retry-after') || 60);
      if (limited) this.blockedUntil = Math.max(this.blockedUntil, Date.now() + wait * 1000);
      throw new Error(`官方市集限制查詢次數，請 ${wait} 秒後再試。`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`官方市集拒絕查詢（HTTP ${response.status}）。請改用瀏覽器開啟市集。`);
    }
    const json = await response.json().catch(() => null);
    if (response.status !== 200 || !json) {
      const message = json?.error?.message;
      throw new Error(`查詢失敗（HTTP ${response.status}）${message ? '：' + message : ''}`);
    }
    return json;
  }

  updateLimit(response) {
    const limits = response.headers.get('x-rate-limit-ip');
    const states = response.headers.get('x-rate-limit-ip-state');
    if (!limits || !states) return;
    const limitParts = limits.split(',');
    const stateParts = states.split(',');
    for (let i = 0; i < Math.min(limitParts.length, stateParts.length); i++) {
      const limit = limitParts[i].split(':').map(Number);
      const state = stateParts[i].split(':').map(Number);
      if (limit.length !== 3 || state.length !== 3) continue;
      const wait = state[2] > 0 ? state[2] : (state[0] >= limit[0] ? limit[1] : 0);
      if (wait > 0) this.blockedUntil = Math.max(this.blockedUntil, Date.now() + wait * 1000);
    }
  }
}

export function listingValue(rates, listing) {
  return rates[listing.currency] == null ? null : rates[listing.currency] * listing.amount;
}

export function sortListings(rates, listings) {
  return listings.map((listing, index) => ({ listing, index }))
    .sort((a, b) => {
      const x = listingValue(rates, a.listing) ?? Infinity;
      const y = listingValue(rates, b.listing) ?? Infinity;
      return x === y ? a.index - b.index : x - y;
    }).map(item => item.listing);
}

export function estimate(rates, listings) {
  const values = listings.map(listing => listingValue(rates, listing)).filter(value => value != null).sort((a, b) => a - b).slice(0, 5);
  if (!values.length) return null;
  return values[Math.floor(values.length / 2)];
}

export function marketCurrency(rates, listings) {
  const known = listings.slice(0, 6).map(item => item.currency).filter(id => ['exalted', 'chaos', 'divine'].includes(id) && rates[id] != null);
  const counts = {};
  for (const id of known) counts[id] = (counts[id] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(counts));
  if (!top) return null;
  return known.find(id => counts[id] === top) ?? null;
}

export function unitFor(rates, value, market) {
  if (market && ['exalted', 'chaos', 'divine'].includes(market) && rates[market] != null) {
    const amount = value / rates[market];
    if (amount >= 0.8 && (market === 'divine' || value < 1.5)) return market;
  }
  if (value >= 1) return 'divine';
  if (rates.chaos != null && rates.exalted != null && rates.chaos >= rates.exalted * 4 && value >= rates.chaos * 2) return 'chaos';
  return rates.exalted != null ? 'exalted' : 'divine';
}
