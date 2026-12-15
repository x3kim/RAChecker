// Games tab collection indicator & filter: verifies owned flag, owned/missing
// filtering in getGamesByConsole / countGamesByConsole / searchGames, and
// distinct per-console counts in getOwnedCountsByConsole.
// RA_DATA_DIR points at a throwaway dir BEFORE importing db.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDataDir = mkdtempSync(join(tmpdir(), 'ra-games-owned-test-'));
process.env.RA_DATA_DIR = tempDataDir;

let db;
before(async () => {
  db = await import('../src/db.js');

  db.upsertConsole({ id: 7, name: 'NES', short_code: 'NES', icon_url: '', active: 1, is_game_system: 1, hash_method: 'file' });
  db.upsertConsole({ id: 3, name: 'SNES', short_code: 'SNES', icon_url: '', active: 1, is_game_system: 1, hash_method: 'file' });

  db.replaceConsoleGames(7, [
    { ID: 101, Title: 'Super Mario Bros.', ImageIcon: '/101.png', NumAchievements: 20, Points: 200, NumLeaderboards: 0, Hashes: ['aaa'] },
    { ID: 102, Title: 'The Legend of Zelda', ImageIcon: '/102.png', NumAchievements: 30, Points: 350, NumLeaderboards: 0, Hashes: ['bbb'] },
    { ID: 103, Title: 'Metroid', ImageIcon: '/103.png', NumAchievements: 25, Points: 250, NumLeaderboards: 0, Hashes: ['ccc'] },
  ]);
  db.replaceConsoleGames(3, [
    { ID: 201, Title: 'Super Mario World', ImageIcon: '/201.png', NumAchievements: 40, Points: 500, NumLeaderboards: 0, Hashes: ['ddd'] },
  ]);
  db.backfillTitleNorm();

  // Two copies of Super Mario Bros. (id 101) matched, one no_match pointing nowhere,
  // and one non-match row with match_game_id=103 (must NOT count as owned).
  db.upsertLibraryItem({ path: 'D:\\ROMs\\NES\\smb_us.nes', inner_path: '', size: 1, mtime: 1, console_id: 7, status: 'match', match_game_id: 101 });
  db.upsertLibraryItem({ path: 'D:\\ROMs\\NES\\smb_eu.nes', inner_path: '', size: 1, mtime: 1, console_id: 7, status: 'match', match_game_id: 101 });
  db.upsertLibraryItem({ path: 'D:\\ROMs\\NES\\metroid_hack.nes', inner_path: '', size: 1, mtime: 1, console_id: 7, status: 'no_match', match_game_id: 103 });
  db.upsertLibraryItem({ path: 'D:\\ROMs\\SNES\\smw.sfc', inner_path: '', size: 1, mtime: 1, console_id: 3, status: 'match', match_game_id: 201 });
});

after(() => { try { rmSync(tempDataDir, { recursive: true, force: true }); } catch { /* win locks */ } });

test('getGamesByConsole attaches owned boolean and filters owned/missing', () => {
  const all = db.getGamesByConsole(7, { sort: 'title' });
  assert.equal(db.countGamesByConsole(7), 3);
  assert.deepEqual(
    all.map((g) => [g.id, g.owned]),
    [[103, false], [101, true], [102, false]],
  );

  const owned = db.getGamesByConsole(7, { owned: 'owned' });
  assert.equal(db.countGamesByConsole(7, { owned: 'owned' }), 1);
  assert.deepEqual(owned.map((g) => g.id), [101]);
  assert.equal(owned[0].owned, true);

  const missing = db.getGamesByConsole(7, { owned: 'missing', sort: 'title' });
  assert.equal(db.countGamesByConsole(7, { owned: 'missing' }), 2);
  assert.deepEqual(missing.map((g) => g.id), [103, 102]);
  assert.equal(missing.every((g) => g.owned === false), true);
});

test('getGamesByConsole combines search query q with owned filter', () => {
  assert.equal(db.countGamesByConsole(7, { q: 'Mario', owned: 'owned' }), 1);
  assert.equal(db.countGamesByConsole(7, { q: 'Mario', owned: 'missing' }), 0);
  assert.equal(db.countGamesByConsole(7, { q: 'Zelda', owned: 'missing' }), 1);
});

test('searchGames attaches owned flag and filters by owned/missing', () => {
  const all = db.searchGames('Super Mario');
  assert.deepEqual(all.map((g) => [g.id, g.owned]), [[201, true], [101, true]]);

  const missingMario = db.searchGames('Super Mario', { owned: 'missing' });
  assert.equal(missingMario.length, 0);

  const missingZelda = db.searchGames('Zelda', { owned: 'missing' });
  assert.deepEqual(missingZelda.map((g) => [g.id, g.owned]), [[102, false]]);

  const ownedZelda = db.searchGames('Zelda', { owned: 'owned' });
  assert.equal(ownedZelda.length, 0);
});

test('getOwnedCountsByConsole counts distinct matched games per console', () => {
  const counts = db.getOwnedCountsByConsole();
  assert.equal(counts.get(7), 1); // 101 matched twice -> still 1 game
  assert.equal(counts.get(3), 1);
});
