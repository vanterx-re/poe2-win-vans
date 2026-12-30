// Apply and restore visual-effect changes on the Windows official client and Steam client.
import { createHash, randomBytes } from 'node:crypto';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync,
  rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fingerprintArchive, loadIndex, withArchive, writeStagedRecords } from './archive.mjs';
import { steamPatchFolder } from './loose.mjs';
import { planEffects, reportEffects, verifyEffectContents } from './plan.mjs';
import { effectsVersion } from './effects.mjs';
import { customEffectsVersion } from './custom-effects.mjs';
import {
  assertGameClosed, launchGame, readBuild, steamIdleProblem, steamManifest,
} from './game.mjs';

const backupFolder = '.poe2-win-effects';
const sha256 = data => createHash('sha256').update(data).digest('hex');

function sha256File(path) {
  return sha256(readFileSync(path));
}

function info(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function settingsOf(optimizeEffects, customEffects) {
  return {
    ...(optimizeEffects ? { effectsOptimization: effectsVersion } : {}),
    ...(customEffects ? { customEffects: { version: customEffectsVersion, options: customEffects } } : {}),
  };
}

function sameSettings(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function labelOf(settings) {
  if (settings?.customEffects) return '自訂特效優化';
  if (settings?.effectsOptimization) return '特效優化';
  return '原版特效';
}

function replaceFile(temporary, destination) {
  const displaced = `${destination}.poe2-displaced-${randomBytes(4).toString('hex')}`;
  renameSync(destination, displaced);
  try {
    renameSync(temporary, destination);
  } catch (error) {
    try { renameSync(displaced, destination); } catch { /* keep the displaced file for recovery */ }
    throw error;
  }
  unlinkSync(displaced);
}

function copyVerified(source, destination) {
  copyFileSync(source, destination);
  if (sha256File(source) !== sha256File(destination)) throw new Error(`複製後校驗不符：${destination}`);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function indexPatchNames(bundles, index) {
  return withArchive({ bundles, index }, () => loadIndex().bundles
    .map(bundle => bundle.name)
    .filter(name => /(?:^|\/)patch-[0-9a-f]{16}$/i.test(name)));
}

function foreignPatchProblem(bundles, index) {
  const names = indexPatchNames(bundles, index);
  const foreign = names.filter(name => !name.toLowerCase().startsWith(`${steamPatchFolder.toLowerCase()}/`));
  if (!foreign.length) return undefined;
  return '目前的 Steam 索引含有其他工具加入的資源包。請先用該工具還原，或在 Steam 驗證遊戲檔案的完整性後再套用特效。';
}

function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
}

function guardWrite(directory, edition, build) {
  assertGameClosed();
  if (edition === 'steam') {
    const problem = steamIdleProblem(directory);
    if (problem) throw new Error(problem);
  }
  if (readBuild(directory, edition) !== build) throw new Error('處理期間 PoE 2 的版本有變動，請更新完再執行');
}

export function applyStandalone(directory, { mode, launch, optimizeEffects, customEffects }) {
  const active = join(directory, 'Content.ggpk');
  if (!existsSync(active)) throw new Error(`找不到官網版 Content.ggpk：${directory}`);
  const build = readBuild(directory, 'standalone');
  const statePath = join(directory, backupFolder, 'state.json');
  const backupPath = join(directory, backupFolder, `Content.ggpk.${build}`);

  if (mode === 'check') {
    console.log(`正在檢查官網版 PoE 2 ${build}。`);
    const current = info(statePath) ? readJson(statePath) : undefined;
    if (current?.patched && sha256File(active) === current.patched) {
      console.log(`目前已套用：${labelOf(current.settings)}`);
    } else {
      console.log('目前是原版遊戲檔。');
    }
    const plan = planEffects(active, { optimizeEffects, customEffects });
    reportEffects(plan, { optimizeEffects, customEffects, mode });
    return;
  }

  guardWrite(directory, 'standalone', build);
  mkdirSync(join(directory, backupFolder), { recursive: true });
  let state = info(statePath) ? readJson(statePath) : undefined;
  const live = sha256File(active);

  if (state && state.build !== build) {
    console.log(`遊戲已從 ${state.build} 更新為 ${build}，舊備份不再使用。`);
    state = undefined;
  }

  const restoreOriginal = () => {
    if (!state?.original || !existsSync(backupPath) || sha256File(backupPath) !== state.original) {
      throw new Error('找不到可驗證的原始 GGPK 備份。請用官方啟動器修復遊戲檔。');
    }
    if (live === state.original) {
      console.log(`目前已是原版遊戲檔（PoE 2 ${build}）。`);
      return;
    }
    if (state.patched && live !== state.patched) {
      throw new Error('目前 GGPK 既不是備份的原版，也不是本工具寫入的特效檔。請用官方啟動器修復遊戲檔。');
    }
    copyVerified(backupPath, active + '.poe2-restore');
    replaceFile(active + '.poe2-restore', active);
    console.log(`已還原套用前的遊戲檔（PoE 2 ${build}）。`);
  };

  if (mode === 'restore') {
    restoreOriginal();
    if (launch) launchGame(directory, 'standalone');
    return;
  }

  const wanted = settingsOf(optimizeEffects, customEffects);
  if (state?.patched && live === state.patched && sameSettings(state.settings, wanted)) {
    console.log(`目前已是這個版本的${labelOf(wanted)}。`);
    if (launch) launchGame(directory, 'standalone');
    return;
  }

  if (state?.patched && live === state.patched) {
    console.log(`將從「${labelOf(state.settings)}」切換為「${labelOf(wanted)}」，並從原始檔重新套用。`);
    restoreOriginal();
  } else if (state?.original && live !== state.original) {
    throw new Error('目前 GGPK 與備份不符。請先還原，或用官方啟動器修復遊戲檔。');
  }

  const originalDigest = sha256File(active);
  if (!existsSync(backupPath) || sha256File(backupPath) !== originalDigest) {
    console.log('正在備份原始 Content.ggpk。官網版檔案很大，這一步需要足夠磁碟空間。');
    copyVerified(active, backupPath);
  }

  const source = fingerprintArchive(active);
  console.log(`正在檢查官網版 PoE 2 ${build} 的特效檔。`);
  const plan = planEffects(active, { prepareChanges: true, optimizeEffects, customEffects });
  reportEffects(plan, { optimizeEffects, customEffects, mode: 'apply' });
  if (plan.changes.length === 0) throw new Error('沒有可寫入的特效變更。');

  const staged = join(directory, backupFolder, 'Content.ggpk.staged');
  if (existsSync(staged)) unlinkSync(staged);
  copyFileSync(active, staged);
  writeStagedRecords(staged, source, plan.changes);
  console.log('重新讀取工作副本，核對特效資源。');
  verifyEffectContents(staged, plan.effectContents);
  const verified = planEffects(staged, { optimizeEffects, customEffects });
  if (verified.digest === plan.digest) throw new Error('工作副本的讀回驗證失敗');

  guardWrite(directory, 'standalone', build);
  if (sha256File(active) !== originalDigest) throw new Error('換檔前 GGPK 已變動，已停止。');
  replaceFile(staged, active);
  writeJson(statePath, {
    format: 'win-standalone-1',
    build,
    original: originalDigest,
    patched: sha256File(active),
    settings: wanted,
  });
  console.log(`特效已套用（${labelOf(wanted)}）。原始檔備份在 ${backupPath}`);
  if (launch) launchGame(directory, 'standalone');
}

export function applySteam(directory, { mode, launch, optimizeEffects, customEffects }) {
  const bundles = join(directory, 'Bundles2');
  const index = join(bundles, '_.index.bin');
  if (!existsSync(index)) throw new Error(`找不到 Steam 版索引：${index}`);
  const build = readBuild(directory, 'steam');
  const backup = join(directory, backupFolder);
  const statePath = join(backup, 'state.json');
  const patches = join(bundles, steamPatchFolder);
  const manifest = steamManifest(directory);

  const liveDigest = () => sha256File(index);

  if (mode === 'check') {
    const problem = steamIdleProblem(directory);
    if (problem) console.warn(`[注意] ${problem}`);
    console.log(`正在檢查 Steam 版 PoE 2 ${build}。`);
    const state = info(statePath) ? readJson(statePath) : undefined;
    const foreign = foreignPatchProblem(bundles, index);
    if (state?.patches?.some(patch => patch.digest === liveDigest())) {
      const patch = state.patches.find(item => item.digest === liveDigest());
      console.log(`目前已套用：${labelOf(patch.settings)}`);
    } else if (foreign) {
      console.log(foreign);
    } else {
      console.log('目前是原版 Steam 索引。');
    }
    const plan = planEffects({ bundles, index }, { optimizeEffects, customEffects });
    reportEffects(plan, { optimizeEffects, customEffects, mode });
    return;
  }

  guardWrite(directory, 'steam', build);
  const foreign = foreignPatchProblem(bundles, index);
  if (foreign) throw new Error(foreign);
  mkdirSync(backup, { recursive: true });
  let state = info(statePath) ? readJson(statePath) : undefined;
  const live = liveDigest();

  if (state && (state.build !== build || (manifest && state.steamBuild !== manifest.buildId))) {
    const ours = state.patches?.some(patch => patch.digest === live);
    if (ours) {
      throw new Error('Steam 更新後，遊戲索引仍是舊版的特效檔。請在 Steam 驗證遊戲檔案的完整性後再試。');
    }
    console.log(`Steam 已將 Path of Exile 2 更新為 ${build}，舊備份不再使用。`);
    state = undefined;
  }

  const originalPath = digest => join(backup, `original-${digest}.bin`);
  const patchedPath = digest => join(backup, `patched-${digest}.bin`);
  const bundlePath = digest => join(backup, `bundle-${digest}.bin`);

  const installIndex = (data, digest) => {
    const temporary = join(bundles, `.poe2-win-tmp-${randomBytes(6).toString('hex')}`);
    writeFileSync(temporary, data);
    if (sha256File(temporary) !== digest) {
      unlinkSync(temporary);
      throw new Error('暫存索引檔校驗不符');
    }
    guardWrite(directory, 'steam', build);
    if (liveDigest() !== live) {
      unlinkSync(temporary);
      throw new Error('處理期間 Steam 索引檔有變動，已停止。');
    }
    replaceFile(temporary, index);
    if (liveDigest() !== digest) throw new Error('寫入索引檔後校驗不符');
  };

  if (mode === 'restore') {
    if (state?.original && live !== state.original) {
      const known = state.patches?.some(patch => patch.digest === live);
      if (!known) throw new Error('目前索引不是本工具寫入的特效檔。請在 Steam 驗證遊戲檔案的完整性。');
      const saved = originalPath(state.original);
      if (sha256File(saved) !== state.original) throw new Error('原始索引備份遺失或損毀。請在 Steam 驗證遊戲檔案。');
      installIndex(readFileSync(saved), state.original);
      console.log(`已還原套用前的 Steam 版索引（PoE 2 ${build}）。`);
    } else {
      console.log(`目前已是原版 Steam 遊戲檔（PoE 2 ${build}）。`);
    }
    if (existsSync(patches)) {
      for (const name of readdirSync(patches)) {
        if (/^patch-[0-9a-f]{16}\.bundle\.bin$/.test(name)) unlinkSync(join(patches, name));
      }
      try { rmdirSync(patches); } catch { /* folder may hold unrelated files */ }
    }
    if (launch) launchGame(directory, 'steam');
    return;
  }

  const wanted = settingsOf(optimizeEffects, customEffects);
  const currentPatch = state?.patches?.find(patch => patch.digest === live);
  if (currentPatch && sameSettings(currentPatch.settings, wanted)) {
    console.log(`目前已是這個版本的${labelOf(wanted)}。`);
    if (launch) launchGame(directory, 'steam');
    return;
  }

  const sourceIndex = currentPatch ? originalPath(state.original) : index;
  if (currentPatch && sha256File(sourceIndex) !== state.original) {
    throw new Error('原始索引備份遺失或損毀。請在 Steam 驗證遊戲檔案。');
  }
  const originalDigest = currentPatch ? state.original : live;
  console.log(`正在檢查 Steam 版 PoE 2 ${build} 的特效檔。`);
  const plan = planEffects({ bundles, index: sourceIndex }, { prepareChanges: true, optimizeEffects, customEffects });
  reportEffects(plan, { optimizeEffects, customEffects, mode: 'apply' });
  const built = plan.steamPatch;
  if (!built) throw new Error('沒有可寫入的特效變更。');

  writeFileSync(patchedPath(built.digest), built.index);
  const overrides = new Map();
  if (built.patch) {
    writeFileSync(bundlePath(built.patch.digest), built.patch.bytes);
    overrides.set(built.patch.name, bundlePath(built.patch.digest));
  }
  console.log('重新讀取新版索引，核對特效資源。');
  const staged = { bundles, index: patchedPath(built.digest), overrides };
  verifyEffectContents(staged, plan.effectContents);

  if (!existsSync(originalPath(originalDigest))) {
    writeFileSync(originalPath(originalDigest), readFileSync(currentPatch ? sourceIndex : index));
  }
  if (built.patch) {
    mkdirSync(patches, { recursive: true });
    const destination = join(bundles, ...built.patch.name.split('/')) + '.bundle.bin';
    writeFileSync(destination, built.patch.bytes);
    if (sha256File(destination) !== built.patch.digest) throw new Error('寫入特效資源包後校驗不符');
  }
  const patch = {
    digest: built.digest,
    settings: wanted,
    bundle: built.patch ? { name: built.patch.name, digest: built.patch.digest } : null,
  };
  writeJson(statePath, {
    format: 'win-steam-1',
    build,
    steamBuild: manifest?.buildId || '',
    original: originalDigest,
    patches: [patch],
  });
  installIndex(built.index, built.digest);
  if (existsSync(patches)) {
    for (const name of readdirSync(patches)) {
      const keep = built.patch && `${steamPatchFolder}/${name}` === `${built.patch.name}.bundle.bin`;
      if (/^patch-[0-9a-f]{16}\.bundle\.bin$/.test(name) && !keep) unlinkSync(join(patches, name));
    }
  }
  console.log(`特效已套用（${labelOf(wanted)}）。原始索引備份在 ${backup}`);
  console.log('原始資源包沒有更動。查價器也不會改動 Steam 程式庫檔案。');
  if (launch) launchGame(directory, 'steam');
}

export { backupFolder, labelOf };
