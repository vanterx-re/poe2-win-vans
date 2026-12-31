// Read Path of Exile 2 archives for the Windows effect tool.
// Steam uses Bundles2; the official client uses Content.ggpk.

import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, ftruncateSync, openSync, readSync, writeSync,
} from 'node:fs';
import { decompressUnsafe } from './ooz-wasm/index.js';
import { openLooseStorage } from './loose.mjs';

const indexFile = '_.index.bin';

let pack;
let packLength;
let packVersion;
let verifiedRecords;
let loose;

export function withArchive(path, inspect) {
  if (pack !== undefined || loose !== undefined) throw new Error('A GGPK file is already open');
  if (typeof path === 'object') {
    loose = openLooseStorage(path, { decode: decodeBundle, parse: readIndex, rawBlock: rawOodleBlock });
    try {
      return inspect(loose.revision);
    } finally {
      loose.close();
      loose = undefined;
    }
  }
  const handle = openSync(path, constants.O_RDONLY);
  try {
    const revision = fstatSync(handle, { bigint: true });
    if (!revision.isFile() || revision.size > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error(`不支援的 GGPK 檔案 ${path}`);
    }
    pack = handle;
    packLength = Number(revision.size);
    verifiedRecords = new Set();
    try {
      return inspect(revision);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Invalid GGPK directory digest for ')) {
        error.message += `\n有問題的檔案：${path}`;
      }
      throw error;
    }
  } finally {
    closeSync(handle);
    pack = undefined;
    packLength = undefined;
    packVersion = undefined;
    verifiedRecords = undefined;
  }
}

export function readPack(length, offset) {
  if (loose) return loose.read(length, offset);
  if (!Number.isSafeInteger(length) || !Number.isSafeInteger(offset) || length < 0 || offset < 0 || offset + length > packLength) {
    throw new Error(`GGPK record is outside the archive at offset ${offset}`);
  }
  const data = Buffer.allocUnsafe(length);
  if (readSync(pack, data, 0, length, offset) !== length) {
    throw new Error(`Short GGPK read at offset ${offset}`);
  }
  return data;
}

function readRecord(offset) {
  const header = readPack(16, offset);
  const kind = header.toString('ascii', 4, 8);
  const nameLength = header.readUInt32LE(8);
  if (!['PDIR', 'FILE'].includes(kind) || nameLength < 1 || nameLength > 1000) {
    throw new Error(`Invalid GGPK record at offset ${offset}`);
  }
  if (packVersion !== 3 && packVersion !== 4) {
    throw new Error('GGPK version is not initialized');
  }
  const charSize = packVersion === 3 ? 2 : 4;
  const nameStart = offset + (kind === 'PDIR' ? 48 : 44);
  const nameBytes = readPack(nameLength * charSize, nameStart);
  let name;
  if (charSize === 2) {
    if (nameBytes.readUInt16LE(nameBytes.length - 2) !== 0) throw new Error('Unterminated GGPK record name');
    name = nameBytes.subarray(0, nameBytes.length - 2).toString('utf16le');
  } else {
    if (nameBytes.readUInt32LE(nameBytes.length - 4) !== 0) throw new Error('Unterminated GGPK record name');
    name = String.fromCodePoint(...Array.from({ length: nameLength - 1 }, (_, index) => nameBytes.readUInt32LE(index * 4)));
  }
  const dataOffset = nameStart + nameBytes.length;
  const dataEnd = offset + header.readUInt32LE(0);
  const childCount = kind === 'PDIR' ? header.readUInt32LE(12) : 0;
  if (dataEnd < dataOffset || dataEnd > packLength || childCount * 12 > dataEnd - dataOffset) {
    throw new Error(`Invalid GGPK record size for ${name}`);
  }
  return { kind, name, offset, dataOffset, dataLength: dataEnd - dataOffset, childCount };
}

function findChild(directory, name) {
  if (directory.kind !== 'PDIR') throw new Error(`Expected a GGPK directory at ${directory.name}`);
  const entries = readPack(directory.childCount * 12, directory.dataOffset);
  for (let index = 0; index < directory.childCount; index++) {
    const candidate = readRecord(Number(entries.readBigUInt64LE(index * 12 + 4)));
    if (candidate.name.toLowerCase() === name.toLowerCase()) {
      return { ...candidate, linkOffset: directory.dataOffset + index * 12 + 4 };
    }
  }
  throw new Error(`Could not find ${name} within ${directory.name}`);
}

export function decodeBundle(read) {
  const header = read(60, 0);
  const fullSize = header.readUInt32LE(0);
  const packedSize = header.readUInt32LE(4);
  const chunkCount = header.readUInt32LE(36);
  const chunkSize = header.readUInt32LE(40);
  const packedStart = 60 + chunkCount * 4;
  if (chunkSize === 0 || chunkCount !== Math.ceil(fullSize / chunkSize) || packedStart !== 12 + header.readUInt32LE(8)) {
    throw new Error('Invalid bundle chunk table');
  }
  const table = read(chunkCount * 4, 60);
  const decoded = Buffer.allocUnsafe(fullSize);
  let input = packedStart;
  let output = 0;
  for (let chunk = 0; chunk < chunkCount; chunk++) {
    const packedChunkSize = table.readUInt32LE(chunk * 4);
    const decodedChunkSize = Math.min(chunkSize, fullSize - output);
    if (packedChunkSize < 2 || input + packedChunkSize > packedSize + packedStart) {
      throw new Error('Invalid compressed chunk size');
    }
    const compressed = read(packedChunkSize, input);
    decoded.set(decompressUnsafe(compressed, decodedChunkSize), output);
    input += packedChunkSize;
    output += decodedChunkSize;
  }
  if (input !== packedSize + packedStart || output !== fullSize) throw new Error('Mismatched bundle size');
  return decoded;
}

export function readIndex(data) {
  let cursor = 0;
  function readCount() {
    const count = data.readUInt32LE(cursor);
    cursor += 4;
    return count;
  }
  function take(length) {
    if (cursor + length > data.length) throw new Error('Truncated GGPK bundle index');
    const bytes = data.subarray(cursor, cursor + length);
    cursor += length;
    return bytes;
  }
  const bundleCount = readCount();
  const bundles = [];
  for (let index = 0; index < bundleCount; index++) {
    const length = readCount();
    const name = take(length).toString('utf8');
    const sizeOffset = cursor;
    bundles.push({ name, size: readCount(), sizeOffset });
  }
  const fileCount = readCount();
  const files = take(fileCount * 20);
  const directoryCount = readCount();
  const directories = take(directoryCount * 20);
  const paths = decodeBundle((length, offset) => {
    if (cursor + offset + length > data.length) throw new Error('Truncated GGPK path bundle');
    return data.subarray(cursor + offset, cursor + offset + length);
  });
  return { bundles, files, directories, paths };
}

function indexedRoot({ verifyPayload = true } = {}) {
  const header = readPack(28, 0);
  const version = header.readUInt32LE(8);
  if (header.toString('ascii', 4, 8) !== 'GGPK' || (version !== 3 && version !== 4)) {
    throw new Error(`Expected GGPK v3 or v4 (got v${version})`);
  }
  packVersion = version;
  const root = readRecord(Number(header.readBigUInt64LE(12)));
  const bundleFolder = findChild(root, 'Bundles2');
  const indexRecord = findChild(bundleFolder, indexFile);
  if (indexRecord.kind !== 'FILE') throw new Error('Expected a GGPK bundle index record');
  verifyDirectory(root);
  verifyDirectory(bundleFolder);
  if (verifyPayload) verifyPayloadDigest(indexRecord);
  return { root, bundleFolder, indexRecord };
}

export function loadIndex({ verifyPayload = true } = {}) {
  if (loose) return loose.loadIndex();
  const records = indexedRoot({ verifyPayload });
  const raw = decodeRecord(records.indexRecord);
  return { ...records, raw, ...readIndex(raw) };
}

export function decodeRecord(record) {
  if (record.kind !== 'FILE') throw new Error(`Expected a GGPK file at ${record.name}`);
  return decodeBundle((length, offset) => {
    if (offset + length > record.dataLength) throw new Error(`Truncated GGPK file ${record.name}`);
    return readPack(length, record.dataOffset + offset);
  });
}

export function parsePaths(data) {
  const paths = [];
  let buildingPrefixes = false;
  let prefixes = [];
  let cursor = 0;
  while (cursor < data.length) {
    const prefixIndex = data.readUInt32LE(cursor);
    cursor += 4;
    if (prefixIndex === 0) {
      buildingPrefixes = !buildingPrefixes;
      if (buildingPrefixes) prefixes = [];
      continue;
    }
    const end = data.indexOf(0, cursor);
    if (end === -1) throw new Error('Unterminated path');
    const path = (prefixes[prefixIndex - 1] ?? '') + data.toString('utf8', cursor, end);
    (buildingPrefixes ? prefixes : paths).push(path);
    cursor = end + 1;
  }
  return paths;
}

export function murmurPath(path) {
  const bytes = Buffer.from(path.toLowerCase());
  const multiplier = 0xc6a4a7935bd1e995n;
  const multiply = value => BigInt.asUintN(64, value * multiplier);
  let hash = 0x1337b33fn ^ multiply(BigInt(bytes.length));
  let cursor = 0;
  for (; cursor + 8 <= bytes.length; cursor += 8) {
    let word = multiply(bytes.readBigUInt64LE(cursor));
    word = multiply(word ^ (word >> 47n));
    hash = multiply(hash ^ word);
  }
  if (cursor < bytes.length) {
    let tail = 0n;
    for (let shift = 0n; cursor < bytes.length; cursor++, shift += 8n) {
      tail |= BigInt(bytes[cursor]) << shift;
    }
    hash = multiply(hash ^ tail);
  }
  hash = multiply(hash ^ (hash >> 47n));
  return hash ^ (hash >> 47n);
}

export function lookupPackedBundle(index, bundleNumber) {
  if (loose) return loose.lookup(index, bundleNumber);
  const bundle = index.bundles[bundleNumber];
  if (!bundle) throw new Error(`Invalid index bundle number ${bundleNumber}`);
  const components = `${bundle.name}.bundle.bin`.split('/');
  const parents = [index.root, index.bundleFolder];
  for (const component of components.slice(0, -1)) parents.push(findChild(parents.at(-1), component));
  return { bundle, parents, record: findChild(parents.at(-1), components.at(-1)) };
}

export function readIndexedAsset(index, cursor, cache) {
  const { files } = index;
  const number = files.readUInt32LE(cursor + 8);
  const bundle = index.bundles[number];
  if (!bundle) throw new Error(`Invalid index bundle number ${number}`);
  const offset = files.readUInt32LE(cursor + 12);
  const size = files.readUInt32LE(cursor + 16);
  let payload = cache.get(number);
  if (!payload) {
    const { record } = lookupPackedBundle(index, number);
    verifyPayloadDigest(record);
    payload = decodeRecord(record);
    if (cache.size >= 4) cache.delete(cache.keys().next().value);
    cache.set(number, payload);
  }
  if (payload.length !== bundle.size || offset + size > payload.length) {
    throw new Error(`Asset range outside bundle at index offset ${cursor}`);
  }
  return payload.subarray(offset, offset + size);
}

export function rawOodleBlock(bytes, codec) {
  const block = Buffer.allocUnsafe(bytes.length + 2);
  block[0] = 0xcc;
  block[1] = codec;
  bytes.copy(block, 2);
  if (!bytes.equals(decompressUnsafe(block, bytes.length))) throw new Error('Raw Oodle round-trip failed');
  return block;
}

function encodeUpdatedIndex(index, changedChunks) {
  const record = index.indexRecord;
  const oldHeader = readPack(60, record.dataOffset);
  const chunkCount = oldHeader.readUInt32LE(36);
  const chunkSize = oldHeader.readUInt32LE(40);
  const oldSizes = readPack(chunkCount * 4, record.dataOffset + 60);
  const newSizes = Buffer.alloc(oldSizes.length);
  const oldHash = createHash('sha256').update(oldHeader).update(oldSizes);
  let offset = record.dataOffset + oldHeader.readUInt32LE(8) + 12;
  let newSize = 0;
  const blocks = [];
  for (let chunk = 0; chunk < chunkCount; chunk++) {
    const compressed = readPack(oldSizes.readUInt32LE(chunk * 4), offset);
    oldHash.update(compressed);
    offset += compressed.length;
    let block = compressed;
    if (changedChunks.has(chunk)) {
      const rawChunk = index.raw.subarray(chunk * chunkSize, (chunk + 1) * chunkSize);
      block = rawOodleBlock(rawChunk, compressed[1] & 0x7f);
    }
    newSizes.writeUInt32LE(block.length, chunk * 4);
    newSize += block.length;
    blocks.push(block);
  }
  if (offset !== record.dataOffset + record.dataLength || !oldHash.digest().equals(readPack(32, record.offset + 12))) {
    throw new Error('Existing index payload does not match the GGPK file record');
  }
  const newHeader = Buffer.from(oldHeader);
  newHeader.writeUInt32LE(newSize, 4);
  newHeader.writeBigUInt64LE(BigInt(newSize), 28);
  return [newHeader, newSizes, ...blocks];
}

export function storedDigest(record) {
  if (loose) return record.kind === 'FILE' ? loose.digest(record) : Buffer.alloc(32);
  return readPack(32, record.offset + (record.kind === 'PDIR' ? 16 : 12));
}

function directoryDigest(directory, changes = new Map()) {
  const hash = createHash('sha256');
  const entries = readPack(directory.childCount * 12, directory.dataOffset);
  for (let index = 0; index < directory.childCount; index++) {
    const offset = Number(entries.readBigUInt64LE(index * 12 + 4));
    hash.update(changes.get(offset) ?? storedDigest(readRecord(offset)));
  }
  return hash.digest();
}

export function verifyDirectory(directory) {
  if (loose) return;
  if (!directoryDigest(directory).equals(storedDigest(directory))) {
    throw new Error(`Invalid GGPK directory digest for ${directory.name || '(root)'}`);
  }
}

export function actualPayloadDigest(record) {
  if (loose) return loose.digest(record);
  const digest = createHash('sha256');
  for (let offset = 0; offset < record.dataLength; offset += 1024 * 1024) {
    digest.update(readPack(Math.min(record.dataLength - offset, 1024 * 1024), record.dataOffset + offset));
  }
  return digest.digest();
}

export function verifyPayloadDigest(record) {
  if (loose) return loose.checkHeader(record);
  if (verifiedRecords?.has(record.offset)) return;
  if (!actualPayloadDigest(record).equals(storedDigest(record))) {
    throw new Error(`Bad payload SHA-256 for ${record.name}`);
  }
  verifiedRecords?.add(record.offset);
}

export function appendBundleContents(record, originalSize, additions) {
  if (loose) {
    loose.checkHeader(record);
    const size = additions.reduce((sum, part) => sum + part.length, originalSize);
    return { size, segments: additions };
  }
  const header = readPack(60, record.dataOffset);
  const chunkCount = header.readUInt32LE(36);
  const chunkSize = header.readUInt32LE(40);
  const table = readPack(chunkCount * 4, record.dataOffset + 60);
  const originalPayloadOffset = 60 + table.length;
  if (header.readUInt32LE(0) !== originalSize || chunkCount !== Math.ceil(originalSize / chunkSize) ||
      12 + header.readUInt32LE(8) !== originalPayloadOffset) {
    throw new Error(`Invalid source bundle ${record.name}`);
  }
  const hash = verifiedRecords?.has(record.offset) ? null : createHash('sha256').update(header).update(table);
  const blocks = [];
  let offset = record.dataOffset + originalPayloadOffset;
  let tail = Buffer.alloc(0);
  let codec = null;
  for (let chunk = 0; chunk < chunkCount; chunk++) {
    const block = readPack(table.readUInt32LE(chunk * 4), offset);
    const chunkLength = Math.min(chunkSize, originalSize - chunk * chunkSize);
    codec ??= block[1] & 0x7f;
    hash?.update(block);
    if (chunkLength === chunkSize) blocks.push(block);
    else tail = Buffer.from(decompressUnsafe(block, chunkLength));
    offset += block.length;
  }
  if (offset !== record.dataOffset + record.dataLength ||
      (hash && !hash.digest().equals(storedDigest(record))) ||
      codec === null) {
    throw new Error(`Unverified source bundle ${record.name}`);
  }
  if (hash) verifiedRecords?.add(record.offset);

  const added = Buffer.concat([tail, ...additions]);
  for (let start = 0; start < added.length; start += chunkSize) {
    blocks.push(rawOodleBlock(added.subarray(start, start + chunkSize), codec));
  }
  const newSize = originalSize + added.length - tail.length;
  const newTable = Buffer.alloc(blocks.length * 4);
  let compressedSize = 0;
  for (const [chunk, block] of blocks.entries()) {
    newTable.writeUInt32LE(block.length, chunk * 4);
    compressedSize += block.length;
  }
  if (blocks.length !== Math.ceil(newSize / chunkSize)) throw new Error('Rebuilt bundle chunk count mismatch');
  header.writeUInt32LE(newSize, 0);
  header.writeUInt32LE(compressedSize, 4);
  header.writeUInt32LE(48 + newTable.length, 8);
  header.writeBigUInt64LE(BigInt(newSize), 20);
  header.writeBigUInt64LE(BigInt(compressedSize), 28);
  header.writeUInt32LE(blocks.length, 36);
  return { size: newSize, segments: [header, newTable, ...blocks] };
}

export function locateAssets(index, paths, required = true) {
  const wanted = new Map(paths.map(path => [murmurPath(path), path]));
  const locations = new Map();
  for (let cursor = 0; cursor < index.files.length && wanted.size > 0; cursor += 20) {
    const hash = index.files.readBigUInt64LE(cursor);
    const path = wanted.get(hash);
    if (path === undefined) continue;
    wanted.delete(hash);
    locations.set(path, cursor);
    const bundle = index.bundles[index.files.readUInt32LE(cursor + 8)];
    const start = index.files.readUInt32LE(cursor + 12);
    const length = index.files.readUInt32LE(cursor + 16);
    if (!bundle || start + length > bundle.size || length === 0) {
      throw new Error(`Invalid indexed asset range for ${path}`);
    }
  }
  if (required && wanted.size > 0) throw new Error(`這個版本缺少必要資源 ${[...wanted.values()].join(', ')}`);
  return locations;
}

export function allPaths(index) {
  const paths = [];
  for (let cursor = 0; cursor < index.directories.length; cursor += 20) {
    const start = index.directories.readUInt32LE(cursor + 8);
    const size = index.directories.readUInt32LE(cursor + 12);
    if (start + size > index.paths.length) throw new Error('Invalid GGPK path table range');
    for (const name of parsePaths(index.paths.subarray(start, start + size))) paths.push(name.toLowerCase());
  }
  return paths;
}

export function visitPartialAssets(index, paths, visit, required = false, { verifyPayload = true } = {}) {
  const locations = locateAssets(index, paths, required);
  const groups = new Map();
  for (const [path, cursor] of locations) {
    const number = index.files.readUInt32LE(cursor + 8);
    if (!groups.has(number)) groups.set(number, []);
    groups.get(number).push({ path, cursor });
  }
  for (const [number, items] of groups) {
    const { bundle, record } = lookupPackedBundle(index, number);
    if (verifyPayload) verifyPayloadDigest(record);
    else if (loose) loose.checkHeader(record);
    const header = readPack(60, record.dataOffset);
    const fullSize = header.readUInt32LE(0);
    const count = header.readUInt32LE(36);
    const size = header.readUInt32LE(40);
    if (fullSize !== bundle.size || size === 0 || count !== Math.ceil(fullSize / size) ||
        60 + count * 4 !== 12 + header.readUInt32LE(8)) {
      throw new Error(`Invalid bundle chunk table for ${bundle.name}`);
    }
    const table = readPack(count * 4, record.dataOffset + 60);
    const offsets = [];
    let offset = 60 + count * 4;
    for (let i = 0; i < count; i++) {
      const packedChunkSize = table.readUInt32LE(i * 4);
      if (packedChunkSize < 2) throw new Error(`Invalid compressed chunk size for ${bundle.name}`);
      offsets.push(offset);
      offset += packedChunkSize;
    }
    if (offset !== record.dataLength) throw new Error(`Invalid bundle size for ${bundle.name}`);
    const cache = new Map();
    function chunk(i) {
      if (!cache.has(i)) {
        if (cache.size >= 128) cache.delete(cache.keys().next().value);
        const compressed = readPack(table.readUInt32LE(i * 4), record.dataOffset + offsets[i]);
        cache.set(i, Buffer.from(decompressUnsafe(compressed, Math.min(size, fullSize - i * size))));
      }
      return cache.get(i);
    }
    items.sort((a, b) => index.files.readUInt32LE(a.cursor + 12) - index.files.readUInt32LE(b.cursor + 12));
    for (const { path, cursor } of items) {
      const start = index.files.readUInt32LE(cursor + 12);
      const end = start + index.files.readUInt32LE(cursor + 16);
      const parts = [];
      for (let pos = start; pos < end;) {
        const i = Math.floor(pos / size);
        const stop = Math.min(end, (i + 1) * size);
        parts.push(chunk(i).subarray(pos - i * size, stop - i * size));
        pos = stop;
      }
      visit(path, Buffer.concat(parts));
    }
  }
}

export function monsterSharedEffects(index, candidates, { verifyPayload = true } = {}) {
  const wanted = new Set(candidates);
  const shared = new Set();
  const seen = new Set();
  let queue = [];
  const referenceFile = /\.(ao|epk|ot|act|it|et|trl)$/;
  for (const path of allPaths(index)) {
    if (/^metadata\/(?:monsters|effects\/spells\/monsters_effects|particles\/monster_effects)\//.test(path) &&
        referenceFile.test(path) && !seen.has(path)) {
      seen.add(path);
      queue.push(path);
    }
  }
  while (queue.length > 0) {
    const next = [];
    visitPartialAssets(index, queue, (path, data) => {
      const text = (data[0] === 0xff && data[1] === 0xfe
        ? data.subarray(2).toString('utf16le')
        : data.toString('utf8')).toLowerCase();
      for (const match of text.matchAll(/metadata[/\\][^"'\r\n]*?\.(?:pet|ao|epk|ot|act|it|et|trl)(?![a-z0-9_])/g)) {
        const ref = match[0].replaceAll('\\', '/');
        if (wanted.has(ref)) shared.add(ref);
        if (referenceFile.test(ref) && !seen.has(ref)) {
          seen.add(ref);
          next.push(ref);
        }
      }
    }, false, { verifyPayload });
    queue = next;
  }
  return shared;
}

export function isLoose() {
  return Boolean(loose);
}

export function fingerprintArchive(path, { verifyPayload = true } = {}) {
  return withArchive(path, revision => {
    const { root, indexRecord } = indexedRoot({ verifyPayload: false });
    const actual = actualPayloadDigest(indexRecord);
    const stored = storedDigest(indexRecord);
    if (verifyPayload && !actual.equals(stored)) {
      throw new Error(`Bad payload SHA-256 for ${indexRecord.name}`);
    }
    return {
      revision,
      digest: actual.toString('hex'),
      storedDigest: stored.toString('hex'),
      rootDigest: storedDigest(root).toString('hex'),
      indexOffset: indexRecord.offset,
    };
  });
}

export function writeStagedRecords(path, source, changes, { beforeWrite, onDirty, preserveDigests = false } = {}) {
  return withArchive(path, staged => {
    if (staged.size !== source.revision.size) {
      throw new Error('目標 GGPK 檔案大小已變動');
    }
    const original = indexedRoot();
    const originalStored = storedDigest(original.indexRecord).toString('hex');
    const originalRoot = storedDigest(original.root).toString('hex');
    if (originalStored !== source.digest ||
        (source.storedDigest !== undefined && originalStored !== source.storedDigest) ||
        originalRoot !== source.rootDigest ||
        (source.indexOffset !== undefined && original.indexRecord.offset !== source.indexOffset)) {
      throw new Error('目標 GGPK 的索引或資料樹與分析時不符');
    }

    const actualDigests = new Map();
    const updatedDigests = new Map();
    const directories = new Map();
    const fileUpdates = [];
    let patchedIndexOffset = original.indexRecord.offset;
    let end = Number(staged.size);
    for (const { record, parents, segments } of changes) {
      if (record.kind !== 'FILE' || record.linkOffset === undefined || actualDigests.has(record.offset)) {
        throw new Error(`Invalid record replacement for ${record.name}`);
      }
      const hash = createHash('sha256');
      for (const segment of segments) hash.update(segment);
      const checksum = hash.digest();
      const prefix = readPack(record.dataOffset - record.offset, record.offset);
      const originalRecordLength = prefix.readUInt32LE(0);
      const newRecordLength = prefix.length + segments.reduce((sum, segment) => sum + segment.length, 0);
      if (newRecordLength > 0xffffffff) {
        throw new Error(`GGPK record too large for ${record.name}`);
      }
      prefix.writeUInt32LE(newRecordLength, 0);
      actualDigests.set(record.offset, checksum);
      if (!preserveDigests) {
        checksum.copy(prefix, 12);
        updatedDigests.set(record.offset, checksum);
      }
      if (record.offset === original.indexRecord.offset) patchedIndexOffset = end;
      parents.forEach((directory, depth) => directories.set(directory.offset, { directory, depth }));
      fileUpdates.push({ record, prefix, segments, newOffset: end, originalRecordLength });
      end += newRecordLength;
    }

    const directoryUpdates = [...directories.values()].sort((a, b) => b.depth - a.depth);
    for (const { directory } of directoryUpdates) {
      verifyDirectory(directory);
      if (!preserveDigests) {
        updatedDigests.set(directory.offset, directoryDigest(directory, updatedDigests));
      }
    }

    const originalFreeHead = readPack(8, 20).readBigUInt64LE(0);
    const undoPatches = [];
    const saveRegion = (offset, length) => {
      undoPatches.push({ offset, data: readPack(length, offset).toString('base64') });
    };
    saveRegion(20, 8);
    for (const { record } of fileUpdates) {
      saveRegion(record.linkOffset, 8);
      saveRegion(record.offset, 16);
    }
    if (!preserveDigests) {
      for (const { directory } of directoryUpdates) {
        saveRegion(directory.offset + 16, 32);
      }
    }
    const ranges = undoPatches
      .map(entry => ({ start: entry.offset, end: entry.offset + Buffer.from(entry.data, 'base64').length }))
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < ranges.length; i++) {
      if (ranges[i].start < ranges[i - 1].end) {
        throw new Error('GGPK metadata update regions overlap');
      }
    }

    const patchedActualDigest = actualDigests.get(original.indexRecord.offset)?.toString('hex') ?? source.digest;
    const sourceStoredDigest = source.storedDigest ?? source.digest;
    const undo = {
      format: 'ggpk-undo-1',
      originalSize: Number(staged.size),
      patchedSize: end,
      originalDigest: source.digest,
      originalStoredDigest: sourceStoredDigest,
      originalRootDigest: source.rootDigest,
      originalIndexOffset: source.indexOffset ?? original.indexRecord.offset,
      patchedDigest: patchedActualDigest,
      patchedStoredDigest: preserveDigests ? sourceStoredDigest : patchedActualDigest,
      patchedRootDigest: preserveDigests
        ? source.rootDigest
        : (updatedDigests.get(original.root.offset)?.toString('hex') ?? source.rootDigest),
      patchedIndexOffset,
      patches: undoPatches,
    };

    beforeWrite?.(undo);

    const writer = openSync(path, constants.O_RDWR);
    function write(bytes, at) {
      if (writeSync(writer, bytes, 0, bytes.length, at) !== bytes.length) throw new Error(`Short GGPK write at ${at}`);
    }
    try {
      const current = fstatSync(writer, { bigint: true });
      if (current.size !== staged.size || current.mtimeNs !== staged.mtimeNs) throw new Error('GGPK 檔案已變動');
      onDirty?.();
      for (const { newOffset, prefix, segments } of fileUpdates) {
        let position = newOffset;
        for (const segment of [prefix, ...segments]) {
          write(segment, position);
          position += segment.length;
        }
      }
      fsyncSync(writer);
      const pointer = Buffer.alloc(8);
      for (const { record, newOffset } of fileUpdates) {
        pointer.writeBigUInt64LE(BigInt(newOffset));
        write(pointer, record.linkOffset);
      }
      if (!preserveDigests) {
        for (const { directory } of directoryUpdates) write(updatedDigests.get(directory.offset), directory.offset + 16);
      }
      let freeHead = originalFreeHead;
      for (const { record, originalRecordLength } of fileUpdates) {
        const free = Buffer.alloc(16);
        free.writeUInt32LE(originalRecordLength, 0);
        free.write('FREE', 4, 'ascii');
        free.writeBigUInt64LE(freeHead, 8);
        write(free, record.offset);
        freeHead = BigInt(record.offset);
      }
      pointer.writeBigUInt64LE(freeHead);
      write(pointer, 20);
      fsyncSync(writer);
    } finally {
      closeSync(writer);
    }
    return undo;
  });
}

export function restoreArchiveUndo(path, undo) {
  if (!undo || undo.format !== 'ggpk-undo-1' || !Number.isSafeInteger(undo.originalSize) || !Array.isArray(undo.patches)) {
    throw new Error('無效的 GGPK 還原紀錄');
  }
  const patches = undo.patches.map(entry => {
    const bytes = Buffer.from(entry.data, 'base64');
    if (!Number.isSafeInteger(entry.offset) || entry.offset < 0 || entry.offset + bytes.length > undo.originalSize) {
      throw new Error(`還原紀錄偏移異常：${entry.offset}`);
    }
    return { offset: entry.offset, bytes };
  });
  const writer = openSync(path, constants.O_RDWR);
  try {
    const current = fstatSync(writer, { bigint: true });
    if (current.size < BigInt(undo.originalSize)) {
      throw new Error('目前 GGPK 檔案大小小於原始紀錄，無法還原');
    }
    for (const { offset, bytes } of patches) {
      if (writeSync(writer, bytes, 0, bytes.length, offset) !== bytes.length) {
        throw new Error(`Short GGPK restore write at ${offset}`);
      }
    }
    fsyncSync(writer);
    if (current.size > BigInt(undo.originalSize)) {
      ftruncateSync(writer, undo.originalSize);
      fsyncSync(writer);
    }
  } finally {
    closeSync(writer);
  }
  const verified = fingerprintArchive(path, { verifyPayload: true });
  if (Number(verified.revision.size) !== undo.originalSize ||
      verified.digest !== undo.originalDigest ||
      verified.storedDigest !== undo.originalDigest ||
      verified.rootDigest !== undo.originalRootDigest ||
      (undo.originalIndexOffset !== undefined && verified.indexOffset !== undo.originalIndexOffset)) {
    throw new Error('還原後 GGPK 校驗與原始紀錄不符，請用官方啟動器修復遊戲檔');
  }
  return verified;
}

export function markChangedFactory(index) {
  const chunkSize = readPack(60, index.indexRecord.dataOffset).readUInt32LE(40);
  const changedChunks = new Set();
  function markChanged(buffer, offset, length) {
    const start = buffer.byteOffset - index.raw.byteOffset + offset;
    const last = start + length - 1;
    for (let chunk = Math.floor(start / chunkSize); chunk <= Math.floor(last / chunkSize); chunk++) {
      changedChunks.add(chunk);
    }
  }
  return { changedChunks, markChanged };
}

export function finishIndex(index, changedChunks, changes) {
  if (loose && changedChunks.size > 0) {
    for (const change of changes) index.raw.writeUInt32LE(change.originalSize, index.bundles[change.number].sizeOffset);
    return loose.build(index, changes.map(change => ({ ...change, additions: change.segments })));
  }
  if (changedChunks.size > 0) {
    const segments = encodeUpdatedIndex(index, changedChunks);
    changes.push({ record: index.indexRecord, parents: [index.root, index.bundleFolder], segments });
  }
  return undefined;
}

