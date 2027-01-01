import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ItemDictionary } from './core.mjs';
import { PriceLookup } from './lookup.mjs';
import { customSearch, editCondition, loosest, similarSearch, uniqueConditions } from './trade.mjs';

const dictionary = new ItemDictionary(join(dirname(fileURLToPath(import.meta.url)), 'names.json'));
let failures = 0;
function check(label, condition) {
  console.log(condition ? `ok   ${label}` : `FAIL ${label}`);
  if (!condition) failures++;
}

const divine = dictionary.parse('物品種類: 可堆疊通貨\n稀有度: 通貨\n神聖石\n--------\n堆疊數量: 3 / 10\n--------\n隨機重置物品的數值');
check('currency', divine?.base?.en === 'Divine Orb' && divine.fromGame);

const goldrim = dictionary.parse('物品種類: 頭部\n稀有度: 傳奇\n金縷帽\n毛氈便帽\n--------\n閃避值: 60\n--------\n+35% 全部元素抗性');
check('unique name', goldrim?.unique?.en === 'Goldrim');
check('unique base', goldrim?.base?.en === 'Felt Cap');

const english = dictionary.parse('Item Class: Helmets\r\nRarity: Unique\r\nGoldrim\r\nFelt Cap\r\n--------\r\n');
check('English unique', english?.unique?.en === 'Goldrim');

const unidentified = dictionary.parse('物品種類: 頭部\n稀有度: 傳奇\n精良的 毛氈便帽\n--------\n未鑑定');
check('unidentified unique', unidentified?.unique == null && unidentified?.base?.en === 'Felt Cap');

const rare = dictionary.parse(`物品種類: 戒指
稀有度: 稀有
末日 之環
藍玉戒指
--------
物品等級: 80
--------
{ 前綴 "健壯的" (階級: 2) — 生命 }
+85(80-99) 最大生命
{ 後綴 "火龍的" (階級: 3) — 元素, 火焰, 抗性 }
+38(36-40)% 火焰抗性
+35% 冰冷抗性
增加 15% 找到的物品稀有度
`);
check('rare modifiers', rare?.stats.length === 4);
check('life id', rare?.stats[0]?.ids.includes('explicit.stat_3299347043') && rare?.stats[0]?.value === 85);
check('similar search builds', Boolean(similarSearch(rare)));

const englishRare = dictionary.parse(`Item Class: Rings
Rarity: Rare
Doom Loop
Sapphire Ring
--------
Item Level: 80
--------
{ Prefix "Robust" (Tier: 2) — Life }
+85(80-99) to maximum Life
{ Suffix "of the Drake" (Tier: 3) — Elemental, Fire, Resistance }
+38(36-40)% to Fire Resistance
+35% to Cold Resistance
15% increased Rarity of Items found
`);
check('English rare modifiers', englishRare?.stats.length === 4);
check('English life id', englishRare?.stats[0]?.ids.includes('explicit.stat_3299347043') && englishRare?.stats[0]?.value === 85);
check('English similar search builds', Boolean(similarSearch(englishRare)));

check('ordinary clipboard text', dictionary.parse('https://example.com/some/link') == null);
check('chat text', dictionary.parse('你好，今天一起打王嗎') == null);
check('Chinese search', dictionary.search('神聖').some(name => name.en === 'Divine Orb'));
check('typed name is not game text', dictionary.parse('神聖石')?.fromGame === false);

// Non-Waystone rare still skips enchant
const ringWithEnchant = dictionary.parse(`物品種類: 戒指
稀有度: 稀有
測試之環
藍玉戒指
--------
物品等級: 80
--------
區域中玩家的譫妄為 40% (enchant)
--------
+85 最大生命
`);
check('non-waystone skips enchant', ringWithEnchant?.stats.length === 1 && !ringWithEnchant.stats.some(s => s.ids[0].startsWith('enchant.')));

// Chinese T15 Rare Waystone with all 7 properties, Delirium enchant, explicit mod, Corrupted
const zhWaystone = dictionary.parse(`物品種類: 換界石
稀有度: 稀有
恐怖 荒原
換界石（階級 15）
--------
換界石階級: 15
怪物等級: 79
可用的復活數: 1
換界石掉落機率: +135% (augmented)
物品稀有度: +64% (augmented)
怪物群大小: +28% (augmented)
怪物稀有度: +40% (augmented)
怪物效能: +20% (augmented)
--------
物品等級: 80
--------
區域中玩家的譫妄為 40% (enchant)
--------
增加 25% 地圖內找到的物品稀有度
--------
已汙染
`);
check('zh waystone class & base', zhWaystone?.itemClass === 'Waystones' && zhWaystone.base?.en === 'Waystone (Tier 15)');
check('zh waystone tier & map props',
  zhWaystone?.properties.map.map_tier === 15 &&
  zhWaystone.properties.map.map_bonus === 135 &&
  zhWaystone.properties.map.map_iir === 64 &&
  zhWaystone.properties.map.map_packsize === 28 &&
  zhWaystone.properties.map.map_rare_monsters === 40 &&
  zhWaystone.properties.map.map_magic_monsters === 20 &&
  zhWaystone.properties.map.map_revives === 1 &&
  zhWaystone.properties.areaLevel === 79 &&
  zhWaystone.corrupted === true);
check('zh waystone keeps enchant', zhWaystone?.stats.some(s => s.ids.includes('enchant.stat_1715784068') && s.value === 40));

const ws0 = similarSearch(zhWaystone, 0);
const ws1 = similarSearch(zhWaystone, 1);
const ws2 = similarSearch(zhWaystone, loosest);
check('waystone L0 map_filters & category',
  ws0?.slack === 0 &&
  ws0.query.filters.type_filters.filters.category.option === 'map.waystone' &&
  ws0.query.filters.map_filters.filters.map_tier.min === 15 &&
  ws0.query.filters.map_filters.filters.map_tier.max === 15 &&
  ws0.query.filters.map_filters.filters.map_bonus.min === Math.floor(135 * 0.9) &&
  ws0.query.filters.map_filters.filters.map_iir.min === Math.floor(64 * 0.9) &&
  ws0.query.filters.map_filters.filters.map_packsize.min === Math.floor(28 * 0.9) &&
  ws0.query.filters.map_filters.filters.map_rare_monsters.min === Math.floor(40 * 0.9) &&
  ws0.query.filters.map_filters.filters.map_magic_monsters.min === Math.floor(20 * 0.9) &&
  ws0.query.filters.map_filters.filters.map_revives === undefined &&
  ws0.query.filters.misc_filters === undefined);
const tierCond = ws0?.conditions.find(c => c.id === 'map_tier');
check('waystone map_tier condition pinned & exact', Boolean(tierCond?.selected && tierCond?.pinned && tierCond?.exact && tierCond?.bound === 15));
check('waystone optional conditions unchecked by default',
  ws0?.conditions.find(c => c.id === 'map_revives')?.selected === false &&
  ws0?.conditions.find(c => c.id === 'area_level')?.selected === false &&
  ws0?.conditions.find(c => c.id === 'corrupted')?.selected === false &&
  ws0?.conditions.find(c => c.id === 'enchant.stat_1715784068')?.selected === false &&
  ws0?.conditions.find(c => c.id === 'enchant.stat_1715784068')?.label.includes('（附魔）'));
check('waystone L1 85% bounds',
  ws1?.query.filters.map_filters.filters.map_bonus.min === Math.floor(135 * 0.85) &&
  ws1?.query.filters.map_filters.filters.map_packsize.min === Math.floor(28 * 0.85));
check('waystone L2 keeps core (tier + bonus + iir) at 80%',
  ws2?.query.filters.map_filters.filters.map_tier.min === 15 &&
  ws2?.query.filters.map_filters.filters.map_tier.max === 15 &&
  ws2?.query.filters.map_filters.filters.map_bonus.min === Math.floor(135 * 0.8) &&
  ws2?.query.filters.map_filters.filters.map_iir.min === Math.floor(64 * 0.8) &&
  ws2?.query.filters.map_filters.filters.map_packsize === undefined &&
  ws2?.query.filters.map_filters.filters.map_rare_monsters === undefined &&
  ws2?.query.filters.map_filters.filters.map_magic_monsters === undefined);

// Custom search on Waystone: exact tier edit + map_revives + area_level + corrupted + enchant
const editedConditions = structuredClone(ws0.conditions);
editCondition(editedConditions.find(c => c.id === 'map_tier'), '16');
editedConditions.find(c => c.id === 'map_revives').selected = true;
editedConditions.find(c => c.id === 'area_level').selected = true;
editedConditions.find(c => c.id === 'corrupted').selected = true;
editedConditions.find(c => c.id === 'enchant.stat_1715784068').selected = true;
const customWs = customSearch(zhWaystone, editedConditions, 0, 0);
check('waystone customSearch map_filters + misc_filters + enchant',
  customWs?.query.filters.map_filters.filters.map_tier.min === 16 &&
  customWs?.query.filters.map_filters.filters.map_tier.max === 16 &&
  customWs?.query.filters.map_filters.filters.map_revives.min === 1 &&
  customWs?.query.filters.misc_filters.filters.area_level.min === 79 &&
  customWs?.query.filters.misc_filters.filters.corrupted.option === 'true' &&
  customWs?.query.stats.some(g => g.filters.some(f => f.id === 'enchant.stat_1715784068')));

// English Waystone with advanced { Enchant Modifier } & alternate labels
const enWaystone = dictionary.parse(`Item Class: Waystones
Rarity: Rare
Blighted Wastes
Waystone (Tier 15)
--------
Waystone Tier: 14
Area Level: 80
Revives Available: 2
Waystone Drop Chance: +120% (augmented)
Item Rarity: +50% (augmented)
Pack Size: +30% (augmented)
Monster Rarity: +35% (augmented)
Monster Effectiveness: +15% (augmented)
--------
Item Level: 81
--------
{ Enchant Modifier }
Players in Area are 30% Delirious
`);
check('en waystone prioritizes Waystone (Tier N) over tier line',
  enWaystone?.properties.map.map_tier === 15 &&
  enWaystone.properties.map.map_bonus === 120 &&
  enWaystone.properties.map.map_packsize === 30 &&
  enWaystone.properties.map.map_magic_monsters === 15 &&
  enWaystone.properties.map.map_revives === 2 &&
  enWaystone.properties.areaLevel === 80);
check('en waystone advanced { Enchant Modifier } kept',
  enWaystone?.stats.some(s => s.ids.includes('enchant.stat_1715784068') && s.value === 30));

// Alternate zh labels (怪群大小 / 怪物效用 / 區域等級) & fallback tier line without Waystone (Tier N)
const altZhWaystone = dictionary.parse(`物品種類: 換界石
稀有度: 魔法
測試換界石
--------
換界石階級: 12
區域等級: 76
可用的復活數: 0
怪群大小: +18% (augmented)
怪物效用: +12% (augmented)
`);
check('alt zh labels & fallback tier line & empty stats allowed',
  altZhWaystone?.properties.map.map_tier === 12 &&
  altZhWaystone.properties.map.map_packsize === 18 &&
  altZhWaystone.properties.map.map_magic_monsters === 12 &&
  altZhWaystone.properties.areaLevel === 76 &&
  altZhWaystone.stats.length === 0);
const altWsSearch = similarSearch(altZhWaystone, 0);
check('magic waystone with empty stats searches & skips revives=0',
  altWsSearch?.query.filters.type_filters.filters.rarity.option === 'magic' &&
  altWsSearch?.query.filters.map_filters.filters.map_tier.min === 12 &&
  altWsSearch?.query.filters.map_filters.filters.map_tier.max === 12 &&
  !altWsSearch?.conditions.some(c => c.id === 'map_revives'));

// PriceLookup title & empty-stats magic waystone handling (offline mock)
const mockLookup = new PriceLookup(join(dirname(fileURLToPath(import.meta.url)), 'names.json'));
mockLookup.client.loadPrices = async () => {};
mockLookup.client.trade = async () => ({
  listings: [
    { id: '1', amount: 5, currency: 'exalted', indexed: Date.now() },
    { id: '2', amount: 6, currency: 'exalted', indexed: Date.now() },
    { id: '3', amount: 7, currency: 'exalted', indexed: Date.now() },
  ],
  total: 3,
  page: 'https://example.com/trade',
});
mockLookup.client.rates = { divine: 1, exalted: 0.01 };
const wsView = await mockLookup.show(altZhWaystone);
check('waystone lookup listTitle is 類似換界石最低價', wsView.listTitle === '類似換界石最低價' && wsView.rows.length === 3);

// Unique jewel option stats: Pale Sovereign's Demand (advanced & plain clipboard)
const paleAdvanced = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
蒼白君主的號令
鑽石
--------
物品等級: 81
--------
{ 傳奇詞綴 }
賦予低階凋零親和(...) — 無法變動的值
{ 傳奇詞綴 }
賦予中階制服親和(...) — 無法變動的值
--------
置入天賦樹中配置好的珠寶插槽中。在珠寶插槽上點擊右鍵可以移除。
`);
check('pale sovereign advanced option stats kept with null value',
  paleAdvanced?.unique?.en === "Pale Sovereign's Demand" &&
  paleAdvanced.itemClass === 'Jewels' &&
  paleAdvanced.uniqueStats.length === 2 &&
  paleAdvanced.uniqueStats[0].ids.join() === 'explicit.stat_1867001943|18' &&
  paleAdvanced.uniqueStats[0].value === null &&
  paleAdvanced.uniqueStats[1].ids.join() === 'explicit.stat_3850797892|13' &&
  paleAdvanced.uniqueStats[1].value === null);

const paleConds = uniqueConditions(paleAdvanced);
const paleWasting = paleConds.find(c => c.id === 'explicit.stat_1867001943|18');
const paleSubdual = paleConds.find(c => c.id === 'explicit.stat_3850797892|13');
check('pale sovereign conditions strip (...) & null bound',
  paleWasting?.label === '賦予低階凋零親和' && paleWasting.bound === null &&
  paleSubdual?.label === '賦予中階制服親和' && paleSubdual.bound === null);

const paleSelected = structuredClone(paleConds);
paleSelected.find(c => c.id === 'explicit.stat_1867001943|18').selected = true;
paleSelected.find(c => c.id === 'explicit.stat_3850797892|13').selected = true;
const paleQuery = customSearch(paleAdvanced, paleSelected, 0, 0);
const paleFilters = paleQuery?.query.stats[0]?.filters ?? [];
check('pale sovereign customSearch sends bare id without value',
  paleFilters.length === 2 &&
  paleFilters[0].id === 'explicit.stat_1867001943|18' && !('value' in paleFilters[0]) &&
  paleFilters[1].id === 'explicit.stat_3850797892|13' && !('value' in paleFilters[1]));

const palePlain = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
蒼白君主的號令
鑽石
--------
物品等級: 81
--------
賦予低階凋零親和(...)
賦予中階制服親和(...)
--------
置入天賦樹中配置好的珠寶插槽中。在珠寶插槽上點擊右鍵可以移除。
`);
check('pale sovereign plain clipboard option stats kept with null value',
  palePlain?.uniqueStats.length === 2 &&
  palePlain.uniqueStats[0].ids.join() === 'explicit.stat_1867001943|18' &&
  palePlain.uniqueStats[0].value === null &&
  palePlain.uniqueStats[1].ids.join() === 'explicit.stat_3850797892|13' &&
  palePlain.uniqueStats[1].value === null);

// Floating option stat: Prism of Belief keeps numeric value & bound
const prism = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
信仰棱鏡
鑽石
--------
物品等級: 82
--------
{ 傳奇詞綴 }
全部烈炎風暴技能 +2(1-3) 等級
`);
const prismConds = uniqueConditions(prism);
const prismStat = prismConds.find(c => c.id === 'explicit.stat_448592698|29');
const prismSelected = structuredClone(prismConds);
prismSelected.find(c => c.id === 'explicit.stat_448592698|29').selected = true;
const prismSearch = customSearch(prism, prismSelected, 0, 0);
check('prism of belief keeps floating value & min filter',
  prism?.uniqueStats.length === 1 &&
  prism.uniqueStats[0].ids.join() === 'explicit.stat_448592698|29' &&
  prism.uniqueStats[0].value === 2 &&
  prismStat?.bound === 2 &&
  prismSearch?.query.stats[0]?.filters[0]?.value?.min === 2);

// Keystone disambiguation: Flesh Crucible (Jewels) vs The Flame of Hope (Bows)
const fleshCrucible = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
血肉坩堝
鑽石
--------
物品等級: 80
--------
{ 傳奇詞綴 }
火之化身(...) — 無法變動的值
`);
check('flesh crucible resolves jewel keystone stat_3831171903|4',
  fleshCrucible?.uniqueStats.length === 1 &&
  fleshCrucible.uniqueStats[0].ids.join() === 'explicit.stat_3831171903|4' &&
  fleshCrucible.uniqueStats[0].value === null &&
  uniqueConditions(fleshCrucible).find(c => c.id === 'explicit.stat_3831171903|4')?.label === '火之化身');

const flameOfHope = dictionary.parse(`物品種類: 弓
稀有度: 傳奇
希望之火
部落弓
--------
物品等級: 80
--------
{ 傳奇詞綴 }
火之化身
`);
const bowKeystone = dictionary.matchStat('火之化身', false, 'Bows', 'explicit.');
check('flame of hope (non-jewel) keeps fixed stat_346029096 and skips fixed unique stat',
  bowKeystone?.ids.join() === 'explicit.stat_346029096' &&
  !flameOfHope?.uniqueStats.some(s => s.ids.some(id => id.includes('3831171903'))));

// Mid-line (...) and （…） stripping: From Nothing
const fromNothing = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
從無到有
鑽石
--------
物品等級: 82
--------
{ 傳奇詞綴 }
範圍凋零衰解(...)內的天賦可以在沒有連結你的天賦樹下被配置 — 無法變動的值
`);
const fromNothingFull = dictionary.parse(`物品種類: 珠寶
稀有度: 傳奇
從無到有
鑽石
--------
物品等級: 82
--------
範圍凋零衰解（…）內的天賦可以在沒有連結你的天賦樹下被配置
`);
check('mid-line (...) & （…） stripped in matching and label',
  fromNothing?.uniqueStats.length === 1 &&
  fromNothing.uniqueStats[0].ids.join() === 'explicit.stat_2422708892|59451' &&
  fromNothing.uniqueStats[0].value === null &&
  uniqueConditions(fromNothing).find(c => c.id === 'explicit.stat_2422708892|59451')?.label === '範圍凋零衰解內的天賦可以在沒有連結你的天賦樹下被配置' &&
  fromNothingFull?.uniqueStats[0]?.ids.join() === 'explicit.stat_2422708892|59451' &&
  uniqueConditions(fromNothingFull).find(c => c.id === 'explicit.stat_2422708892|59451')?.label === '範圍凋零衰解內的天賦可以在沒有連結你的天賦樹下被配置');

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
