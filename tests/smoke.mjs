// Maze Chase — smoke tests for the core AI logic embedded in the game HTML.
// Extracts the inline <script> from "Maze Chase.html", evaluates its DOM-free
// core in a vm context, and exercises the ghost targeting + BFS pathfinding.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'Maze Chase.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('FAIL: no inline <script> found'); process.exit(1); }

const context = { console, Math, JSON, Set, Map, Array, Object };
vm.createContext(context);
vm.runInContext(m[1] + '\n;globalThis.__core = (typeof MazeCore !== "undefined") ? MazeCore : module.exports;', context);
const C = context.__core || context.module?.exports;
if (!C) { console.error('FAIL: MazeCore not exported by game script'); process.exit(1); }

let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('FAIL  ' + name); }
}
const inBoundsOpen = t => C.inBounds(t.x, t.y);
const eq = (a, b) => a.x === b.x && a.y === b.y;

console.log('Maze Chase smoke tests');

// --- Maze sanity ---
check('all maze rows have equal length', C.LAYOUT.every(r => r.length === C.COLS));
check('maze contains 4 power pellets', C.LAYOUT.join('').split('').filter(c => c === 'o').length === 4);
check('maze contains pellets', C.LAYOUT.join('').includes('.'));

// --- Each ghost's targeting returns a valid in-bounds tile ---
const player = { x: 9, y: 16 };
const ghostTiles = { chase: { x: 9, y: 8 }, ambush: { x: 9, y: 10 }, patrol: { x: 8, y: 10 }, shy: { x: 10, y: 10 } };
for (const kind of ['chase', 'ambush', 'patrol', 'shy']) {
  const t = C.ghostTarget(kind, 'chase', player, 'left', ghostTiles, ghostTiles[kind]);
  check(kind + ' chase-mode target is in bounds (' + t.x + ',' + t.y + ')', inBoundsOpen(t));
  const s = C.ghostTarget(kind, 'scatter', player, 'left', ghostTiles, ghostTiles[kind]);
  check(kind + ' scatter target is its corner', eq(s, C.SCATTER_CORNERS[kind]) && inBoundsOpen(s));
}

// --- Chase: targets the player's current tile exactly ---
check('chase target = player tile', eq(C.chaseTarget(player), player));

// --- Ambush: exactly 4 tiles ahead of facing ---
check('ambush target = 4 ahead facing right', eq(C.ambushTarget({ x: 5, y: 10 }, 'right'), { x: 9, y: 10 }));
check('ambush target = 4 ahead facing up', eq(C.ambushTarget({ x: 5, y: 10 }, 'up'), { x: 5, y: 6 }));
check('ambush target = 4 ahead facing left', eq(C.ambushTarget({ x: 9, y: 10 }, 'left'), { x: 5, y: 10 }));
check('ambush target = 4 ahead facing down', eq(C.ambushTarget({ x: 5, y: 5 }, 'down'), { x: 5, y: 9 }));

// --- Patrol (Inky vector doubling): target = player + (player - chaseGhost) ---
check('patrol target doubles the chase->player vector',
  eq(C.patrolTarget({ x: 10, y: 10 }, { x: 6, y: 8 }), { x: 14, y: 12 }));

// --- Shy (Clyde logic): player when far, home corner when within ~8 tiles ---
const shyGhost = { x: 2, y: 2 };
check('shy targets player when far away (>8 tiles)',
  eq(C.shyTarget({ x: 16, y: 18 }, shyGhost, C.SCATTER_CORNERS.shy), { x: 16, y: 18 }));
check('shy targets its corner when close (<=8 tiles)',
  eq(C.shyTarget({ x: 4, y: 3 }, shyGhost, C.SCATTER_CORNERS.shy), C.SCATTER_CORNERS.shy));

// --- Pathfinding: valid path between two open tiles ---
const start = { x: 1, y: 1 }, goal = { x: 17, y: 19 };
const path = C.findPath(start, goal, true);
check('BFS findPath returns a non-empty path', Array.isArray(path) && path.length > 1);
check('path starts at start tile', path.length && eq(path[0], start));
check('path ends at goal tile', path.length && eq(path[path.length - 1], goal));
check('every path step is an open tile', path.every(p => C.isOpen(p.x, p.y, true)));
check('every path step is adjacent to the previous one',
  path.every((p, i) => i === 0 || Math.abs(p.x - path[i - 1].x) + Math.abs(p.y - path[i - 1].y) === 1));
check('path has no repeated tiles', new Set(path.map(p => p.x + ',' + p.y)).size === path.length);

// --- No-reverse rule: a ghost heading right must not choose 'left' when alternatives exist ---
const dir = C.chooseGhostDir({ x: 9, y: 4 }, 'right', { x: 17, y: 4 }, null);
check('chooseGhostDir respects the no-reverse rule', dir !== 'left' && !!C.DIRS[dir]);

// --- Hero AI returns a legal direction ---
const pellets = [{ x: 1, y: 1 }, { x: 17, y: 1 }];
const heroDir = C.heroNextDir({ x: 9, y: 16 }, 'left', pellets, []);
check('hero AI returns a valid direction', !!C.DIRS[heroDir]);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
