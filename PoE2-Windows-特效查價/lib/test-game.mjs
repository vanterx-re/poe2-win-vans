import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findInstalls,
  inspectFolder,
  launchGame,
  readBuild,
  steamAppId,
  steamAppIds,
  steamIdleProblem,
  steamLaunchUrl,
  steamManifest,
} from './game.mjs';

let failures = 0;
function check(label, fn) {
  try {
    fn();
    console.log(`ok   ${label}`);
  } catch (error) {
    console.error(`FAIL ${label}: ${error.message}`);
    failures++;
  }
}

function makeSteamFolder(dir) {
  mkdirSync(join(dir, 'Bundles2'), { recursive: true });
  writeFileSync(join(dir, 'Bundles2', '_.index.bin'), 'stub');
  writeFileSync(join(dir, 'PathOfExileSteam.exe'), 'stub');
}

function makeStandaloneFolder(dir, buildRevision) {
  mkdirSync(join(dir, 'logs'), { recursive: true });
  writeFileSync(join(dir, 'Content.ggpk'), 'stub');
  writeFileSync(join(dir, 'PathOfExile.exe'), 'stub');
  writeFileSync(join(dir, 'logs', 'LatestClient.txt'), `[ENGINE] Build Revision: ${buildRevision}\n`, 'utf8');
}

function writeManifest(steamapps, { appId, installdir, stateflags = '4', buildid = '10000000', targetbuildid = '0' }) {
  const vdf = `"AppState"
{
\t"appid"\t\t"${appId}"
\t"Universe"\t\t"1"
\t"name"\t\t"Path of Exile 2"
\t"StateFlags"\t\t"${stateflags}"
\t"installdir"\t\t"${installdir}"
\t"buildid"\t\t"${buildid}"
\t"TargetBuildID"\t\t"${targetbuildid}"
}
`;
  writeFileSync(join(steamapps, `appmanifest_${appId}.acf`), vdf, 'utf8');
}

function captureLaunch(directory, edition) {
  const calls = [];
  const fakeSpawn = (command, args, options) => {
    calls.push({ command, args, options });
    return { unref() {} };
  };
  launchGame(directory, edition, fakeSpawn);
  return calls;
}

const root = mkdtempSync(join(tmpdir(), 'poe2-game-test-'));
const originalProgramFilesX86 = process.env['ProgramFiles(x86)'];

try {
  // Layout 1: Both international (2694490) and Taiwan (3260140) Steam + both standalone editions under ProgramFiles(x86)
  const steamapps = join(root, 'Steam', 'steamapps');
  const intlSteamDir = join(steamapps, 'common', 'Path of Exile 2');
  const twSteamDir = join(steamapps, 'common', '流亡黯道2');
  makeSteamFolder(intlSteamDir);
  makeSteamFolder(twSteamDir);
  writeManifest(steamapps, { appId: '2694490', installdir: 'Path of Exile 2', buildid: '19876543' });
  writeManifest(steamapps, { appId: '3260140', installdir: '流亡黯道2', buildid: '21345678' });

  const intlStandaloneDir = join(root, 'Grinding Gear Games', 'Path of Exile 2');
  const twStandaloneDir = join(root, 'Grinding Gear Games', 'Path of Exile 2 Taiwan');
  makeStandaloneFolder(intlStandaloneDir, '400001');
  makeStandaloneFolder(twStandaloneDir, '400002');

  // Layout 2: Updating Taiwan Steam manifest
  const busySteamapps = join(root, 'BusySteam', 'steamapps');
  const busyTwDir = join(busySteamapps, 'common', '流亡黯道2');
  makeSteamFolder(busyTwDir);
  writeManifest(busySteamapps, {
    appId: '3260140',
    installdir: '流亡黯道2',
    stateflags: '1026',
    buildid: '21345678',
    targetbuildid: '21349999',
  });

  // Layout 3: Unlisted Steam library without appmanifest_*.acf (tests fallback scan, idle error message, and launch fallback)
  const fallbackRoot = join(root, 'FallbackRoot');
  const fallbackSteamapps = join(fallbackRoot, 'Steam', 'steamapps');
  const fallbackTwDir = join(fallbackSteamapps, 'common', '流亡黯道2');
  makeSteamFolder(fallbackTwDir);

  check('steamAppIds includes global and Taiwan app ids', () => {
    assert.equal(steamAppId, '2694490');
    assert.deepEqual(steamAppIds, ['2694490', '3260140']);
  });

  check('Taiwan Steam manifest, UTF-8 installdir, readBuild, steamIdleProblem', () => {
    const inspected = inspectFolder(twSteamDir);
    assert.equal(inspected?.edition, 'steam');
    const manifest = steamManifest(twSteamDir);
    assert.ok(manifest, 'should find appmanifest_3260140.acf');
    assert.equal(manifest.appId, '3260140');
    assert.equal(manifest.buildId, '21345678');
    assert.equal(realpathSync(manifest.directory).toLowerCase(), realpathSync(twSteamDir).toLowerCase());
    assert.equal(readBuild(twSteamDir, 'steam'), '21345678');
    assert.equal(steamIdleProblem(twSteamDir), undefined);
  });

  check('International Steam manifest coexists in same steamapps', () => {
    const manifest = steamManifest(intlSteamDir);
    assert.ok(manifest, 'should find appmanifest_2694490.acf');
    assert.equal(manifest.appId, '2694490');
    assert.equal(manifest.buildId, '19876543');
    assert.equal(readBuild(intlSteamDir, 'steam'), '19876543');
    assert.equal(steamIdleProblem(intlSteamDir), undefined);
  });

  check('steamIdleProblem reports busy Taiwan Steam update', () => {
    const problem = steamIdleProblem(busyTwDir);
    assert.ok(problem && problem.includes('1026'), `unexpected problem: ${problem}`);
  });

  check('steamIdleProblem missing manifest message does not hardcode only 2694490', () => {
    assert.equal(steamManifest(fallbackTwDir), undefined);
    const problem = steamIdleProblem(fallbackTwDir);
    assert.ok(problem, 'expected missing manifest problem');
    assert.ok(problem.includes('appmanifest_2694490.acf'), problem);
    assert.ok(problem.includes('appmanifest_3260140.acf'), problem);
    assert.ok(problem.includes('流亡黯道2'), problem);
  });

  check('launchGame uses matching appId for Taiwan, global, and fallback', () => {
    assert.equal(steamLaunchUrl(twSteamDir), 'steam://rungameid/3260140');
    assert.equal(steamLaunchUrl(intlSteamDir), 'steam://rungameid/2694490');
    assert.equal(steamLaunchUrl(fallbackTwDir), 'steam://rungameid/2694490');

    const twCalls = captureLaunch(twSteamDir, 'steam');
    assert.equal(twCalls.length, 1);
    assert.deepEqual(twCalls[0].args, ['/c', 'start', '', 'steam://rungameid/3260140']);

    const intlCalls = captureLaunch(intlSteamDir, 'steam');
    assert.equal(intlCalls.length, 1);
    assert.deepEqual(intlCalls[0].args, ['/c', 'start', '', 'steam://rungameid/2694490']);

    const fallbackCalls = captureLaunch(fallbackTwDir, 'steam');
    assert.equal(fallbackCalls.length, 1);
    assert.deepEqual(fallbackCalls[0].args, ['/c', 'start', '', 'steam://rungameid/2694490']);
  });

  check('Standalone global and Taiwan readBuild and launchGame', () => {
    assert.equal(inspectFolder(intlStandaloneDir)?.edition, 'standalone');
    assert.equal(inspectFolder(twStandaloneDir)?.edition, 'standalone');
    assert.equal(readBuild(intlStandaloneDir, 'standalone'), '400001');
    assert.equal(readBuild(twStandaloneDir, 'standalone'), '400002');

    const calls = captureLaunch(twStandaloneDir, 'standalone');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, join(twStandaloneDir, 'PathOfExile.exe'));
    assert.equal(calls[0].options.cwd, twStandaloneDir);
  });

  check('findInstalls discovers global/Taiwan Steam and global/Taiwan standalone', () => {
    process.env['ProgramFiles(x86)'] = root;
    const found = findInstalls();
    const has = (edition, dir) => {
      const want = realpathSync(dir).toLowerCase();
      return found.some(item => item.edition === edition && item.path.toLowerCase() === want);
    };
    assert.ok(has('steam', intlSteamDir), 'missing international Steam install');
    assert.ok(has('steam', twSteamDir), 'missing Taiwan Steam install');
    assert.ok(has('standalone', intlStandaloneDir), 'missing international standalone install');
    assert.ok(has('standalone', twStandaloneDir), 'missing Taiwan standalone install');
  });

  check('findInstalls falls back to scanning steamapps\\common\\流亡黯道2 without manifest', () => {
    process.env['ProgramFiles(x86)'] = fallbackRoot;
    const found = findInstalls();
    const want = realpathSync(fallbackTwDir).toLowerCase();
    assert.ok(
      found.some(item => item.edition === 'steam' && item.path.toLowerCase() === want),
      'missing fallback steamapps\\common\\流亡黯道2 install',
    );
  });
} finally {
  if (originalProgramFilesX86 === undefined) delete process.env['ProgramFiles(x86)'];
  else process.env['ProgramFiles(x86)'] = originalProgramFilesX86;
  rmSync(root, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nall game tests passed');
