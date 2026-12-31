import { ItemDictionary } from './core.mjs';
import { PriceClient, estimate, marketCurrency, sortListings, unitFor } from './client.mjs';
import {
  customSearch, loosest, named, similarSearch, unidentifiedQuery, uniqueConditions,
} from './trade.mjs';

const currencyEnglish = {
  divine: 'Divine Orb', exalted: 'Exalted Orb', chaos: 'Chaos Orb', alch: 'Orb of Alchemy',
  annul: 'Orb of Annulment', regal: 'Regal Orb', vaal: 'Vaal Orb', aug: 'Orb of Augmentation',
  transmute: 'Orb of Transmutation', mirror: 'Mirror of Kalandra', chance: 'Orb of Chance',
};

function number(value) {
  const digits = value >= 100 ? 0 : (value >= 10 ? 1 : 2);
  return value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

function age(time) {
  if (!time) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes < 1) return '剛剛';
  if (minutes < 60) return `${minutes} 分鐘前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小時前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

export class PriceLookup {
  constructor(namesPath) {
    this.dictionary = new ItemDictionary(namesPath);
    this.client = new PriceClient();
    this.allowSlack = true;
    this.last = null;
  }

  currencyName(id) {
    const english = currencyEnglish[id];
    return (english && this.dictionary.chineseName(english)) || id;
  }

  format(value, unit) {
    if (value == null) return '—';
    const chosen = unit ?? unitFor(this.client.rates, value);
    return `${number(value / (this.client.rates[chosen] ?? 1))} ${this.currencyName(chosen)}`;
  }

  applyQuote(view, quote, market, own) {
    const value = quote.divine;
    if (value == null) return;
    const rates = this.client.rates;
    const others = ['chaos', 'exalted'].filter(id => rates[id] != null);
    if (own === 'Divine Orb' && others[0]) {
      view.price = this.format(value, others[0]);
      if (others[1]) view.equivalent = `≈ ${this.format(value, others[1])}`;
    } else {
      let preferred = market ?? quote.market;
      const itself = { 'Chaos Orb': 'chaos', 'Exalted Orb': 'exalted' }[own ?? ''];
      if (preferred === itself) preferred = null;
      let unit = unitFor(rates, value, preferred);
      if (unit === itself) unit = others.find(id => id !== itself) ?? 'divine';
      view.price = this.format(value, unit);
      const other = others.find(id => id !== unit && id !== itself);
      if (other && value / (rates[other] ?? 1) >= 0.5) view.equivalent = `≈ ${this.format(value, other)}`;
    }
    view.change = quote.change ?? null;
    view.priceNote = ['poe.ninja 參考價', quote.count != null ? `${quote.count} 件上架` : null].filter(Boolean).join(' · ');
  }

  present(view, result, reference, similar) {
    const rates = this.client.rates;
    view.page = result.page;
    const listings = sortListings(rates, result.listings);
    const guess = estimate(rates, listings);
    const market = marketCurrency(rates, listings);
    let unit = market;
    if (reference?.divine != null) {
      this.applyQuote(view, reference, market);
      unit = unitFor(rates, reference.divine, market);
      if (market && market !== unit && guess != null && unitFor(rates, guess, market) === market) {
        view.equivalent = `≈ ${this.format(reference.divine, market)}`;
        unit = market;
      }
      if (guess != null && listings.length >= 3 && (guess > reference.divine * 3 || guess * 3 < reference.divine)) {
        view.listNote = `目前上架價約 ${this.format(guess, unit)}，與 poe.ninja 參考價差距較大`;
      }
    } else if (guess != null) {
      const chosen = unitFor(rates, guess, market);
      unit = chosen;
      if (similar) {
        view.price = `約 ${this.format(guess, chosen)}`;
        view.priceNote = `最低 ${Math.min(5, listings.length)} 件的中位數 · 共 ${result.total >= 10000 ? '10000+' : result.total} 件上架`;
      }
    }
    view.rows = listings.slice(0, 6).map(listing => {
      const converted = unit && listing.currency !== unit && listingValueSafe(rates, listing) != null
        ? `≈ ${this.format(listingValueSafe(rates, listing), unit)}` : null;
      return { left: `${number(listing.amount)} ${this.currencyName(listing.currency)}`, converted, right: age(listing.indexed) };
    });
    if (!view.rows.length) view.status = '目前沒有可直接購買的上架物品。';
    else view.priceNote = view.priceNote ?? `共 ${result.total >= 10000 ? '10000+' : result.total} 件上架`;
  }

  async show(item) {
    const view = {
      title: item.unique?.zh ?? (item.rarity === 'rare' ? item.title : item.base?.zh ?? item.title),
      subtitle: [item.unique?.en, item.base?.en].filter(Boolean).join(' · '),
      price: null, equivalent: null, priceNote: null, change: null,
      listTitle: null, listNote: null, rows: [], status: null, page: null,
      conditions: [], slack: 0, looseness: 0,
    };
    const name = item.unique ?? item.base;
    const hasMap = item.properties?.map && Object.keys(item.properties.map).length > 0;
    if (!name && !item.stats.length && !hasMap) {
      view.status = `對照表裡找不到「${item.title}」，可能是新版本才加入的物品。`;
      return view;
    }
    const problems = [];
    try { await this.client.loadPrices(); } catch (error) { problems.push(`參考價讀取失敗：${error.message}`); }

    let query;
    let reference;
    let similar = false;
    let automatic;
    if (item.unique) {
      const known = this.dictionary.uniqueBases[item.unique.en] ?? [];
      const base = item.base?.en ?? (known.length === 1 ? known[0] : null);
      reference = this.client.quoteUnique(item.unique.en, base, item.corrupted);
      if (reference) this.applyQuote(view, reference);
      query = named(item.unique.en, base);
      view.listTitle = '目前上架最低價';
    } else if (item.rarity === 'unique' && item.base) {
      const quotes = this.client.uniqueQuotes(item.base.en).slice(0, 8);
      const chinese = Object.fromEntries(this.dictionary.names.filter(entry => entry.k === 'u').map(entry => [entry.en, entry.zh]));
      view.listTitle = '未鑑定，這個基底可能是';
      view.rows = quotes.map(entry => ({ left: chinese[entry.name] ?? entry.name, converted: null, right: this.format(entry.quote.divine) }));
      if (!view.rows.length) view.status = '找不到使用這個基底的傳奇物品價格。';
    } else if (item.unidentified && (item.rarity === 'rare' || item.rarity === 'magic')) {
      query = unidentifiedQuery(item);
      view.listTitle = '未鑑定同款最低價' + (item.unidentifiedTier ? `（階級 ${item.unidentifiedTier} 以上）` : '');
    } else if (item.rarity === 'rare' || (item.rarity === 'magic' && (item.stats.length || item.itemClass === 'Waystones'))) {
      automatic = similarSearch(item, 0, this.allowSlack);
      if (automatic) {
        query = automatic.query;
        similar = true;
        view.listTitle = item.itemClass === 'Waystones' ? '類似換界石最低價' : '類似裝備最低價';
        view.listNote = automatic.summary;
      } else view.status = '讀不到可搜尋的詞綴。稀有裝備的價格由詞綴決定，無法只用名稱查價。';
    } else if (item.base) {
      const quote = this.client.quoteCurrency(item.base.en);
      if (quote) this.applyQuote(view, quote, null, item.base.en);
      else {
        query = named(null, item.base.en);
        const gem = item.itemClass === 'Skill Gems' || item.itemClass === 'Support Gems';
        view.listTitle = gem ? '同名寶石最低價（不分等級）' : '同名物品最低價';
      }
    }

    if (query) {
      try {
        let result = await this.client.trade(query);
        let level = 0;
        while (similar && result.listings.length < 3 && level < loosest) {
          level++;
          const wider = similarSearch(item, level, this.allowSlack);
          if (!wider) break;
          let found;
          try { found = await this.client.trade(wider.query); } catch (error) {
            if (!result.listings.length) throw error;
            break;
          }
          if (found.listings.length > result.listings.length || !result.listings.length) {
            result = found;
            automatic = wider;
            view.listNote = wider.summary;
          }
        }
        this.present(view, result, reference, similar);
        if (!result.listings.length && !this.allowSlack && (automatic?.slack ?? 0) > 0) {
          view.status = '找不到全部條件都符合的上架物品。可在「進階」取消部分條件，或重新勾選「允許少符合」。';
        }
      } catch (error) {
        view.listTitle = null;
        view.listNote = null;
        problems.push(error.message);
      }
    }

    const uniques = uniqueConditions(item);
    if (uniques.length) {
      view.conditions = uniques;
      this.last = { item, looseness: 0 };
    }
    if (automatic) {
      view.conditions = automatic.conditions;
      view.slack = automatic.slack;
      view.looseness = automatic.looseness;
      this.last = { item, looseness: automatic.looseness };
    }
    if (!view.price && !view.rows.length && !view.status && !problems.length) view.status = '查不到這個物品的價格。';
    if (problems.length) view.status = problems.join('\n');
    return view;
  }

  async lookupText(text) {
    const item = this.dictionary.parse(text);
    if (!item) return { fromGame: false, view: null };
    return { fromGame: item.fromGame, item: { title: item.title, rarity: item.rarity }, view: await this.show(item) };
  }

  async searchName(query) {
    const found = this.dictionary.search(query, 7);
    return found.map(name => ({ en: name.en, zh: name.zh, unique: name.k === 'u' }));
  }

  async selectName(name) {
    const item = {
      rarity: name.unique ? 'unique' : 'other', unique: name.unique ? name : null,
      base: name.unique ? null : name, title: name.zh || name.en, stats: [],
      properties: { physicalDPS: 0, elementalDPS: 0, defences: {}, map: {}, areaLevel: null, raisedQuality: false },
      uniqueStats: [], runes: [], sockets: 0, corrupted: false, unidentified: false, fromGame: false,
    };
    if (name.unique) item.unique = this.dictionary.names.find(entry => entry.en === name.en && entry.k === 'u') ?? name;
    else item.base = this.dictionary.names.find(entry => entry.en === name.en && entry.k !== 'u') ?? name;
    return this.show(item);
  }

  async searchSelected(conditions, slack) {
    if (!this.last) throw new Error('沒有可重查的物品');
    const search = customSearch(this.last.item, conditions, this.last.looseness, this.allowSlack ? slack : 0);
    if (!search) throw new Error('請至少勾選一項有效條件');
    const view = {
      title: this.last.item.unique?.zh ?? this.last.item.title,
      subtitle: [this.last.item.unique?.en, this.last.item.base?.en].filter(Boolean).join(' · '),
      price: null, equivalent: null, priceNote: null, change: null,
      listTitle: '自選條件最低價', listNote: search.summary, rows: [], status: null, page: null,
      conditions, slack: search.slack ?? slack, looseness: this.last.looseness,
    };
    const result = await this.client.trade(search.query);
    this.present(view, result, null, true);
    return view;
  }
}

function listingValueSafe(rates, listing) {
  return rates[listing.currency] == null ? null : rates[listing.currency] * listing.amount;
}
