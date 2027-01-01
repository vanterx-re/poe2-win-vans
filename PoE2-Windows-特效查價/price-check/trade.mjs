import { StatRules, categories } from './core.mjs';

const status = { option: 'securable' };
const ratios = [0.9, 0.85, 0.8];
export const loosest = 2;

function named(name, base) {
  const query = { status, stats: [{ type: 'and', filters: [] }] };
  if (name) query.name = name;
  if (base) query.type = base;
  return query;
}

export function unidentifiedQuery(item) {
  if (!item.base) return null;
  const query = named(null, item.base.en);
  const misc = { identified: { option: 'false' } };
  if (item.unidentifiedTier) misc.unidentified_tier = { min: item.unidentifiedTier };
  query.filters = {
    type_filters: { filters: { rarity: { option: item.rarity === 'magic' ? 'magic' : 'rare' } } },
    misc_filters: { filters: misc },
  };
  return query;
}

function kind(item) {
  const typeFilters = { rarity: { option: item.rarity === 'magic' ? 'magic' : 'rare' } };
  const query = { status };
  const category = item.itemClass ? categories[item.itemClass] : undefined;
  if (category) typeFilters.category = { option: category };
  else if (item.base) query.type = item.base.en;
  else return null;
  query.filters = { type_filters: { filters: typeFilters } };
  return query;
}

function boundOf(stat, looseness) {
  if (stat.value == null) return null;
  if (StatRules.skillLevels.has(stat.stat)) return looseness === 0 ? stat.value : Math.max(1, stat.value - 1);
  return Math.round(stat.value * ratios[looseness] * 10) / 10;
}

function filterOf(stat, id, looseness) {
  if (stat.value == null) return { id };
  const bound = boundOf(stat, looseness);
  if (bound == null) return { id };
  return { id, value: stat.value < 0 ? { max: bound } : { min: bound } };
}

function requireStats(stats, looseness) {
  const groups = [];
  const all = [];
  for (const stat of stats) {
    const options = stat.ids.map(id => filterOf(stat, id, looseness));
    if (options.length === 1) all.push(...options);
    else groups.push({ type: 'count', value: { min: 1 }, filters: options });
  }
  if (all.length) groups.unshift({ type: 'and', filters: all });
  return groups;
}

function sameAsTotal(stat, sources) {
  if (sources.length !== 1 || sources[0].value !== stat.value || stat.stat === 'pseudo_total_elemental_resistance') return null;
  return sources[0];
}

function labelOf(stat, sources) {
  const same = sameAsTotal(stat, sources);
  if (same) return labelOf(same, []);
  if (StatRules.totalNames[stat.stat] && stat.value != null) {
    return `${StatRules.totalNames[stat.stat]} ${Number(stat.value.toFixed(1))}`;
  }
  const enchant = stat.ids[0]?.startsWith('enchant.');
  let text = stat.text.replace(/\[(?:[^\|\]]*\|)?([^\]]*)\]/g, '$1');
  text = text.replace(/\(-?[\d.]+\s*[-–—]\s*-?[\d.]+\)/g, '');
  text = text.replace(/\s*[(（](?:\.{3}|…)[)）]/g, '');
  text = text.replace(/\s*[(（](implicit|enchant|crafted|fractured|desecrated|附魔)[)）]$|\s*[—–-]\s*(無法變動的值|Unscalable Value)$/g, '');
  if (stat.merged && stat.value != null) text += `（合計 ${Math.abs(Number(stat.value.toFixed(1)))}）`;
  if (enchant) return `${text}（附魔）`;
  return stat.implicit ? `${text}（固定）` : text;
}

function runeCondition(stat, selected) {
  return {
    id: stat.ids[0],
    label: labelOf(stat, []).replaceAll('\n', ' ') + '（符文）',
    selected,
    pinned: true,
    stat,
    bound: stat.value == null ? null : Math.round(stat.value * 100) / 100,
  };
}

function conditionOf(stat, on, sources, looseness) {
  return {
    id: stat.ids[0],
    label: labelOf(stat, sources[stat.stat] ?? []),
    selected: on,
    stat,
    bound: boundOf(stat, looseness),
    lowerIsBetter: StatRules.lowerIsBetter.has(stat.stat),
  };
}

export function shownBound(condition) {
  if (condition.input != null) return condition.input;
  if (condition.bound == null) return '';
  const flipped = condition.stat?.negated === true;
  const value = flipped ? -condition.bound : condition.bound;
  return Number.isInteger(value) ? String(value) : String(value);
}

export function parseBound(text) {
  const plain = text.normalize('NFKC').trim().replaceAll('−', '-');
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(plain)) return null;
  const value = Number(plain);
  return Math.abs(value) < 1e9 ? value : null;
}

export function editCondition(condition, text) {
  if (text === shownBound(condition)) return condition;
  condition.input = text;
  condition.selected = true;
  if (!text.trim()) condition.bound = null;
  else {
    const value = parseBound(text);
    if (value != null) condition.bound = condition.stat?.negated ? -value : value;
  }
  return condition;
}

export function conditionInvalid(condition) {
  if (condition.input == null || !condition.input.trim()) return false;
  return parseBound(condition.input) == null;
}

function rangeOf(condition) {
  if (condition.exact) return { min: condition.bound, max: condition.bound };
  return condition.lowerIsBetter ? { max: condition.bound } : { min: condition.bound };
}

function statFilters(condition) {
  return (condition.stat?.ids ?? []).map(id => {
    if (condition.bound == null) return { id };
    if (condition.exact) return { id, value: { min: condition.bound, max: condition.bound } };
    const maximum = condition.lowerIsBetter ?? ((condition.stat?.value ?? 0) < 0);
    return { id, value: maximum ? { max: condition.bound } : { min: condition.bound } };
  });
}

function requireConditions(conditions) {
  const groups = [];
  const all = [];
  for (const condition of conditions.filter(item => item.stat)) {
    const options = statFilters(condition);
    if (options.length === 1) all.push(...options);
    else groups.push({ type: 'count', value: { min: 1 }, filters: options });
  }
  if (all.length) groups.unshift({ type: 'and', filters: all });
  return groups;
}

export function uniqueConditions(item) {
  if (!item.unique || item.rarity !== 'unique') return [];
  const conditions = [];
  const category = item.itemClass ? categories[item.itemClass] ?? '' : '';
  const has = group => item.uniqueStats.some(stat => group.has(stat.stat));
  const props = item.properties;
  const limit = (key, value, label) => {
    const bound = Math.floor(value);
    const note = props.raisedQuality && props.physicalDPS + Object.values(props.defences).reduce((a, b) => a + b, 0) > 0
      ? '（以 20% 品質計）' : '';
    conditions.push({ id: key, label: `${label} ${bound}${note}`, selected: false, property: key, bound });
  };
  const dps = props.physicalDPS + props.elementalDPS;
  if (category.startsWith('weapon.') && dps > 0 && has(StatRules.weaponDamage)) {
    limit(props.elementalDPS === 0 ? 'pdps' : 'dps', dps, props.elementalDPS === 0 ? '物理 DPS' : 'DPS');
  }
  if (category.startsWith('armour.') && has(StatRules.armourDefence)) {
    for (const [key, label] of [['ar', '護甲'], ['ev', '閃避'], ['es', '能量護盾']]) {
      if (props.defences[key] != null) limit(key, props.defences[key], label);
    }
  }
  for (const stat of item.uniqueStats) {
    const shown = labelOf(stat, []).replaceAll('\n', ' ');
    conditions.push({
      id: stat.ids[0], label: shown, selected: false, stat,
      bound: stat.value == null ? null : Math.round(stat.value * 100) / 100,
      lowerIsBetter: StatRules.lowerIsBetter.has(stat.stat),
    });
  }
  conditions.push(...item.runes.map(stat => runeCondition(stat, false)));
  if (item.sockets > 0) conditions.push({ id: 'sockets', label: `插槽 ${item.sockets}`, selected: false, property: 'rune_sockets', bound: item.sockets });
  conditions.push({ id: 'corrupted', label: item.corrupted ? '已汙染' : '未汙染', selected: false, misc: { key: 'corrupted', value: item.corrupted } });
  return conditions;
}

function applyExtraFilters(chosen, filters) {
  const equipment = {};
  const map = {};
  const misc = {};
  for (const condition of chosen) {
    if (condition.property && condition.bound != null) equipment[condition.property] = rangeOf(condition);
    if (condition.map && condition.bound != null) map[condition.map] = rangeOf(condition);
    if (condition.misc) {
      if (condition.misc.value != null) misc[condition.misc.key] = { option: condition.misc.value ? 'true' : 'false' };
      else if (condition.bound != null) misc[condition.misc.key] = rangeOf(condition);
    }
  }
  if (Object.keys(equipment).length) filters.equipment_filters = { filters: equipment };
  if (Object.keys(map).length) filters.map_filters = { filters: map };
  if (Object.keys(misc).length) filters.misc_filters = { filters: misc };
}

function customUnique(item, name, chosen, conditions) {
  const query = named(name, item.base?.en);
  let groups = requireConditions(chosen);
  if (!groups.length) groups = [{ type: 'and', filters: [] }];
  query.stats = groups;
  const filters = {};
  applyExtraFilters(chosen, filters);
  if (Object.keys(filters).length) query.filters = filters;
  return { query, summary: `自選 ${chosen.length} 項條件全部符合`, conditions };
}

export function customSearch(item, conditions, looseness, slack = 0) {
  const chosen = conditions.filter(item => item.selected);
  if (chosen.some(conditionInvalid)) return null;
  if (item.unique) return chosen.length ? customUnique(item, item.unique.en, chosen, conditions) : null;
  const query = kind(item);
  if (!chosen.length || !query) return null;
  const loose = chosen.filter(item => !item.pinned && item.stat);
  const missing = Math.min(slack, Math.max(0, loose.length - 1));
  let groups = requireConditions(chosen.filter(item => missing === 0 || item.pinned));
  if (missing > 0) {
    groups.push({ type: 'count', value: { min: loose.length - missing }, filters: loose.flatMap(statFilters) });
  }
  if (!groups.length) groups = [{ type: 'and', filters: [] }];
  query.stats = groups;
  applyExtraFilters(chosen, query.filters);
  const scaled = !chosen.some(item => item.input != null) && chosen.some(item => !item.exact && !item.misc && item.bound != null);
  return {
    query,
    summary: `自選 ${chosen.length} 項條件` + (missing > 0 ? `中至少 ${chosen.length - missing} 項` : '全部符合') +
      (scaled ? `，數值達 ${Math.round(ratios[looseness] * 100)}%` : ''),
    conditions, slack: missing, looseness,
  };
}

const waystoneStats = [
  { key: 'map_bonus', label: '換界石掉落機率', short: '掉落機率', core: true },
  { key: 'map_iir', label: '物品稀有度', short: '物品稀有度', core: true },
  { key: 'map_packsize', label: '怪物群大小', short: '怪群', core: false },
  { key: 'map_rare_monsters', label: '怪物稀有度', short: '怪物稀有度', core: false },
  { key: 'map_magic_monsters', label: '怪物效能', short: '怪物效能', core: false },
];

function waystoneSearch(item, looseness = 0) {
  const query = kind(item);
  if (!query) return null;
  const ratio = ratios[looseness];
  const props = item.properties ?? {};
  const mapProps = props.map ?? {};
  const mapFilters = {};
  const conditions = [];
  const notes = [];

  const tier = mapProps.map_tier;
  if (tier != null && tier > 0) {
    mapFilters.map_tier = { min: tier, max: tier };
    conditions.push({
      id: 'map_tier',
      label: `換界石階級 ${tier}`,
      selected: true,
      pinned: true,
      map: 'map_tier',
      bound: tier,
      exact: true,
    });
    notes.push(`階級 ${tier}`);
  }

  let scaledSelected = 0;
  for (const entry of waystoneStats) {
    const value = mapProps[entry.key];
    if (value == null || value <= 0) continue;
    const bound = Math.max(1, Math.floor(value * ratio));
    const selected = looseness < loosest || entry.core;
    conditions.push({
      id: entry.key,
      label: `${entry.label} +${value}%`,
      selected,
      map: entry.key,
      bound,
    });
    if (selected) {
      mapFilters[entry.key] = { min: bound };
      notes.push(`${entry.short} ≥ ${bound}%`);
      scaledSelected++;
    }
  }

  if (!Object.keys(mapFilters).length) return null;

  if (mapProps.map_revives != null && mapProps.map_revives > 0) {
    conditions.push({
      id: 'map_revives',
      label: `可用的復活數 ${mapProps.map_revives}`,
      selected: false,
      map: 'map_revives',
      bound: mapProps.map_revives,
    });
  }
  if (props.areaLevel != null && props.areaLevel > 0) {
    conditions.push({
      id: 'area_level',
      label: `怪物等級 ${props.areaLevel}`,
      selected: false,
      misc: { key: 'area_level' },
      bound: props.areaLevel,
    });
  }
  conditions.push({
    id: 'corrupted',
    label: item.corrupted ? '已汙染' : '未汙染',
    selected: false,
    misc: { key: 'corrupted', value: item.corrupted },
  });

  const enchants = item.stats.filter(stat => stat.ids[0]?.startsWith('enchant.'));
  const others = item.stats.filter(stat => !stat.ids[0]?.startsWith('enchant.'));
  for (const stat of [...enchants, ...others]) {
    conditions.push(conditionOf(stat, false, {}, looseness));
  }

  query.stats = [{ type: 'and', filters: [] }];
  query.filters.map_filters = { filters: mapFilters };
  if (scaledSelected > 0) notes.push(`數值達 ${Math.round(ratio * 100)}%`);
  return {
    query,
    summary: (looseness > 0 ? '已放寬：' : '') + notes.join('，'),
    conditions,
    slack: 0,
    looseness,
  };
}

export function similarSearch(item, looseness = 0, allowSlack = true) {
  if (item.itemClass === 'Waystones') return waystoneSearch(item, looseness);
  if (!item.stats.length) return null;
  const category = item.itemClass ? categories[item.itemClass] : undefined;
  const gear = category ? category.startsWith('weapon.') || category.startsWith('armour.') || category.startsWith('accessory.') : false;
  const ratio = ratios[looseness];
  const query = kind(item);
  if (!query) return null;
  const filters = query.filters;

  let required = [];
  let optional = [];
  const equipment = {};
  const notes = [];
  const totals = [];
  const sources = {};

  if (gear) {
    const explicit = item.stats.filter(stat => !stat.implicit);
    const has = group => explicit.some(stat => group.has(stat.stat));
    const total = group => item.stats.reduce((sum, stat) => sum + (stat.value ?? 0) * (group[stat.stat] ?? 0), 0);
    const used = group => has(new Set(Object.keys(group)));
    const covered = new Set();
    const pseudo = (id, value, from) => {
      sources[`pseudo_${id}`] = item.stats.filter(stat => from.has(stat.stat));
      return {
        text: id, ids: [`pseudo.pseudo_${id}`], value,
        tier: explicit.filter(stat => from.has(stat.stat)).map(stat => stat.tier).filter(tier => tier != null).sort((a, b) => a - b)[0],
        get stat() { return StatRules.bare(this.ids[0]); },
      };
    };
    const limit = (key, value, label, on, room) => {
      const bound = Math.floor(value * room * ratio);
      totals.push({ id: key, label: `${label} ${Math.round(value)}`, selected: on, property: key, bound });
      if (!on) return;
      equipment[key] = { min: bound };
      notes.push(`${label} ≥ ${bound}`);
    };
    const props = item.properties;
    const dps = props.physicalDPS + props.elementalDPS;
    if (category.startsWith('weapon.') && dps > 0) {
      const on = has(StatRules.weaponDamage);
      if (on) for (const id of StatRules.weaponDamage) covered.add(id);
      if (props.elementalDPS === 0) limit('pdps', dps, '物理 DPS', on, 1);
      else {
        limit('dps', dps, 'DPS', on, 1);
        limit('edps', props.elementalDPS, '元素 DPS', on && props.elementalDPS / dps >= 0.4, 1);
      }
    }
    if (category.startsWith('armour.') && Object.keys(props.defences).length) {
      const on = has(StatRules.armourDefence);
      if (on) for (const id of StatRules.armourDefence) covered.add(id);
      for (const [key, label] of [['ar', '護甲'], ['ev', '閃避'], ['es', '能量護盾']]) {
        if (props.defences[key] != null) limit(key, props.defences[key], label, on, 0.95);
      }
    }
    if (used(StatRules.elementalResistance)) {
      const value = total(StatRules.elementalResistance);
      if (value > 0) {
        optional.push(pseudo('total_elemental_resistance', value, new Set(Object.keys(StatRules.elementalResistance))));
        for (const id of Object.keys(StatRules.elementalResistance)) covered.add(id);
      }
    }
    for (const [id, own, attribute] of [['total_life', '3299347043', StatRules.strength], ['total_mana', '1050105434', StatRules.intelligence]]) {
      if (!has(new Set([own]))) continue;
      const group = Object.fromEntries(attribute.map(stat => [stat, 2]));
      group[own] = 1;
      optional.push(pseudo(id, total(group), new Set([own])));
      covered.add(own);
    }
    for (const [id, own] of [['total_chaos_resistance', '2923486259'], ['increased_movement_speed', StatRules.movement]]) {
      if (!has(new Set([own]))) continue;
      const stat = pseudo(id, total({ [own]: 1 }), new Set([own]));
      if (own === StatRules.movement && item.itemClass === 'Boots') required.push(stat);
      else optional.push(stat);
      covered.add(own);
    }
    for (const stat of explicit) {
      if (covered.has(stat.stat)) continue;
      if (StatRules.skillLevels.has(stat.stat) || StatRules.spirit.has(stat.stat)) required.push(stat);
      else optional.push(stat);
    }
    const useful = optional.filter(stat => !StatRules.filler.has(stat.stat));
    if (useful.length + required.length + (Object.keys(equipment).length ? 1 : 0) >= 2) optional = useful;
    if (looseness === 0 && optional.length >= 2) {
      const best = optional.filter(stat => (stat.tier ?? 9) <= 2 && !StatRules.attributes.has(stat.stat))
        .sort((a, b) => (a.tier - b.tier) || ((a.ids[0].startsWith('pseudo.') ? 0 : 1) - (b.ids[0].startsWith('pseudo.') ? 0 : 1)))
        .slice(0, 2);
      required.push(...best);
      optional = optional.filter(stat => !best.includes(stat));
    }
    if (looseness === loosest && allowSlack) {
      optional = [...required, ...optional];
      required = [];
    }
  } else {
    const explicit = item.stats.filter(stat => !stat.implicit);
    optional = explicit.length ? explicit : item.stats;
  }
  if (!required.length && !optional.length && !Object.keys(equipment).length) return null;

  const runes = item.runes.map(stat => {
    const covered = StatRules.weaponDamage.has(stat.stat) || StatRules.armourDefence.has(stat.stat);
    return runeCondition(stat, gear && !covered && StatRules.boundRunes.has(stat.stat));
  });
  const keptRunes = runes.filter(item => item.selected);
  let groups = [...requireStats(allowSlack ? required : [...required, ...optional], looseness), ...requireConditions(keptRunes)];
  const count = optional.length;
  const anchored = required.length > 0 || Object.keys(equipment).length > 0;
  const strict = count >= 3 || (anchored && count === 2) ? count - 1 : count;
  const wider = Math.min(strict, Math.max(anchored ? 1 : 2, Math.round(count * 0.5)));
  const widest = Math.min(count, Math.max(1, Math.round(count * 0.4)));
  const needed = [strict, wider, widest][looseness];
  if (allowSlack && count > 0) {
    groups.push({ type: 'count', value: { min: needed }, filters: optional.flatMap(stat => stat.ids.map(id => filterOf(stat, id, looseness))) });
  }
  if (!groups.length) groups = [{ type: 'and', filters: [] }];
  query.stats = groups;
  if (Object.keys(equipment).length) filters.equipment_filters = { filters: equipment };
  query.filters = filters;

  const total = required.length + keptRunes.length + count;
  if (total > 0) notes.push(allowSlack ? `${total} 項條件中至少 ${total - count + needed} 項` : `${total} 項條件全部符合`);
  notes.push(`數值達 ${Math.round(ratio * 100)}%`);
  const used = [...required, ...optional];
  const shown = used.flatMap(stat => {
    const from = sources[stat.stat];
    if (!from) return [stat];
    const same = sameAsTotal(stat, from);
    return same ? [same] : [];
  });
  const skipped = item.stats.filter(stat => !shown.some(item => item.ids.join() === stat.ids.join()));
  const pinned = required.map(stat => ({ ...conditionOf(stat, true, sources, looseness), pinned: true }));
  return {
    query,
    summary: (looseness > 0 ? '已放寬：' : '') + notes.join('，'),
    conditions: [
      ...totals, ...keptRunes, ...pinned,
      ...optional.map(stat => conditionOf(stat, true, sources, looseness)),
      ...skipped.map(stat => conditionOf(stat, false, sources, looseness)),
      ...runes.filter(item => !item.selected),
    ],
    slack: count - needed,
    looseness,
  };
}

export { named };
