#!/usr/bin/env node
// Windows visual-effect tool for Path of Exile 2. Does not change language files.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { customEffectOptions, parseCustomEffects } from './lib/custom-effects.mjs';
import { findInstalls, inspectFolder, launchGame } from './lib/game.mjs';
import { applyStandalone, applySteam } from './lib/install.mjs';

function help() {
  console.log(`PoE 2 Windows 特效優化
只減少指定特效，不改語言，也不改 Steam 程式庫。

--check                 只檢查，不寫入
--optimize-effects      套用基本特效優化
--custom-effects LIST   套用自訂特效，以逗號分隔：${Object.keys(customEffectOptions).join(',')}
--restore               還原套用前的遊戲檔
--restore --launch      還原成原版特效後開啟遊戲
--launch                完成後開啟遊戲
--game-dir PATH         指定遊戲資料夾
--edition standalone|steam
--detect                列出找到的遊戲資料夾`);
}

function main(args) {
  let folder;
  let edition;
  let mode = 'apply';
  let launch = false;
  let optimizeEffects = false;
  let customEffects = null;
  let detect = false;

  for (let i = 0; i < args.length; i++) {
    const argument = args[i];
    if (argument === '--help' || argument === '-h') return help();
    if (argument === '--check') mode = 'check';
    else if (argument === '--restore') mode = 'restore';
    else if (argument === '--launch') launch = true;
    else if (argument === '--detect') detect = true;
    else if (argument === '--optimize-effects') optimizeEffects = true;
    else if (argument === '--custom-effects') {
      if (customEffects) throw new Error('--custom-effects 只能指定一次');
      customEffects = parseCustomEffects(args[++i]);
    } else if (argument === '--game-dir' && args[i + 1]) folder = resolve(args[++i]);
    else if (argument === '--edition' && ['standalone', 'steam'].includes(args[i + 1])) edition = args[++i];
    else throw new Error(`無法識別的參數 ${argument}，請使用 --help 查看用法`);
  }

  if (detect) {
    const found = findInstalls();
    if (found.length === 0) console.log('沒有在預設位置找到 Path of Exile 2。');
    for (const item of found) console.log(`${item.edition}\t${item.path}`);
    return;
  }

  if (optimizeEffects && mode === 'restore') throw new Error('--restore 不能與 --optimize-effects 同時使用');
  if (customEffects && mode === 'restore') throw new Error('--restore 不能與 --custom-effects 同時使用');
  if (customEffects && optimizeEffects) throw new Error('--custom-effects 不能與 --optimize-effects 同時使用');
  if (mode !== 'restore' && !optimizeEffects && !customEffects) optimizeEffects = true;
  if (mode !== 'check' && process.platform !== 'win32') {
    throw new Error('套用與還原只能在 Windows 上執行。這台電腦只能做 --check。');
  }

  let chosen;
  if (folder) {
    chosen = inspectFolder(folder);
    if (!chosen) throw new Error(`這個資料夾不是完整的 PoE 2：${folder}`);
    if (edition && chosen.edition !== edition) throw new Error(`這個資料夾不是${edition === 'steam' ? 'Steam' : '官網'}版`);
  } else {
    const found = findInstalls().filter(item => !edition || item.edition === edition);
    if (found.length === 0) throw new Error('找不到 Path of Exile 2。請用 --game-dir 指定遊戲資料夾。');
    if (found.length > 1) throw new Error(`找到多個安裝，請用 --game-dir 指定：${found.map(item => item.path).join('、')}`);
    chosen = found[0];
  }

  const directory = realpathSync(chosen.path);
  console.log(`${chosen.edition === 'steam' ? 'Steam 版' : '官網版'}：${directory}`);
  const options = { mode, launch, optimizeEffects, customEffects };
  if (chosen.edition === 'steam') applySteam(directory, options);
  else applyStandalone(directory, options);
  if (mode === 'check' && launch) launchGame(directory, chosen.edition);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`特效工具已停止。${error.message}`);
  process.exitCode = 1;
}
