// Loose Bundles2 files used by the Steam edition. Original bundles stay untouched.
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readSync,
} from 'node:fs';
import { basename, join } from 'node:path';

const indexName = '_.index.bin';
const steamPatchFolder = 'PoE2WinEffects';
const repairHint = '請在 Steam 對 Path of Exile 2 執行「驗證遊戲檔案的完整性」後再試。';
const sha256 = data => createHash('sha256').update(data).digest('hex');

function info(path) {
  try {
    return lstatSync(path, { bigint: true });
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
    throw error;
  }
}

function requireRegular(path, label) {
  const stat = info(path);
  if (!stat) throw new Error(`找不到${label}：${path}`);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label}不是一般檔案：${path}`);
  return stat;
}

function bundleFile(bundles, name) {
  const parts = name.split('/');
  if (!name || name.includes('\\') || name.includes('\0') || parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error(`索引中的資源包名稱無效：${name}`);
  }
  return join(bundles, ...parts) + '.bundle.bin';
}

export function openLooseStorage(source, codec) {
  const ranges = [];
  const opened = new Map();
  let next = 0;
  const folder = { kind: 'PDIR', name: 'Bundles2', offset: -1 };

  function add(name, path) {
    const known = opened.get(path);
    if (known) return known;
    requireRegular(path, '遊戲資源檔');
    const handle = openSync(path, constants.O_RDONLY);
    const stat = fstatSync(handle, { bigint: true });
    const record = {
      kind: 'FILE', name, path, handle, loose: true, offset: next,
      dataOffset: next, dataLength: Number(stat.size), stat,
    };
    ranges.push(record);
    opened.set(path, record);
    next += record.dataLength + 4096;
    return record;
  }

  let last;
  function read(length, offset) {
    let record = last;
    if (!record || offset < record.dataOffset || offset >= record.dataOffset + record.dataLength) {
      record = ranges.find(item => offset >= item.dataOffset && offset < item.dataOffset + item.dataLength);
      last = record;
    }
    if (!record || !Number.isSafeInteger(length) || length < 0 || offset + length > record.dataOffset + record.dataLength) {
      throw new Error(`讀取超出資源檔範圍 ${record?.path ?? offset}`);
    }
    const data = Buffer.allocUnsafe(length);
    let done = 0;
    while (done < length) {
      const count = readSync(record.handle, data, done, length - done, offset - record.dataOffset + done);
      if (count === 0) throw new Error(`無法完整讀取 ${record.path}`);
      done += count;
    }
    return data;
  }

  function close() {
    for (const record of ranges) closeSync(record.handle);
    ranges.length = 0;
  }

  function digest(record) {
    record.digest ??= createHash('sha256').update(read(record.dataLength, record.dataOffset)).digest();
    return record.digest;
  }

  function checkHeader(record) {
    if (record.checked) return;
    if (record.dataLength < 60) throw new Error(`資源檔不完整：${record.path}。${repairHint}`);
    const header = read(60, record.dataOffset);
    if (12 + header.readUInt32LE(8) + header.readUInt32LE(4) !== record.dataLength) {
      throw new Error(`資源檔大小不符：${record.path}。${repairHint}`);
    }
    record.checked = true;
  }

  let indexRecord;
  try {
    indexRecord = add(indexName, source.index);
    checkHeader(indexRecord);
  } catch (error) {
    close();
    throw error;
  }

  return {
    revision: indexRecord.stat,
    read,
    digest,
    checkHeader,
    close,
    loadIndex() {
      const raw = codec.decode((length, offset) => read(length, indexRecord.dataOffset + offset));
      return { root: folder, bundleFolder: folder, indexRecord, raw, loose: this, ...codec.parse(raw) };
    },
    lookup(index, number) {
      const bundle = index.bundles[number];
      if (!bundle) throw new Error(`Invalid index bundle number ${number}`);
      const path = source.overrides?.get(bundle.name) ?? bundleFile(source.bundles, bundle.name);
      if (!info(path)) throw new Error(`找不到遊戲資源檔 ${path}。${repairHint}`);
      return { bundle, parents: [], record: add(basename(path), path) };
    },
    build(index, changes) {
      return buildPatch(index, changes, read, codec);
    },
  };
}

function encodeBundle(template, oodle, parts, codec) {
  const chunkSize = template.readUInt32LE(40);
  const data = parts.length === 1 ? parts[0] : Buffer.concat(parts);
  if (data.length === 0 || data.length > 0x7fffffff) throw new Error('修改後的資源包過大，請減少特效選項後再試。');
  const count = Math.ceil(data.length / chunkSize);
  const header = Buffer.from(template.subarray(0, 60));
  const table = Buffer.alloc(count * 4);
  const blocks = [];
  let packed = 0;
  for (let chunk = 0; chunk < count; chunk++) {
    const block = codec.rawBlock(data.subarray(chunk * chunkSize, (chunk + 1) * chunkSize), oodle);
    table.writeUInt32LE(block.length, chunk * 4);
    packed += block.length;
    blocks.push(block);
  }
  header.writeUInt32LE(data.length, 0);
  header.writeUInt32LE(packed, 4);
  header.writeUInt32LE(48 + table.length, 8);
  header.writeBigUInt64LE(BigInt(data.length), 20);
  header.writeBigUInt64LE(BigInt(packed), 28);
  header.writeUInt32LE(count, 36);
  return { size: data.length, bytes: Buffer.concat([header, table, ...blocks]) };
}

function buildPatch(index, changes, read, codec) {
  const template = read(60, index.indexRecord.dataOffset);
  const firstBlock = read(2, index.indexRecord.dataOffset + 12 + template.readUInt32LE(8));
  const oodle = firstBlock[1] & 0x7f;
  const files = index.files;
  const moved = new Map();
  const parts = [];
  let total = 0;
  for (const change of changes) {
    const length = change.additions.reduce((sum, part) => sum + part.length, 0);
    moved.set(change.number, { start: change.originalSize, length, base: total });
    parts.push(...change.additions);
    total += length;
  }

  const tableEnd = files.byteOffset - index.raw.byteOffset - 4;
  let raw;
  let patch;
  if (total > 0) {
    const number = index.bundles.length;
    for (let cursor = 0; cursor < files.length; cursor += 20) {
      const range = moved.get(files.readUInt32LE(cursor + 8));
      if (!range) continue;
      const offset = files.readUInt32LE(cursor + 12);
      if (offset < range.start) continue;
      if (offset + files.readUInt32LE(cursor + 16) > range.start + range.length) throw new Error('修改內容超出範圍');
      files.writeUInt32LE(number, cursor + 8);
      files.writeUInt32LE(range.base + offset - range.start, cursor + 12);
    }
    const encoded = encodeBundle(template, oodle, parts, codec);
    const digest = sha256(encoded.bytes);
    const name = `${steamPatchFolder}/patch-${digest.slice(0, 16)}`;
    const nameBytes = Buffer.from(name, 'utf8');
    const entry = Buffer.alloc(8 + nameBytes.length);
    entry.writeUInt32LE(nameBytes.length, 0);
    nameBytes.copy(entry, 4);
    entry.writeUInt32LE(encoded.size, 4 + nameBytes.length);
    const count = Buffer.alloc(4);
    count.writeUInt32LE(number + 1);
    raw = Buffer.concat([count, index.raw.subarray(4, tableEnd), entry, index.raw.subarray(tableEnd)]);
    patch = { name, digest, bytes: encoded.bytes };
  } else {
    raw = index.raw;
  }
  const bytes = encodeBundle(template, oodle, [raw], codec).bytes;
  return { index: bytes, digest: sha256(bytes), patch };
}

export { steamPatchFolder };
