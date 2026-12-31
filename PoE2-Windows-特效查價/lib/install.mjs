// Apply and restore visual-effect changes on the Windows official client and Steam client.
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync, constants, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readdirSync, readFileSync, readSync, renameSync, rmdirSync, statfsSync, unlinkSync,
  writeFileSync, writeSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  fingerprintArchive, loadIndex, restoreArchiveUndo, withArchive, writeStagedRecords,
} from './archive.mjs';
import { steamPatchFolder } from './loose.mjs';
import { planEffects, reportEffects, verifyEffectContents } from './plan.mjs';
import { effectsVersion } from './effects.mjs';
import { customEffectsVersion } from './custom-effects.mjs';
import {
  assertGameClosed, launchGame, readBuild, steamIdleProblem, steamManifest,
} from './game.mjs';

const backupFolder = '.poe2-win-effects';
const hashChunkSize = 4 * 1024 * 1024;
const standaloneSpaceMargin = 512n * 1024n * 1024n;

function sha256File(path) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(hashChunkSize);
  const fd = openSync(path, constants.O_RDONLY);
  try {
    while (true) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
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

function writeFileDurable(path, contents) {
  const temp = `${path}.poe2-tmp-${randomBytes(4).toString('hex')}`;
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC, 0o666);
  try {
    const data = Buffer.isBuffer(contents) ? contents : Buffer.from(contents, 'utf8');
    let written = 0;
    while (written < data.length) {
      written += writeSync(fd, data, written, data.length - written);
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (existsSync(path)) replaceFile(temp, path);
  else renameSync(temp, path);
}

function writeJsonDurable(path, value) {
  writeFileDurable(path, JSON.stringify(value, null, 2) + '\n');
}

function availableBytes(directory) {
  try {
    const stat = statfsSync(directory, { bigint: true });
    return stat.bavail * stat.bsize;
  } catch {
    return undefined;
  }
}

function formatGiB(bytes) {
  return `${(Number(bytes) / (1024 ** 3)).toFixed(2)} GB`;
}

function archiveStamp(fp) {
  return {
    size: Number(fp.revision.size),
    digest: fp.digest,
    storedDigest: fp.storedDigest,
    rootDigest: fp.rootDigest,
    indexOffset: fp.indexOffset,
  };
}

function sameContent(a, b) {
  return Boolean(a && b && a.digest === b.digest && a.rootDigest === b.rootDigest);
}

function sameStamp(a, b) {
  if (!sameContent(a, b) || a.size !== b.size) return false;
  if (a.indexOffset !== undefined && b.indexOffset !== undefined && a.indexOffset !== b.indexOffset) return false;
  return true;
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
  const backupDir = join(directory, backupFolder);
  const statePath = join(backupDir, 'state.json');
  const legacyBackupPath = join(backupDir, `Content.ggpk.${build}`);

  if (mode === 'check') {
    console.log(`正在檢查官網版 PoE 2 ${build}。`);
    const current = info(statePath) ? readJson(statePath) : undefined;
    let liveStamp;
    try {
      liveStamp = archiveStamp(fingerprintArchive(active, { verifyPayload: false }));
    } catch (error) {
      if (current?.format === 'win-standalone-2' && current.status === 'applying') {
        console.warn('[注意] 上一次套用未完成，請先執行 --restore 還原。');
      }
      throw error;
    }
    let patched = false;
    if (current?.format === 'win-standalone-2' && current.build === build &&
        current.status === 'applied' && sameStamp(liveStamp, current.patched)) {
      patched = true;
      console.log(`目前已套用：${labelOf(current.settings)}`);
    } else if (current?.format === 'win-standalone-2' && current.build === build &&
        (current.status === 'applied' || current.status === 'applying') &&
        sameContent(liveStamp, current.original)) {
      console.log('目前是原版遊戲檔（官方啟動器已還原原版內容）。');
    } else if (current?.format === 'win-standalone-2' && current.build === build && current.status === 'applying') {
      console.log('上一次套用未完成，建議先執行還原。');
    } else if (current?.format === 'win-standalone-2' && current.build === build && current.status === 'applied') {
      console.log('目前 GGPK 與套用紀錄不符（可能已由官方啟動器更新，或被其他工具修改）。');
    } else if (current?.format === 'win-standalone-1' && current.build === build &&
        current.patched && sha256File(active) === current.patched) {
      console.log(`目前已套用：${labelOf(current.settings)}`);
    } else {
      console.log('目前是原版遊戲檔。');
    }
    const plan = planEffects(active, { optimizeEffects, customEffects, verifyPayload: !patched });
    reportEffects(plan, { optimizeEffects, customEffects, mode });
    return;
  }

  guardWrite(directory, 'standalone', build);
  mkdirSync(backupDir, { recursive: true });
  let state = info(statePath) ? readJson(statePath) : undefined;

  if (state && state.build !== build) {
    console.log(`遊戲已從 ${state.build} 更新為 ${build}，舊還原紀錄不再使用。`);
    state = undefined;
  }

  const markRestored = (stamp, undoFile) => {
    const restored = {
      format: 'win-standalone-2',
      build,
      status: 'restored',
      original: stamp,
    };
    writeJsonDurable(statePath, restored);
    const staleUndo = join(backupDir, undoFile || `undo.${build}.json`);
    if (existsSync(staleUndo)) unlinkSync(staleUndo);
    state = restored;
  };

  const restoreOriginal = () => {
    if (state?.format === 'win-standalone-1') {
      const live = sha256File(active);
      if (!state.original || !existsSync(legacyBackupPath) || sha256File(legacyBackupPath) !== state.original) {
        throw new Error('找不到可驗證的原始 GGPK 備份。請用官方啟動器修復遊戲檔。');
      }
      if (live === state.original) {
        console.log(`目前已是原版遊戲檔（PoE 2 ${build}）。`);
        return;
      }
      if (state.patched && live !== state.patched) {
        throw new Error('目前 GGPK 既不是備份的原版，也不是本工具寫入的特效檔。請用官方啟動器修復遊戲檔。');
      }
      copyVerified(legacyBackupPath, active + '.poe2-restore');
      replaceFile(active + '.poe2-restore', active);
      state = undefined;
      console.log(`已還原套用前的遊戲檔（PoE 2 ${build}）。`);
      return;
    }

    if (state?.format !== 'win-standalone-2') {
      throw new Error('找不到可驗證的原始 GGPK 還原紀錄。若目前不是原版，請用官方啟動器修復遊戲檔。');
    }

    let liveStamp;
    try {
      liveStamp = archiveStamp(fingerprintArchive(active, { verifyPayload: false }));
    } catch (error) {
      if (state.status !== 'applying') throw error;
    }
    if (liveStamp && sameContent(liveStamp, state.original) && liveStamp.digest === liveStamp.storedDigest) {
      const sizeChanged = !sameStamp(liveStamp, state.original);
      const undoPath = join(backupDir, state.undoFile || `undo.${build}.json`);
      if (state.status !== 'restored' || sizeChanged || existsSync(undoPath)) {
        markRestored(liveStamp, state.undoFile);
      }
      console.log(sizeChanged
        ? `官方啟動器已將 Content.ggpk 還原為原版內容（PoE 2 ${build}），已清除舊的還原紀錄。`
        : `目前已是原版遊戲檔（PoE 2 ${build}）。`);
      return;
    }

    if (state.status === 'restored') {
      console.log(`目前沒有本工具套用的特效需要還原（PoE 2 ${build}，Content.ggpk 自上次還原後已有變動，可能已由官方啟動器更新）。`);
      return;
    }

    const undoPath = join(backupDir, state.undoFile || `undo.${build}.json`);
    if (!existsSync(undoPath)) {
      throw new Error('找不到可驗證的原始 GGPK 還原紀錄。請用官方啟動器修復遊戲檔。');
    }
    const undo = readJson(undoPath);
    if (state.status === 'applied' && (!liveStamp || !sameStamp(liveStamp, state.patched))) {
      throw new Error('目前 Content.ggpk 既不是紀錄中的原版，也不是本工具寫入的特效檔（可能是官方啟動器已更新遊戲檔，或被其他工具修改），無法使用舊還原紀錄還原。若要確認為官方原版，請先用官方啟動器更新或修復遊戲檔；若確認已是原版，請刪除遊戲資料夾內的 .poe2-win-effects 資料夾後再重新套用。');
    }
    restoreArchiveUndo(active, undo);
    markRestored(state.original, state.undoFile);
    console.log(`已還原套用前的遊戲檔（PoE 2 ${build}）。`);
  };

  if (mode === 'restore') {
    restoreOriginal();
    if (launch) launchGame(directory, 'standalone');
    return;
  }

  const wanted = settingsOf(optimizeEffects, customEffects);
  if (state?.format === 'win-standalone-2' && state.status === 'applying') {
    console.log('偵測到上一次套用未完成，先還原為原版遊戲檔。');
    restoreOriginal();
  } else if (state?.format === 'win-standalone-1') {
    const live = sha256File(active);
    if (state.patched && live === state.patched && sameSettings(state.settings, wanted)) {
      console.log(`目前已是這個版本的${labelOf(wanted)}。`);
      if (launch) launchGame(directory, 'standalone');
      return;
    }
    if (state.patched && live === state.patched) {
      console.log(`將從「${labelOf(state.settings)}」切換為「${labelOf(wanted)}」，並從原始檔重新套用。`);
      restoreOriginal();
    } else if (state.original && live !== state.original) {
      throw new Error('目前 GGPK 與備份不符。請先還原，或用官方啟動器修復遊戲檔。');
    }
  }

  let source = fingerprintArchive(active, { verifyPayload: false });
  const initialStamp = archiveStamp(source);
  if (state?.format === 'win-standalone-2' && state.status === 'applied') {
    if (sameStamp(initialStamp, state.patched)) {
      if (sameSettings(state.settings, wanted)) {
        console.log(`目前已是這個版本的${labelOf(wanted)}。`);
        if (launch) launchGame(directory, 'standalone');
        return;
      }
      console.log(`將從「${labelOf(state.settings)}」切換為「${labelOf(wanted)}」，並先還原再重新套用。`);
      restoreOriginal();
      source = fingerprintArchive(active, { verifyPayload: true });
    } else if (sameContent(initialStamp, state.original) && initialStamp.digest === initialStamp.storedDigest) {
      const sizeChanged = !sameStamp(initialStamp, state.original);
      markRestored(initialStamp, state.undoFile);
      console.log(sizeChanged
        ? `偵測到官方啟動器已將 Content.ggpk 還原為原版內容（PoE 2 ${build}），已清除舊還原紀錄並將重新套用。`
        : `偵測到 Content.ggpk 已是原版內容（PoE 2 ${build}），已清除舊還原紀錄並將重新套用。`);
    } else {
      throw new Error('目前 Content.ggpk 與套用紀錄不符（可能是官方啟動器已發布更新，或被其他工具修改）。請先用官方啟動器確認遊戲檔為最新原版；若確認已是官方原版，請刪除遊戲資料夾內的 .poe2-win-effects 資料夾後再重新套用。');
    }
  }

  if (source.digest !== source.storedDigest) {
    throw new Error('目前 Content.ggpk 的索引校驗與檔案紀錄不符（可能是未還原的修改檔或檔案損毀）。請先還原或用官方啟動器修復遊戲檔。');
  }

  const originalStamp = archiveStamp(source);
  console.log(`正在檢查官網版 PoE 2 ${build} 的特效檔。`);
  const plan = planEffects(active, { prepareChanges: true, optimizeEffects, customEffects });
  reportEffects(plan, { optimizeEffects, customEffects, mode: 'apply' });
  if (plan.changes.length === 0) throw new Error('沒有可寫入的特效變更。');

  const undoFile = `undo.${build}.json`;
  const undoPath = join(backupDir, undoFile);
  let savedUndo = null;
  let dirty = false;

  try {
    writeStagedRecords(active, source, plan.changes, {
      preserveDigests: true,
      beforeWrite(undo) {
        guardWrite(directory, 'standalone', build);
        const growth = BigInt(undo.patchedSize - undo.originalSize);
        const required = growth + standaloneSpaceMargin;
        const free = availableBytes(directory);
        if (free !== undefined && free < required) {
          throw new Error(`磁碟剩餘空間不足：套用需要約 ${formatGiB(required)}，目前僅剩 ${formatGiB(free)}。`);
        }
        writeJsonDurable(undoPath, undo);
        writeJsonDurable(statePath, {
          format: 'win-standalone-2',
          build,
          status: 'applying',
          undoFile,
          original: originalStamp,
          settings: wanted,
        });
        savedUndo = undo;
      },
      onDirty() {
        dirty = true;
      },
    });
    console.log('重新讀取遊戲檔，核對特效資源。');
    verifyEffectContents(active, plan.effectContents, { verifyPayload: false });
    const verified = archiveStamp(fingerprintArchive(active, { verifyPayload: false }));
    if (verified.size !== savedUndo.patchedSize ||
        verified.digest !== savedUndo.patchedDigest ||
        verified.digest === source.digest ||
        verified.storedDigest !== source.storedDigest ||
        verified.rootDigest !== source.rootDigest ||
        verified.indexOffset !== savedUndo.patchedIndexOffset) {
      throw new Error('套用後的讀回驗證失敗');
    }
    writeJsonDurable(statePath, {
      format: 'win-standalone-2',
      build,
      status: 'applied',
      undoFile,
      original: originalStamp,
      patched: verified,
      settings: wanted,
    });
  } catch (error) {
    if (dirty && savedUndo) {
      console.error('套用或驗證失敗，正在自動還原 Content.ggpk...');
      try {
        restoreArchiveUndo(active, savedUndo);
        writeJsonDurable(statePath, {
          format: 'win-standalone-2',
          build,
          status: 'restored',
          original: originalStamp,
        });
        if (existsSync(undoPath)) unlinkSync(undoPath);
      } catch (rollbackError) {
        throw new Error(`${error.message}\n自動還原也失敗：${rollbackError.message}。請重新執行還原或用官方啟動器修復遊戲檔。`);
      }
    } else if (savedUndo) {
      writeJsonDurable(statePath, {
        format: 'win-standalone-2',
        build,
        status: 'restored',
        original: originalStamp,
      });
      if (existsSync(undoPath)) unlinkSync(undoPath);
    }
    throw error;
  }

  console.log(`特效已套用（${labelOf(wanted)}）。還原紀錄已保存在 ${undoPath}`);
  console.log('日後遇到官方更新遊戲前，請先點「還原原版（更新遊戲用）」。');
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
