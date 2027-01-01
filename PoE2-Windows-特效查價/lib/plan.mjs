// Plans visual-effect changes only. Language tables and other game data stay as they are.
import { createHash } from 'node:crypto';
import {
  effectCategories, effectCategory, isFloorEffect, reducePet, simplifySharedFireFloor,
} from './effects.mjs';
import { additionalOptionsFor } from './additional-effects.mjs';
import {
  collectCustomEffects, customEffectOptions, isPlayerSkill, transformCustomEffect,
} from './custom-effects.mjs';
import {
  allPaths, appendBundleContents, decodeRecord, finishIndex, isLoose, loadIndex, locateAssets,
  lookupPackedBundle, markChangedFactory, monsterSharedEffects, storedDigest,
  verifyDirectory, verifyPayloadDigest, visitPartialAssets, withArchive,
} from './archive.mjs';

function effectPaths(index) {
  return allPaths(index).filter(path => effectCategory(path)).sort();
}

export function planEffects(path, { prepareChanges = false, optimizeEffects = false, customEffects = null, verifyPayload = true } = {}) {
  const checkPayload = prepareChanges ? true : verifyPayload;
  return withArchive(path, revision => {
    const index = loadIndex({ verifyPayload: checkPayload });
    const digest = storedDigest(index.indexRecord).toString('hex');
    const rootDigest = isLoose() ? digest : storedDigest(index.root).toString('hex');
    const { changedChunks, markChanged } = markChangedFactory(index);
    const changes = [];
    const bundleChanges = new Map();
    const checkedDirectories = new Set([index.root.offset, index.bundleFolder.offset]);
    const effectContents = new Map();

    const effects = {
      files: 0, removed: 0, unsupported: [],
      categories: Object.fromEntries(Object.keys(effectCategories).map(key => [key, { files: 0, removed: 0 }])),
    };

    if (optimizeEffects) {
      const candidates = effectPaths(index);
      const shared = monsterSharedEffects(index, candidates, { verifyPayload: checkPayload });
      for (const item of [...shared]) {
        if (simplifySharedFireFloor(item)) shared.delete(item);
      }
      effects.sharedWithMonsters = [...shared].sort();
      const locations = locateAssets(index, candidates.filter(item => !shared.has(item)), false);
      const effectGroups = new Map();
      for (const [assetPath, cursor] of locations) {
        const number = index.files.readUInt32LE(cursor + 8);
        if (!effectGroups.has(number)) effectGroups.set(number, []);
        effectGroups.get(number).push({ path: assetPath, cursor });
      }
      for (const [number, targets] of effectGroups) {
        const { bundle, record, parents } = lookupPackedBundle(index, number);
        for (const directory of parents) {
          if (checkedDirectories.has(directory.offset)) continue;
          verifyDirectory(directory);
          checkedDirectories.add(directory.offset);
        }
        if (checkPayload) verifyPayloadDigest(record);
        const payload = decodeRecord(record);
        if (payload.length !== bundle.size) throw new Error(`Wrong bundle payload size for ${bundle.name}`);

        let appendAt = bundle.size;
        const additions = [];
        let added = 0;
        for (const target of targets) {
          const start = index.files.readUInt32LE(target.cursor + 12);
          const end = start + index.files.readUInt32LE(target.cursor + 16);
          const asset = payload.subarray(start, end);
          let result;
          try {
            result = reducePet(asset, target.path);
          } catch (error) {
            effects.unsupported.push(`${target.path}: ${error.message}`);
            continue;
          }
          if (result.removed === 0) continue;
          effects.files++;
          effects.removed += result.removed;
          effects.categories[result.category].files++;
          effects.categories[result.category].removed += result.removed;
          if (!prepareChanges) continue;
          if (appendAt + result.data.length > 0xffffffff) throw new Error(`Bundle too large for ${bundle.name}`);
          index.files.writeUInt32LE(appendAt, target.cursor + 12);
          index.files.writeUInt32LE(result.data.length, target.cursor + 16);
          markChanged(index.files, target.cursor + 12, 8);
          appendAt += result.data.length;
          additions.push(result.data);
          effectContents.set(target.path, createHash('sha256').update(result.data).digest('hex'));
          added++;
        }
        if (added === 0) continue;
        const encoded = appendBundleContents(record, bundle.size, additions);
        if (encoded.size !== appendAt) throw new Error(`Wrong rewritten size for ${bundle.name}`);
        index.raw.writeUInt32LE(encoded.size, bundle.sizeOffset);
        markChanged(index.raw, bundle.sizeOffset, 4);
        changes.push({
          record, parents, segments: encoded.segments,
          ...(isLoose() ? { number, originalSize: bundle.size } : {}),
        });
        bundleChanges.set(number, {
          change: changes.at(-1), record, parents, originalSize: bundle.size, additions, appendAt: encoded.size,
        });
      }
    }

    const custom = {
      files: 0, removed: 0, unsupported: [],
      options: Object.fromEntries(Object.keys(customEffectOptions).map(key => [key, 0])),
    };
    if (customEffects) {
      console.log('正在讀取自訂特效所需的遊戲資源。');
      const paths = new Set(allPaths(index).filter(item => /\.(?:pet|ao|env|mat|hlsl|ffx|trl)$/.test(item)));
      const selected = new Set(customEffects);
      const context = collectCustomEffects(paths, selected,
        (wanted, visit) => { if (wanted.length) visitPartialAssets(index, wanted, visit, false, { verifyPayload: checkPayload }); });
      const protectedCandidates = [...context.assets.keys()].filter(item => item.endsWith('.pet') &&
        ((selected.has('skills') && isPlayerSkill(item) && !isFloorEffect(item)) ||
         (selected.has('basic') && effectCategory(item) && !isFloorEffect(item)) ||
         (selected.has('floors') && isFloorEffect(item)) ||
         (selected.has('environment') && context.weatherParticles.has(item))));
      if (selected.has('environment')) {
        for (const item of context.assets.keys()) {
          if (item.endsWith('.pet') && !isPlayerSkill(item) &&
              /^metadata\/(?:particles|effects\/environment|effects\/weather_attachments|terrain)\//.test(item)) {
            protectedCandidates.push(item);
          }
        }
      }
      for (const item of context.assets.keys()) {
        if (additionalOptionsFor(item, context).some(option => selected.has(option) && option !== 'distortion')) {
          protectedCandidates.push(item);
        }
      }
      context.shared = protectedCandidates.length
        ? monsterSharedEffects(index, [...new Set(protectedCandidates)], { verifyPayload: checkPayload })
        : new Set();
      if (selected.has('floors')) {
        for (const item of [...context.shared]) {
          if (simplifySharedFireFloor(item)) context.shared.delete(item);
        }
      }

      const modified = new Map();
      for (const [item, asset] of context.assets) {
        const result = transformCustomEffect(asset, item, selected, context);
        custom.unsupported.push(...result.errors);
        if (result.applied.length === 0) continue;
        modified.set(item, result.data);
        custom.files++;
        custom.removed += result.removed;
        for (const option of result.applied) custom.options[option]++;
      }
      context.assets.clear();

      if (prepareChanges && modified.size > 0) {
        const locations = locateAssets(index, [...modified.keys()]);
        const customGroups = new Map();
        for (const [assetPath, cursor] of locations) {
          const number = index.files.readUInt32LE(cursor + 8);
          if (!customGroups.has(number)) customGroups.set(number, []);
          customGroups.get(number).push({ path: assetPath, cursor });
        }
        for (const [number, targets] of customGroups) {
          const existing = bundleChanges.get(number);
          const { bundle, record, parents } = existing
            ? { bundle: index.bundles[number], record: existing.record, parents: existing.parents }
            : lookupPackedBundle(index, number);
          for (const directory of parents) {
            if (checkedDirectories.has(directory.offset)) continue;
            verifyDirectory(directory);
            checkedDirectories.add(directory.offset);
          }
          const originalSize = existing ? existing.originalSize : bundle.size;
          let appendAt = existing ? existing.appendAt : bundle.size;
          const additions = existing ? existing.additions : [];
          for (const target of targets) {
            const data = modified.get(target.path);
            if (appendAt + data.length > 0xffffffff) throw new Error(`Bundle too large for ${bundle.name}`);
            index.files.writeUInt32LE(appendAt, target.cursor + 12);
            index.files.writeUInt32LE(data.length, target.cursor + 16);
            markChanged(index.files, target.cursor + 12, 8);
            appendAt += data.length;
            additions.push(data);
            effectContents.set(target.path, createHash('sha256').update(data).digest('hex'));
          }
          const encoded = appendBundleContents(record, originalSize, additions);
          if (encoded.size !== appendAt) throw new Error(`Wrong rewritten size for ${bundle.name}`);
          index.raw.writeUInt32LE(encoded.size, bundle.sizeOffset);
          markChanged(index.raw, bundle.sizeOffset, 4);
          if (existing) {
            existing.change.segments = encoded.segments;
            existing.appendAt = encoded.size;
          } else {
            const change = {
              record, parents, segments: encoded.segments,
              ...(isLoose() ? { number, originalSize: bundle.size } : {}),
            };
            changes.push(change);
            bundleChanges.set(number, { change, record, parents, originalSize, additions, appendAt: encoded.size });
          }
        }
      }
    }

    const steamPatch = finishIndex(index, changedChunks, changes);
    return {
      revision, digest, rootDigest, changes, effects, custom, effectContents,
      ...(steamPatch ? { steamPatch } : {}),
    };
  });
}

export function verifyEffectContents(path, expected, { verifyPayload = true } = {}) {
  if (!expected || expected.size === 0) return;
  withArchive(path, () => {
    const index = loadIndex({ verifyPayload });
    const remaining = new Map(expected);
    visitPartialAssets(index, [...expected.keys()], (assetPath, data) => {
      const digest = remaining.get(assetPath);
      if (digest === undefined || createHash('sha256').update(data).digest('hex') !== digest) {
        throw new Error(`特效資源讀回驗證失敗 ${assetPath}`);
      }
      remaining.delete(assetPath);
    }, true, { verifyPayload });
    if (remaining.size > 0) {
      throw new Error(`特效資源讀回驗證遺漏 ${[...remaining.keys()].slice(0, 5).join(', ')}`);
    }
  });
}

export function reportEffects(plan, { optimizeEffects, customEffects, mode }) {
  if (optimizeEffects) {
    for (const [category, label] of Object.entries(effectCategories)) {
      const result = plan.effects.categories[category];
      console.log(`特效優化 ${category} ${label}：${result.files} 個檔案，減少 ${result.removed} 個粒子發射器。`);
    }
    if (plan.effects.unsupported.length > 0) {
      console.warn(`以下特效檔格式未支援，保留原樣\n${plan.effects.unsupported.join('\n')}`);
    }
    if (mode !== 'check' && plan.effects.files === 0) {
      throw new Error('這個遊戲版本沒有可安全優化的特效。');
    }
  }
  if (customEffects) {
    for (const option of customEffects) {
      console.log(`自訂特效 ${customEffectOptions[option]}：${plan.custom.options[option]} 個檔案。`);
    }
    if (plan.custom.unsupported.length > 0) {
      console.warn(`有 ${plan.custom.unsupported.length} 項特效格式未支援，該項保留原樣。`);
      for (const line of plan.custom.unsupported.slice(0, 20)) console.warn(line);
    }
    if (mode !== 'check') {
      const missing = customEffects.filter(option => plan.custom.options[option] === 0);
      if (missing.length > 0) {
        throw new Error(`這個遊戲版本找不到可套用的特效：${missing.map(option => customEffectOptions[option]).join('、')}。請取消這些選項後再試。`);
      }
    }
  }
}
