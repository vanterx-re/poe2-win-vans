// Windows game locations, process checks, file replace and launch.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

export const steamAppId = '2694490';
export const steamAppIds = ['2694490', '3260140'];
const steamDefaultFolders = {
  '2694490': 'Path of Exile 2',
  '3260140': '流亡黯道2',
};

const standaloneExes = ['PathOfExile.exe', 'PathOfExile_x64.exe', 'Client.exe'];
const steamExes = ['PathOfExileSteam.exe', 'PathOfExile_x64Steam.exe', 'PathOfExile.exe'];
const runningNames = [
  'PathOfExile.exe', 'PathOfExile_x64.exe', 'PathOfExileSteam.exe', 'PathOfExile_x64Steam.exe',
  'PathOfExile_KG.exe', 'PathOfExileEGS.exe', 'Client.exe',
];

function exists(path) {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

export function hasStandalone(directory) {
  return exists(join(directory, 'Content.ggpk')) && standaloneExes.some(name => exists(join(directory, name)));
}

export function hasSteam(directory) {
  return exists(join(directory, 'Bundles2', '_.index.bin')) &&
    (steamExes.some(name => exists(join(directory, name))) || exists(join(directory, 'Bundles2')));
}

export function inspectFolder(picked) {
  let dir = resolve(picked);
  const name = basename(dir);
  if (name === 'Bundles2') dir = dirname(dir);
  if (hasSteam(dir) && !exists(join(dir, 'Content.ggpk'))) return { edition: 'steam', path: dir };
  if (hasStandalone(dir)) return { edition: 'standalone', path: dir };
  if (hasSteam(dir)) return { edition: 'steam', path: dir };
  return undefined;
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

export function parseVdf(text) {
  const tokens = [];
  const pattern = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  for (const match of text.matchAll(pattern)) {
    if (match[2]) tokens.push({ brace: match[2] });
    else if (match[1] !== undefined) tokens.push({ text: match[1].replace(/\\(["\\])/g, '$1') });
  }
  let position = 0;
  function object(nested) {
    const result = Object.create(null);
    while (position < tokens.length) {
      const key = tokens[position++];
      if (key.brace === '}') {
        if (nested) return result;
        throw new Error('Unexpected } in Steam file');
      }
      const value = tokens[position++];
      if (key.text === undefined || !value || value.brace === '}') throw new Error('Malformed Steam file');
      result[key.text.toLowerCase()] = value.brace === '{' ? object(true) : value.text;
    }
    if (nested) throw new Error('Truncated Steam file');
    return result;
  }
  return object(false);
}

function registrySteamPath() {
  if (process.platform !== 'win32') return undefined;
  try {
    const output = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8' });
    const match = output.match(/SteamPath\s+REG_SZ\s+(.+)/i);
    return match?.[1]?.trim().replaceAll('/', '\\');
  } catch {
    return undefined;
  }
}

export function steamRoots() {
  const roots = [];
  const fromReg = registrySteamPath();
  if (fromReg) roots.push(fromReg);
  const programFiles = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  roots.push(join(programFiles, 'Steam'));
  if (process.env.ProgramFiles) roots.push(join(process.env.ProgramFiles, 'Steam'));
  return [...new Set(roots.filter(exists))];
}

export function steamLibraries() {
  const libraries = [];
  for (const root of steamRoots()) {
    libraries.push(root);
    for (const file of [join(root, 'steamapps', 'libraryfolders.vdf'), join(root, 'config', 'libraryfolders.vdf')]) {
      const text = readText(file);
      if (!text) continue;
      try {
        const folders = parseVdf(text).libraryfolders ?? {};
        for (const [key, entry] of Object.entries(folders)) {
          if (!/^\d+$/.test(key)) continue;
          const path = typeof entry === 'string' ? entry : entry.path;
          if (typeof path === 'string' && path) libraries.push(path.replaceAll('\\\\', '\\'));
        }
      } catch {
        // Keep the default library.
      }
    }
  }
  const seen = new Set();
  return libraries.filter(path => {
    const key = path.toLowerCase();
    if (seen.has(key) || !exists(path)) return false;
    seen.add(key);
    return true;
  });
}

function manifestInstall(steamapps, appId) {
  const file = join(steamapps, `appmanifest_${appId}.acf`);
  const text = readText(file);
  if (!text) return undefined;
  try {
    const state = parseVdf(text).appstate;
    if (!state || state.appid !== appId) return undefined;
    const folder = state.installdir || steamDefaultFolders[appId] || 'Path of Exile 2';
    if (!folder || folder.includes('/') || folder.includes('\\') || folder === '.' || folder === '..') return undefined;
    return {
      appId,
      directory: join(steamapps, 'common', folder),
      flags: state.stateflags || '',
      buildId: state.buildid || '',
      targetBuildId: state.targetbuildid || '',
      file,
    };
  } catch {
    return undefined;
  }
}

function manifestInstalls(steamapps) {
  const found = [];
  for (const appId of steamAppIds) {
    const listed = manifestInstall(steamapps, appId);
    if (listed) found.push(listed);
  }
  return found;
}

export function findInstalls() {
  const found = [];
  const seen = new Set();
  const add = item => {
    if (!item) return;
    let path = item.path;
    try { path = realpathSync(path); } catch { /* keep the given path */ }
    const key = `${item.edition}:${path.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ ...item, path });
  };

  const programFiles = [
    process.env['ProgramFiles(x86)'],
    process.env.ProgramFiles,
    'C:\\Program Files (x86)',
    'C:\\Program Files',
  ].filter(Boolean);
  for (const root of programFiles) {
    add(inspectFolder(join(root, 'Grinding Gear Games', 'Path of Exile 2')));
    add(inspectFolder(join(root, 'Grinding Gear Games', 'Path of Exile 2 Taiwan')));
  }
  add(inspectFolder(join(homedir(), 'Documents', 'My Games', 'Path of Exile 2')));

  for (const library of steamLibraries()) {
    const steamapps = join(library, 'steamapps');
    for (const appId of steamAppIds) {
      const listed = manifestInstall(steamapps, appId);
      if (listed && exists(listed.directory)) add({ edition: 'steam', path: listed.directory });
      else add(inspectFolder(join(steamapps, 'common', steamDefaultFolders[appId])));
    }
  }
  return found;
}

export function steamManifest(directory) {
  let target;
  try {
    target = realpathSync(directory).toLowerCase();
  } catch {
    return undefined;
  }
  const candidates = [dirname(dirname(directory)), ...steamLibraries().map(library => join(library, 'steamapps'))];
  for (const steamapps of candidates) {
    for (const listed of manifestInstalls(steamapps)) {
      try {
        if (realpathSync(listed.directory).toLowerCase() === target) return listed;
      } catch {
        // Try the next manifest or library.
      }
    }
  }
  return undefined;
}

export function steamIdleProblem(directory) {
  const manifest = steamManifest(directory);
  if (!manifest) {
    const names = steamAppIds.map(id => `appmanifest_${id}.acf`).join(' 或 ');
    return `找不到這個資料夾對應的 Steam 安裝紀錄（${names}）。請選擇 Steam 收藏庫 steamapps\\common 裡的 Path of Exile 2 或 流亡黯道2 資料夾。`;
  }
  const flags = /^\d+$/.test(manifest.flags) ? Number(manifest.flags) : -1;
  const pending = manifest.targetBuildId && manifest.targetBuildId !== '0' && manifest.targetBuildId !== manifest.buildId;
  if (flags < 0 || (flags & ~64) !== 4 || pending) {
    return `Steam 正在下載、更新或驗證 Path of Exile 2，或有尚未完成的更新（狀態 ${manifest.flags || '未知'}）。請等 Steam 完成後再試。`;
  }
  return undefined;
}

function peVersion(exe) {
  const data = readFileSync(exe);
  if (data.length < 64 || data.toString('ascii', 0, 2) !== 'MZ') return undefined;
  const pe = data.readUInt32LE(0x3c);
  if (pe + 24 > data.length || data.toString('ascii', pe, pe + 4) !== 'PE\0\0') return undefined;
  const optional = pe + 24;
  const magic = data.readUInt16LE(optional);
  const dataDirectory = optional + (magic === 0x20b ? 112 : 96);
  if (dataDirectory + 24 > data.length) return undefined;
  const resourceRva = data.readUInt32LE(dataDirectory + 16);
  const resourceSize = data.readUInt32LE(dataDirectory + 20);
  if (!resourceRva || !resourceSize) return undefined;
  const sectionCount = data.readUInt16LE(pe + 6);
  const optionalSize = data.readUInt16LE(pe + 20);
  const sections = pe + 24 + optionalSize;
  const rvaToOffset = rva => {
    for (let i = 0; i < sectionCount; i++) {
      const at = sections + i * 40;
      const va = data.readUInt32LE(at + 12);
      const raw = data.readUInt32LE(at + 20);
      const size = data.readUInt32LE(at + 16);
      if (rva >= va && rva < va + size) return raw + (rva - va);
    }
    return undefined;
  };
  const root = rvaToOffset(resourceRva);
  if (root === undefined) return undefined;
  const named = data.readUInt16LE(root + 12);
  const ids = data.readUInt16LE(root + 14);
  let versionEntry;
  for (let i = 0; i < named + ids; i++) {
    const entry = root + 16 + i * 8;
    if (data.readUInt32LE(entry) === 16) versionEntry = data.readUInt32LE(entry + 4);
  }
  if (versionEntry === undefined || (versionEntry & 0x80000000) === 0) return undefined;
  const dir = root + (versionEntry & 0x7fffffff);
  const child = data.readUInt32LE(dir + 20);
  const leafDir = root + (child & 0x7fffffff);
  const leaf = data.readUInt32LE(leafDir + 20) & 0x7fffffff;
  const dataRva = data.readUInt32LE(root + leaf);
  const start = rvaToOffset(dataRva);
  if (start === undefined) return undefined;
  const text = data.subarray(start, start + Math.min(data.readUInt32LE(root + leaf + 4), 4096)).toString('utf16le');
  const product = text.match(/ProductVersion\0+([0-9][0-9A-Za-z._-]{0,40})/);
  const file = text.match(/FileVersion\0+([0-9][0-9A-Za-z._-]{0,40})/);
  const value = (product?.[1] || file?.[1] || '').replaceAll(',', '.').replaceAll(' ', '');
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value) ? value : undefined;
}

function clientLogBuild(directory) {
  for (const name of ['LatestClient.txt', 'Client.txt']) {
    const text = readText(join(directory, 'logs', name));
    if (!text) continue;
    const revision = text.match(/\[ENGINE\] Build Revision:\s*(\d{1,16})/);
    if (revision) return revision[1];
  }
  return undefined;
}

export function readBuild(directory, edition) {
  const names = edition === 'steam' ? steamExes : standaloneExes;
  for (const name of names) {
    const exe = join(directory, name);
    if (!exists(exe)) continue;
    const version = peVersion(exe);
    if (version) return version;
  }
  const manifest = edition === 'steam' ? steamManifest(directory) : undefined;
  if (manifest?.buildId && /^[A-Za-z0-9._-]{1,64}$/.test(manifest.buildId)) return manifest.buildId;
  if (edition !== 'steam') {
    const revision = clientLogBuild(directory);
    if (revision && /^[A-Za-z0-9._-]{1,64}$/.test(revision)) return revision;
  }
  throw new Error('無法識別 PoE 2 客戶端版本');
}

export function gameExecutable(directory, edition) {
  const names = edition === 'steam' ? steamExes : standaloneExes;
  for (const name of names) {
    const exe = join(directory, name);
    if (exists(exe)) return exe;
  }
  throw new Error(`找不到遊戲程式：${directory}`);
}

export function assertGameClosed() {
  if (process.platform !== 'win32') {
    throw new Error('套用與還原只能在 Windows 上執行。');
  }
  let output = '';
  try {
    output = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  } catch (error) {
    throw new Error(`無法檢查遊戲是否仍在執行：${error.message}`);
  }
  const hits = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)","(\d+)"/);
    if (!match) continue;
    if (runningNames.some(name => name.toLowerCase() === match[1].toLowerCase())) {
      hits.push(`${match[1]}（PID ${match[2]}）`);
    }
  }
  if (hits.length) {
    throw new Error(`偵測到 Path of Exile 2 仍在執行：${hits.join('、')}。請關閉遊戲與官方啟動器後再執行。`);
  }
}

export function steamLaunchUrl(directory) {
  const appId = steamManifest(directory)?.appId || steamAppId;
  return `steam://rungameid/${appId}`;
}

export function launchGame(directory, edition, runner = spawn) {
  if (edition === 'steam') {
    runner('cmd', ['/c', 'start', '', steamLaunchUrl(directory)], { detached: true, stdio: 'ignore' }).unref();
    console.log('已透過 Steam 開啟 Path of Exile 2。');
    return;
  }
  const exe = gameExecutable(directory, edition);
  runner(exe, [], { cwd: directory, detached: true, stdio: 'ignore' }).unref();
  console.log('已開啟 Path of Exile 2。若官方啟動器出現，請按下開始。');
}

export function listDirectory(path) {
  return exists(path) ? readdirSync(path) : [];
}
