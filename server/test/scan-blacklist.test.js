// Subfolder blacklist for scans: verifies that bare folder names, relative
// subpaths, and full directory paths are skipped by both walk() and
// direct processFile() (used by events watch mode).
// RA_DATA_DIR points at a throwaway dir BEFORE importing scanner.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempRoot = mkdtempSync(join(tmpdir(), 'ra-blacklist-test-'));
const tempDataDir = join(tempRoot, 'data');
const romRoot = join(tempRoot, 'roms');
mkdirSync(tempDataDir, { recursive: true });
process.env.RA_DATA_DIR = tempDataDir;

let Scanner;
before(async () => {
  const mod = await import('../src/scanner.js');
  Scanner = mod.Scanner;

  // Build a representative ROM tree:
  // roms/NES/mario.nes               (kept)
  // roms/NES/BIOS/disksys.rom        (skipped via bare name "bios")
  // roms/SNES/Beta/proto.sfc         (skipped via relative subpath "SNES/Beta")
  // roms/NES/Beta/kept_beta.nes      (kept! only SNES/Beta was blacklisted)
  // roms/GBA/Hacks/kaizo.gba         (skipped via absolute path)
  // roms/GBA/Hacks/Deep/sub.gba      (skipped via absolute path ancestor)
  // roms/GBA/minish.gba              (kept)
  for (const rel of [
    'NES',
    join('NES', 'BIOS'),
    join('NES', 'Beta'),
    join('SNES', 'Beta'),
    join('GBA', 'Hacks', 'Deep'),
  ]) {
    mkdirSync(join(romRoot, rel), { recursive: true });
  }
  for (const rel of [
    join('NES', 'mario.nes'),
    join('NES', 'BIOS', 'disksys.rom'),
    join('NES', 'Beta', 'kept_beta.nes'),
    join('SNES', 'Beta', 'proto.sfc'),
    join('GBA', 'Hacks', 'kaizo.gba'),
    join('GBA', 'Hacks', 'Deep', 'sub.gba'),
    join('GBA', 'minish.gba'),
  ]) {
    writeFileSync(join(romRoot, rel), Buffer.from('test-rom'));
  }
});

after(() => { try { rmSync(tempRoot, { recursive: true, force: true }); } catch { /* win locks */ } });

test('Scanner.walk skips bare names, relative subpaths, and absolute paths', async () => {
  const sc = new Scanner({
    rootPath: romRoot,
    scanId: null,
    blacklist: ['bios', 'SNES\\Beta', join(romRoot, 'GBA', 'Hacks')],
  });

  const found = [];
  for await (const f of sc.walk(romRoot)) found.push(f);
  found.sort();

  assert.deepEqual(found, [
    join(romRoot, 'GBA', 'minish.gba'),
    join(romRoot, 'NES', 'Beta', 'kept_beta.nes'),
    join(romRoot, 'NES', 'mario.nes'),
  ].sort());
});

test('Scanner.isBlacklistedPath and processFile block files inside blacklisted folders', async () => {
  const results = [];
  const sc = new Scanner({
    rootPath: romRoot,
    scanId: null,
    blacklist: ['BIOS', 'SNES/Beta', join(romRoot, 'GBA', 'Hacks')],
    emit: (ev, d) => { if (ev === 'result') results.push(d); },
  });

  assert.equal(sc.isBlacklistedPath(join(romRoot, 'NES', 'BIOS', 'disksys.rom')), true);
  assert.equal(sc.isBlacklistedPath(join(romRoot, 'SNES', 'Beta', 'proto.sfc')), true);
  assert.equal(sc.isBlacklistedPath(join(romRoot, 'GBA', 'Hacks', 'Deep', 'sub.gba')), true);
  assert.equal(sc.isBlacklistedPath(join(romRoot, 'NES', 'Beta', 'kept_beta.nes')), false);
  assert.equal(sc.isBlacklistedPath(join(romRoot, 'NES', 'mario.nes')), false);

  await sc.processFile(join(romRoot, 'NES', 'BIOS', 'disksys.rom'));
  await sc.processFile(join(romRoot, 'SNES', 'Beta', 'proto.sfc'));
  await sc.processFile(join(romRoot, 'GBA', 'Hacks', 'Deep', 'sub.gba'));
  assert.equal(results.length, 0, 'blacklisted paths produce no scan results');
});
