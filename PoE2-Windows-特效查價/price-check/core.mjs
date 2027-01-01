// Parse copied item text and look up a Windows price. Game files are not opened.
import { readFileSync } from 'node:fs';

const normalizeName = text => text.replaceAll('（', '(').replaceAll('）', ')').replaceAll('’', "'")
  .replace(/\s+/g, '').toLowerCase();

const replace = (pattern, text, template) => text.replace(pattern, template);

function statParts(line) {
  let text = replace(/\[(?:[^\|\]]*\|)?([^\]]*)\]/g, line, '$1');
  text = replace(/\s*[—–-]\s*(無法變動的值|Unscalable Value)$/g, text, '');
  text = replace(/\(-?[\d.]+\s*[-–—]\s*-?[\d.]+\)/g, text, '');
  text = replace(/\s*[(（](?:\.{3}|…)[)）]/g, text, '');
  text = replace(/\s*[(（](?:部分|implicit|rune|enchant|crafted|fractured|desecrated|augmented|固定|固性|附魔|符文|增幅|工藝|已工藝|破裂|已破裂|褻瀆)[)）]/g, text, '');
  const numbers = [...text.matchAll(/[-+]?\d+(?:\.\d+)?/g)].map(match => Number(match[0]));
  text = text.replace(/[-+]?\d+(?:\.\d+)?/g, '#').replaceAll('+#', '#').replace(/\s+/g, '');
  return { key: text.toLowerCase(), numbers };
}

export function statKey(line) {
  const parsed = statParts(line);
  return { key: parsed.key, value: parsed.numbers.length ? parsed.numbers.reduce((a, b) => a + b, 0) / parsed.numbers.length : null };
}

const set = list => new Set(list.split(','));

export const StatRules = {
  totalNames: {
    pseudo_total_elemental_resistance: '元素抗性總和',
    pseudo_total_life: '最大生命總和',
    pseudo_total_mana: '最大魔力總和',
    pseudo_total_chaos_resistance: '混沌抗性總和',
    pseudo_increased_movement_speed: '移動速度總和',
  },
  lowerIsBetter: set('3423694372,3639275092,752930724,388617051,3691641145,1692879867,2920970371,2590797182,227374493,1345835998,2267564181,2282052746,396200591,2905515354,3694078435,924253255'),
  boundRunes: set('3198163869'),
  movement: '2250533757',
  weaponDamage: set('1509134228,1940865751,709508406,1037193709,3336890334,210067635'),
  armourDefence: set('3484657501,53045048,4052037485,763210054,1062208444,124859000,4015621042,2451402625,3321629045,1999113824,3523867985'),
  skillLevels: set('9187492,1202301673,2162097452,124131830,1545858329,591105508,2254480358,4226189338,1600707273,239953100,3035140377,599749213,1147690586,2901213448,1078455967,2061237517,2148999925,653358410,805298720,1992191903,67169579,4283407333,493812998,146924886,2339012908'),
  spirit: set('3981240776,2704225257,3984865854,1416406066'),
  attributes: set('4080418644,3261801346,328541901'),
  strength: ['4080418644', '1379411836', '2897413282', '538848803', '1535626285'],
  intelligence: ['328541901', '1379411836', '2897413282', '1535626285', '2300185227'],
  elementalResistance: {
    3372524247: 1, 4220027924: 1, 1671376347: 1, 2901986750: 3,
    2915988346: 2, 4277795662: 2, 3441501978: 2, 378817135: 1, 3393628375: 1,
  },
  filler: set('1263695895,3639275092,2881298780,1993950627,1515531208,915769802,680068163,1368271171,3695891184,821021828,2797971005,55876295,669069897,3325883026'),
  bare(id) {
    const tail = id.split('.', 2).at(-1) ?? id;
    return tail.startsWith('stat_') ? tail.slice(5) : tail;
  },
};

const pairs = [
  ['armour', '124859000', '2106365538'], ['armour', '1062208444', '2866361420'],
  ['armour', '3484657501', '809229260'], ['armour', '53045048', '2144192055'],
  ['armour', '4052037485', '3489782002'], ['armour', '2481353198', '4147897060'],
  ['weapon', '691932474', '803737631'], ['weapon', '2897413282', '1379411836'],
  ['weapon', '210067635', '681332047'], ['weapon', '2375316951', '587431675'],
  ['weapon', '2933846633', '3146310524'], ['weapon', '791928121', '239367161'],
  ['weapon', '1519615863', '2174054121'],
  ['sceptre', '3984865854', '1416406066'],
];
const byClass = {
  3217704906: 'Foci', 2886964002: 'Staves', 586295982: 'Wands',
  2819922232: 'Staves', 1727490735: 'Wands',
};

export const categories = {
  Claws: 'weapon.claw', Daggers: 'weapon.dagger', Wands: 'weapon.wand',
  'One Hand Swords': 'weapon.onesword', 'One Hand Axes': 'weapon.oneaxe', 'One Hand Maces': 'weapon.onemace',
  Bows: 'weapon.bow', Staves: 'weapon.staff', 'Two Hand Swords': 'weapon.twosword',
  'Two Hand Axes': 'weapon.twoaxe', 'Two Hand Maces': 'weapon.twomace', Quarterstaves: 'weapon.warstaff',
  Sceptres: 'weapon.sceptre', Spears: 'weapon.spear', Crossbows: 'weapon.crossbow',
  Flails: 'weapon.flail', Talismans: 'weapon.talisman', Traps: 'weapon.trap',
  Quivers: 'armour.quiver', Gloves: 'armour.gloves', Boots: 'armour.boots',
  'Body Armours': 'armour.chest', Helmets: 'armour.helmet', 'Tower Shields': 'armour.towershield',
  Bucklers: 'armour.buckler', Targes: 'armour.targe', 'Crest Shields': 'armour.crestshield',
  Foci: 'armour.focus', Amulets: 'accessory.amulet', Rings: 'accessory.ring', Belts: 'accessory.belt',
  Jewels: 'jewel', 'Life Flasks': 'flask.life', 'Mana Flasks': 'flask.mana', Charms: 'flask.charm',
  Waystones: 'map.waystone', Tablet: 'map.tablet', Relics: 'sanctum.relic',
};

StatRules.resolve = (ids, itemClass) => {
  if (ids.length <= 1) return ids;
  const spirit = ids.find(id => StatRules.bare(id) === '3981240776');
  if (spirit) return [spirit];
  const category = itemClass ? categories[itemClass] : undefined;
  if (!category) return ids;
  const own = ids.find(id => byClass[StatRules.bare(id)] === itemClass);
  if (own) return [own];
  const jewelKeystone = ids.find(id => StatRules.bare(id).startsWith('3831171903|'));
  if (jewelKeystone) {
    if (itemClass === 'Jewels') return [jewelKeystone];
    const other = ids.filter(id => !StatRules.bare(id).startsWith('3831171903|'));
    if (other.length) return other;
  }
  for (const [scope, inside, outside] of pairs) {
    const a = ids.find(id => StatRules.bare(id) === inside);
    const b = ids.find(id => StatRules.bare(id) === outside);
    if (!a || !b) continue;
    if (scope === 'armour') return [category.startsWith('armour.') && itemClass !== 'Quivers' ? a : b];
    if (scope === 'weapon') return [category.startsWith('weapon.') ? a : b];
    return [itemClass === 'Sceptres' ? a : b];
  }
  return ids;
};

function properties(lines, corrupted) {
  const result = { physicalDPS: 0, elementalDPS: 0, defences: {}, map: {}, areaLevel: null, raisedQuality: false };
  let quality = 0, speed = 0, physical = 0, elemental = 0;
  for (const line of lines) {
    const colon = [...line].findIndex(ch => ch === ':' || ch === '：');
    if (colon < 0) continue;
    const label = replace(/\[(?:[^\|\]]*\|)?([^\]]*)\]/g, line.slice(0, colon), '$1').trim().toLowerCase();
    const numbers = statParts(line.slice(colon + 1)).numbers;
    if (!numbers.length) continue;
    const first = numbers[0];
    const average = numbers.reduce((a, b) => a + b, 0) / numbers.length;
    if (label === '品質' || label === 'quality') quality = first;
    else if (label === '每秒攻擊次數' || label === 'attacks per second') speed = first;
    else if (label === '物理傷害' || label === 'physical damage') physical += average;
    else if (['元素傷害', '火焰傷害', '冰冷傷害', '閃電傷害', 'elemental damage', 'fire damage', 'cold damage', 'lightning damage'].includes(label)) elemental += average;
    else if (label === '護甲值' || label === 'armour') result.defences.ar = first;
    else if (label === '閃避值' || label === 'evasion rating') result.defences.ev = first;
    else if (label === '能量護盾' || label === 'energy shield') result.defences.es = first;
    else if (['換界石階級', '地圖階級', '階級', 'waystone tier', 'map tier'].includes(label)) result.map.map_tier = first;
    else if (label === '換界石掉落機率' || label === 'waystone drop chance') result.map.map_bonus = first;
    else if (label === '物品稀有度' || label === 'item rarity') result.map.map_iir = first;
    else if (['怪群大小', '怪物群大小', 'pack size', 'monster pack size'].includes(label)) result.map.map_packsize = first;
    else if (label === '怪物稀有度' || label === 'monster rarity') result.map.map_rare_monsters = first;
    else if (['怪物效能', '怪物效用', 'monster effectiveness'].includes(label)) result.map.map_magic_monsters = first;
    else if (label === '可用的復活數' || label === 'revives available') result.map.map_revives = first;
    else if (['怪物等級', 'monster level', '區域等級', 'area level'].includes(label)) result.areaLevel = first;
  }
  const scale = corrupted || quality >= 20 ? 1 : 1.2 / (1 + quality / 100);
  result.raisedQuality = scale > 1;
  result.physicalDPS = physical * speed * scale;
  result.elementalDPS = elemental * speed;
  for (const key of Object.keys(result.defences)) result.defences[key] *= scale;
  return result;
}

export class ItemDictionary {
  constructor(path) {
    const file = JSON.parse(readFileSync(path, 'utf8'));
    this.names = file.names;
    this.uniqueBases = file.uniqueBases;
    this.classes = file.classes;
    this.uniques = new Map();
    this.bases = new Map();
    this.statIDs = new Map();
    this.rolledSlots = new Map();
    this.fixedRunes = new Set();
    for (const name of this.names) {
      for (const text of [name.en, name.zh, name.ja]) {
        if (!text) continue;
        const key = normalizeName(text);
        if (name.k === 'u') {
          if (!this.uniques.has(key)) this.uniques.set(key, name);
        } else if (!this.bases.has(key)) this.bases.set(key, name);
      }
    }
    this.basesByLength = [...this.bases.entries()].sort((a, b) => b[0].length - a[0].length);
    for (const entry of file.stats) {
      if (entry.length !== 2) continue;
      const key = statKey(entry[1]).key;
      if (!this.statIDs.has(key)) this.statIDs.set(key, []);
      this.statIDs.get(key).push(entry[0]);
      if (entry[0].startsWith('rune.') && !entry[1].includes('#')) this.fixedRunes.add(entry[0]);
      if (entry[1].includes('#') && /[0-9]/.test(entry[1])) {
        const text = replace(/\[(?:[^\|\]]*\|)?([^\]]*)\]/g, entry[1], '$1');
        const slots = [];
        const pattern = /#|\d+(?:\.\d+)?/g;
        let match;
        while ((match = pattern.exec(text))) slots.push(match[0] === '#');
        this.rolledSlots.set(entry[0], slots);
      }
    }
  }

  chineseName(english) {
    return this.bases.get(normalizeName(english))?.zh;
  }

  search(query, limit = 8) {
    const q = normalizeName(query);
    if (!q) return [];
    const scored = [];
    for (const name of this.names) {
      let best;
      for (const text of [name.zh, name.en, name.ja]) {
        if (!text) continue;
        const key = normalizeName(text);
        const at = key.indexOf(q);
        if (at < 0) continue;
        const score = (at === 0 ? 0 : 100) + key.length + (name.k === 'u' ? 0 : 1);
        best = best === undefined ? score : Math.min(best, score);
      }
      if (best !== undefined) scored.push([best, name]);
    }
    return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(item => item[1]);
  }

  matchStat(line, implicit, itemClass, only = null) {
    let { key, numbers } = statParts(line);
    const lookup = value => {
      const found = this.statIDs.get(value);
      if (!found) return undefined;
      return only === 'rune.' && !found.some(id => id.startsWith('rune.')) ? undefined : found;
    };
    let ids = lookup(key);
    let sign = 1;
    if (!ids) {
      for (const [a, b] of [['減少', '增加'], ['增加', '減少'], ['更少', '更多'], ['更多', '更少']]) {
        if (!key.includes(a)) continue;
        const found = lookup(key.replaceAll(a, b));
        if (!found) continue;
        key = key.replaceAll(a, b);
        ids = found;
        sign = -1;
        break;
      }
    }
    if (!ids) return null;
    const kind = only ?? (implicit ? 'implicit.' : 'explicit.');
    let matching = ids.filter(id => id.startsWith(kind));
    if (!matching.length && !implicit && only == null) {
      matching = ids.filter(id => ['fractured.', 'crafted.', 'desecrated.'].some(prefix => id.startsWith(prefix)));
    }
    if (!matching.length) return null;
    matching = StatRules.resolve([...new Set(matching)].sort(), itemClass);
    const slots = matching.map(id => this.rolledSlots.get(id)).find(Boolean);
    if (slots && slots.length === numbers.length) numbers = numbers.filter((_, i) => slots[i]);
    const value = numbers.length ? sign * numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
    return { text: line, ids: matching, value, negated: sign < 0, implicit, get stat() { return StatRules.bare(this.ids[0] ?? ''); } };
  }

  parse(raw) {
    const text = raw.replaceAll('\r', '');
    let sections = text.split('\n').reduce((groups, line) => {
      if (line.startsWith('-----')) groups.push([]);
      else groups.at(-1).push(line);
      return groups;
    }, [[]]).map(section => section.map(line => line.trim()).filter(Boolean)).filter(section => section.length);
    if (sections.length > 1) {
      const notice = sections[0].at(-1) ?? '';
      if (/無法使用這|cannot use this item|使用できません|使用することができません/i.test(notice)) {
        sections[0] = [...sections[0].slice(0, -1), ...sections[1]];
        sections.splice(1, 1);
      }
    }
    const header = sections[0];
    if (!header || header.length > 8) return null;
    const item = {
      rarity: 'other', itemClass: null, title: '', unique: null, base: null, stats: [],
      properties: { physicalDPS: 0, elementalDPS: 0, defences: {}, map: {}, areaLevel: null, raisedQuality: false },
      uniqueStats: [], runes: [], sockets: 0, corrupted: false, unidentified: false,
      unidentifiedTier: null, fromGame: false,
    };
    const nameLines = [];
    let sawLabel = false;
    for (const line of header) {
      const colon = [...line].findIndex(ch => ch === ':' || ch === '：');
      if (colon >= 0) {
        const label = line.slice(0, colon).trim().toLowerCase();
        const value = line.slice(colon + 1).trim();
        if (['item class', '物品種類', '物品類別', 'アイテムクラス'].includes(label)) {
          item.itemClass = this.classes[value] ?? null;
          sawLabel = true;
          continue;
        }
        if (['rarity', '稀有度', 'レアリティ'].includes(label)) {
          const rarity = value.toLowerCase();
          item.rarity = ['unique', '傳奇', 'ユニーク'].includes(rarity) ? 'unique'
            : ['rare', '稀有', 'レア'].includes(rarity) ? 'rare'
            : ['magic', '魔法', 'マジック'].includes(rarity) ? 'magic' : 'other';
          sawLabel = true;
          continue;
        }
      }
      nameLines.push(replace(/\[(?:[^\|\]]*\|)?([^\]]*)\]|<[^>]*>|[{}]/g, line, '$1'));
    }
    if (!nameLines.length) return null;
    item.title = nameLines[0];
    item.fromGame = sawLabel;
    const cleaned = nameLines.map(line => line.replace(/^(精良的|卓越|Superior|Exceptional|上質な)\s*/, ''));
    if (item.rarity === 'unique' || !sawLabel) {
      item.unique = cleaned.map(line => this.uniques.get(normalizeName(line))).find(Boolean) ?? null;
    }
    for (const line of [...cleaned].reverse()) {
      if (!item.base) item.base = this.bases.get(normalizeName(line)) ?? null;
    }
    if (!item.base && cleaned.length && (item.rarity === 'magic' || item.rarity === 'other')) {
      const key = normalizeName(cleaned.at(-1));
      item.base = this.basesByLength.find(([name]) => name.length >= 2 && key.includes(name))?.[1] ?? null;
    }
    if (!sawLabel && !item.unique && !item.base) return null;

    if (item.base?.en.startsWith('Uncut') && !item.base.en.includes('(Level')) {
      for (const line of sections.slice(1).flat()) {
        if (!/^(等級|Level|レベル)\s*[:：]/.test(line)) continue;
        const digits = line.match(/\d+/);
        if (!digits) continue;
        item.base = this.bases.get(normalizeName(`${item.base.en} (Level ${digits[0]})`)) ?? item.base;
        break;
      }
    }

    const body = sections.slice(1).flat();
    item.corrupted = body.some(line => ['corrupted', '已汙染', 'コラプト状態'].includes(line.toLowerCase()));
    const unidentified = body.find(line => /^(未鑑定|Unidentified|未鑑定品)(\s*[(（].*)?$/.test(line));
    if (unidentified) {
      item.unidentified = true;
      const tier = unidentified.match(/\d+/);
      item.unidentifiedTier = tier ? Number(tier[0]) : null;
    }

    const levelIndex = sections.findIndex(section => /^(物品等級|Item Level|アイテムレベル)\s*[:：]/.test(section[0] ?? ''));
    if (item.unique && item.rarity === 'unique' && !item.unidentified) {
      const top = sections.slice(1, levelIndex < 0 ? sections.length : levelIndex).flat();
      item.properties = properties(top, item.corrupted);
      const sockets = top.find(line => /^(插槽|Sockets)\s*[:：]/.test(line));
      if (sockets) item.sockets = [...sockets].filter(ch => ch === 'S').length;
      const later = sections.slice((levelIndex < 0 ? 0 : levelIndex) + 1);
      item.uniqueStats = this.uniqueStats(later, item.itemClass);
      item.runes = this.runeStats(later, item.itemClass);
    }
    if (item.rarity === 'rare' || item.rarity === 'magic') {
      item.properties = properties(sections.slice(1, levelIndex < 0 ? sections.length : levelIndex).flat(), item.corrupted);
      const modSections = sections.slice((levelIndex < 0 ? 0 : levelIndex) + 1);
      const advanced = modSections.flat().some(line => line.startsWith('{'));
      item.runes = this.runeStats(modSections, item.itemClass);
      const keepEnchant = item.itemClass === 'Waystones';
      const isEnchantLine = line => /[(（](?:enchant|附魔)[)）]$/.test(line);
      const replaceable = line => line.endsWith('(rune)') || isEnchantLine(line) || line.endsWith('(added rune)');
      let implicitSection;
      if (!advanced && levelIndex >= 0) {
        const filled = modSections.map((section, index) => ({ section, index })).filter(({ section }) =>
          section.some(line => !replaceable(line) && !line.includes(':') && this.matchStat(line, false, item.itemClass)) ||
          section.some(line => !replaceable(line) && this.matchStat(line, true, item.itemClass)));
        if (filled.length >= 2 && modSections[filled[0].index].every(line => line.endsWith('(implicit)') || this.matchStat(line, true, item.itemClass))) {
          implicitSection = filled[0].index;
        }
      }
      modSections.forEach((section, index) => {
        let implicit = index === implicitSection;
        let enchant = false;
        let skip = false;
        let inModifier = !advanced;
        let tier;
        for (const line of section) {
          if (line.startsWith('{')) {
            const head = line.split('"')[0].split('—')[0].toLowerCase();
            implicit = head.includes('固定詞綴') || head.includes('implicit') || head.includes('暗黙');
            enchant = head.includes('附魔') || head.includes('enchant') || head.includes('エンチャント');
            skip = enchant && !keepEnchant;
            inModifier = true;
            const found = line.match(/(階層|階級|Tier)\s*[:：]\s*\d+/);
            tier = found ? Number(found[0].replace(/\D/g, '')) : undefined;
            continue;
          }
          const lineEnchant = enchant || isEnchantLine(line);
          if (!inModifier || skip || line.endsWith('(rune)') || line.endsWith('(added rune)') || (lineEnchant && !keepEnchant)) continue;
          const stat = this.matchStat(line, !lineEnchant && (implicit || line.endsWith('(implicit)')), item.itemClass, lineEnchant ? 'enchant.' : null);
          if (!stat) continue;
          stat.tier = tier;
          const same = item.stats.findIndex(existing => existing.ids.join() === stat.ids.join());
          if (same >= 0) {
            if (item.stats[same].value != null && stat.value != null) {
              item.stats[same].value += stat.value;
              item.stats[same].merged = true;
            }
            if (tier != null) item.stats[same].tier = Math.min(tier, item.stats[same].tier ?? tier);
          } else item.stats.push(stat);
        }
      });
    }
    if (item.itemClass === 'Waystones') {
      if (item.rarity === 'other') {
        item.properties = properties(sections.slice(1, levelIndex < 0 ? sections.length : levelIndex).flat(), item.corrupted);
      }
      const tierFromBase = item.base?.en?.match(/^Waystone\s*\(Tier\s+(\d+)\)$/i)
        ?? cleaned.map(line => line.match(/(?:Waystone\s*\(Tier|換界石\s*[(（]階級)\s*(\d+)\s*[)）]/i)).find(Boolean);
      if (tierFromBase) item.properties.map.map_tier = Number(tierFromBase[1]);
    }
    return item;
  }

  runeStats(sections, itemClass) {
    const result = [];
    const isRune = line => line.endsWith('(rune)') || line.endsWith('(added rune)');
    for (const section of sections.filter(part => part.some(isRune))) {
      const whole = !section.some(line => line.startsWith('{') || line.endsWith('(enchant)') || line.endsWith('(implicit)'));
      const lines = section.filter(line => whole || isRune(line)).map(line =>
        line.replace(/\s*\((added )?rune\)$/, '').replace(/\s*[—–-]\s*(無法變動的值|Unscalable Value)/, ''));
      let index = 0;
      while (index < lines.length) {
        let found;
        let length = 1;
        for (let count = Math.min(4, lines.length - index); count >= 1; count--) {
          const stat = this.matchStat(lines.slice(index, index + count).join('\n'), false, itemClass, 'rune.');
          if (stat) { found = stat; length = count; break; }
        }
        index += length;
        if (!found) continue;
        if (found.ids.some(id => this.fixedRunes.has(id))) found.value = null;
        const same = result.findIndex(stat => stat.ids.join() === found.ids.join());
        if (same >= 0) {
          if (result[same].value != null && found.value != null) {
            result[same].value += found.value;
            result[same].merged = true;
          }
        } else result.push(found);
      }
    }
    return result;
  }

  uniqueStats(sections, itemClass) {
    const advanced = sections.flat().some(line => line.startsWith('{'));
    const result = [];
    const add = stat => { if (!result.some(existing => existing.ids.join() === stat.ids.join())) result.push(stat); };
    const varies = text => [...text.matchAll(/\((-?[\d.]+)\s*[-–—]\s*(-?[\d.]+)\)/g)]
      .some(match => Number(match[1]) !== Number(match[2]));
    const read = (lines, kind, keepFixed) => {
      let index = 0;
      while (index < lines.length) {
        let found;
        let length = 1;
        for (let count = Math.min(6, lines.length - index); count >= 1; count--) {
          const stat = this.matchStat(lines.slice(index, index + count).join('\n'), kind === 'implicit.', itemClass, kind);
          if (stat) { found = stat; length = count; break; }
        }
        index += length;
        if (!found) continue;
        const unscalable = /無法變動的值|Unscalable Value/.test(found.text);
        const option = found.ids.length > 0 && found.ids.every(id => id.includes('|'));
        if (keepFixed || option) {
          if (unscalable || (advanced && !varies(found.text))) found.value = null;
          add(found);
        } else if (found.value != null && !unscalable && (!advanced || varies(found.text))) add(found);
      }
    };
    let implicitIndex;
    if (!advanced) {
      const filled = sections.map((section, index) => ({ section, index }))
        .filter(({ section }) => section.some(line => this.matchStat(line, false, itemClass, 'explicit.')));
      if (filled.length >= 2 && sections[filled[0].index].every(line => this.matchStat(line, true, itemClass))) {
        implicitIndex = filled[0].index;
      }
    }
    sections.forEach((section, index) => {
      const rest = [];
      for (const line of section) {
        if (line.startsWith('賦予技能')) {
          const skill = this.matchStat(line, false, itemClass, 'skill.');
          if (skill?.value != null) add(skill);
        } else if (line.endsWith('(enchant)')) read([line], 'enchant.', true);
        else if (!line.endsWith('(rune)') && !line.endsWith('(added rune)')) rest.push(line);
      }
      if (!advanced) {
        read(rest.filter(line => line.endsWith('(implicit)')), 'implicit.', false);
        read(rest.filter(line => !line.endsWith('(implicit)')), index === implicitIndex ? 'implicit.' : 'explicit.', false);
        return;
      }
      let header = '';
      let lines = [];
      const flush = () => {
        if (!lines.length) return;
        const name = header.split('"')[0].split('—')[0].toLowerCase();
        if (name.includes('附魔') || name.includes('enchant')) read(lines, 'enchant.', true);
        else if (name.includes('固定詞綴') || name.includes('implicit')) read(lines, 'implicit.', false);
        else if (name.includes('褻瀆') || name.includes('desecrated')) {
          const before = result.length;
          read(lines, 'desecrated.', true);
          if (result.length === before) read(lines, 'explicit.', true);
        } else {
          const ordinary = name.includes('傳奇詞綴') || name.includes('unique modifier') || name.includes('ユニーク');
          read(lines, 'explicit.', !ordinary);
        }
      };
      for (const line of rest) {
        if (line.startsWith('{')) { flush(); header = line; lines = []; }
        else if (header) lines.push(line);
      }
      flush();
    });
    return result;
  }
}
