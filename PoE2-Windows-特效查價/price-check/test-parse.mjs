import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ItemDictionary } from './core.mjs';
import { similarSearch } from './trade.mjs';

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

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
