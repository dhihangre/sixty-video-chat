// Game rules. The server owns every game, so neither player can cheat.
const LAUGH_MS = 45000;
const KINDS = ['tictactoe', 'four', 'rps', 'this', 'laugh'];
const THIS = [
  ['Beach holiday', 'Mountain cabin'], ['Early bird', 'Night owl'], ['Sweet', 'Salty'], ['Cats', 'Dogs'],
  ['Text me', 'Call me'], ['Time travel', 'Mind reading'], ['Always too hot', 'Always too cold'], ['Tea', 'Coffee'],
  ['Cinema', 'Sofa and a film'], ['Big city', 'Small town'], ['Never sleep again', 'Never eat again'], ['Sing in public', 'Dance in public'],
  ['Window seat', 'Aisle seat'], ['Give up music', 'Give up films'], ['Space trip', 'Deep sea trip'], ['Plan everything', 'Plan nothing'],
  ['Pizza forever', 'Noodles forever'], ['Meet your past self', 'Meet your future self'], ['Fly', 'Be invisible'], ['Rain', 'Sunshine'],
];
const TTT = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const FOUR = [];
for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
  const l = [0, 1, 2, 3].map(i => [r + dr * i, c + dc * i]);
  if (l.every(([y, x]) => y < 6 && x >= 0 && x < 7)) FOUR.push(l.map(([y, x]) => y * 7 + x));
}

// Players are 0 and 1. host sent the invitation.
const invite = (kind, host) => KINDS.includes(kind) ? { kind, host, phase: 'invited', round: 0, score: [0, 0] } : null;

function begin(g, onTimeout) {
  clearTimeout(g.timer);
  g.phase = 'playing';
  g.winner = null;               // 0, 1 or 'draw'
  g.win = [];
  g.picks = [null, null];
  g.turn = (g.host + g.round) % 2;
  g.board = Array(g.kind === 'four' ? 42 : 9).fill(null);
  if (g.kind === 'this') {
    if (!g.deck || !g.deck.length) g.deck = THIS.map((_, i) => i).sort(() => Math.random() - 0.5);
    g.q = g.deck.pop();
  }
  if (g.kind === 'laugh') {
    g.endsAt = Date.now() + LAUGH_MS;
    g.timer = setTimeout(() => { finish(g, 'draw'); onTimeout(); }, LAUGH_MS);
  }
  g.round++;
}

function finish(g, winner) {
  clearTimeout(g.timer);
  g.phase = 'over';
  g.winner = winner;
  if (winner !== 'draw') g.score[winner]++;
}

// Returns true when the move was allowed.
function move(g, p, v) {
  if (g.phase !== 'playing') return false;
  if (g.kind === 'laugh') { finish(g, 1 - p); return true; }
  if (!Number.isInteger(v) || v < 0) return false;
  if (g.kind === 'rps' || g.kind === 'this') {
    if (v >= (g.kind === 'rps' ? 3 : 2) || g.picks[p] !== null) return false;
    g.picks[p] = v;
    const [a, b] = g.picks;
    if (a === null || b === null) return true;
    if (g.kind === 'rps') finish(g, a === b ? 'draw' : (a - b + 3) % 3 === 1 ? 0 : 1);
    else { finish(g, 'draw'); if (a === b) { g.score[0]++; g.score[1]++; } }
    return true;
  }
  if (g.turn !== p) return false;
  let cell = v;
  if (g.kind === 'four') {
    if (v > 6) return false;
    cell = 35 + v;
    while (cell >= 0 && g.board[cell] !== null) cell -= 7;
  }
  if (cell < 0 || cell >= g.board.length || g.board[cell] !== null) return false;
  g.board[cell] = p;
  const line = (g.kind === 'four' ? FOUR : TTT).find(l => l.every(i => g.board[i] === p));
  if (line) { g.win = line; finish(g, p); }
  else if (g.board.every(x => x !== null)) finish(g, 'draw');
  else g.turn = 1 - p;
  return true;
}

// What one player may see. A hidden pick is never sent early.
function view(g, p) {
  const o = { kind: g.kind, phase: g.phase, mine: g.host === p, score: [g.score[p], g.score[1 - p]], round: g.round };
  if (g.phase === 'invited') return o;
  o.result = g.winner === null ? null : g.winner === 'draw' ? 'draw' : g.winner === p ? 'win' : 'lose';
  if (g.kind === 'tictactoe' || g.kind === 'four') {
    o.turn = g.turn === p;
    o.board = g.board.map(x => x === null ? 0 : x === p ? 1 : 2);
    o.win = g.win;
  }
  if (g.kind === 'rps' || g.kind === 'this') {
    o.you = g.picks[p];
    o.themReady = g.picks[1 - p] !== null;
    o.them = g.phase === 'over' ? g.picks[1 - p] : null;
  }
  if (g.kind === 'this') o.options = THIS[g.q];
  if (g.kind === 'laugh') o.left = Math.max(0, g.endsAt - Date.now());
  return o;
}

module.exports = { invite, begin, move, view };
