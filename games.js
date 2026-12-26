// Game rules. The server owns every game, so neither player can cheat.
const LAUGH_MS = 45000;
const KINDS = ['tictactoe', 'four', 'rps', 'this', 'laugh', 'compat'];
const THIS = [
  ['Beach holiday', 'Mountain cabin'], ['Early bird', 'Night owl'], ['Sweet', 'Salty'], ['Cats', 'Dogs'],
  ['Text me', 'Call me'], ['Time travel', 'Mind reading'], ['Always too hot', 'Always too cold'], ['Tea', 'Coffee'],
  ['Cinema', 'Sofa and a film'], ['Big city', 'Small town'], ['Never sleep again', 'Never eat again'], ['Sing in public', 'Dance in public'],
  ['Window seat', 'Aisle seat'], ['Give up music', 'Give up films'], ['Space trip', 'Deep sea trip'], ['Plan everything', 'Plan nothing'],
  ['Pizza forever', 'Noodles forever'], ['Meet your past self', 'Meet your future self'], ['Fly', 'Be invisible'], ['Rain', 'Sunshine'],
];
// Compatibility: two humour, two personality and one wildcard question.
const HUMOUR = [
  ['What makes you laugh most?', ['Dad jokes', 'Dark humour', 'Silly videos', 'Awkward silence']],
  ['Your friend trips in public. You\u2026', ['Laugh first', 'Help first', 'Rate it out of 10', 'Don\u2019t know them']],
  ['Funniest animal?', ['Goose', 'Cat', 'Llama', 'Seagull']],
  ['Someone waves at you by mistake. You\u2026', ['Wave back', 'Look behind you', 'Panic', 'Make a new friend']],
  ['Best reply to a long message?', ['A meme', '\u201Ck\u201D', 'A longer message', 'A voice note']],
];
const PERSONALITY = [
  ['Perfect Friday night?', ['Big party', 'Dinner with friends', 'Games at home', 'Asleep by ten']],
  ['Your phone battery is usually\u2026', ['Full', 'About half', 'At 2%', 'Dead']],
  ['At a party, you are\u2026', ['Dancing', 'Talking in the kitchen', 'With the pet', 'Already home']],
  ['When do you pack for a trip?', ['A week early', 'The night before', 'On the way out', 'Pack?']],
  ['Unread messages?', ['Zero', 'A few', 'Hundreds', 'I don\u2019t look']],
];
const WILD = [
  ['Zombies are here. Your plan?', ['Fight', 'Hide', 'Run', 'Join them']],
  ['One food forever?', ['Pizza', 'Noodles', 'Rice', 'Tacos']],
  ['Pick a superpower.', ['Flying', 'Invisibility', 'Time travel', 'Talking to animals']],
  ['Which is the worst crime?', ['Pineapple pizza', 'Loud chewing', 'Spoilers', 'Slow walking']],
];
const mix = a => a.map(x => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const any = a => a[Math.floor(Math.random() * a.length)];

function verdict(same) { // same: five true/false answers in question order
  const n = same.filter(Boolean).length;
  const humour = same[0] + same[2], person = same[1] + same[3];
  const score = [23, 41, 58, 74, 88, 95][n] + Math.floor(Math.random() * 9) - 4;
  return { score, lines: [
    [any(['Nobody gets each other\u2019s jokes', 'Laughing at completely different things']), 'Nearly the same humour', 'Same humour'][humour],
    [any(['Opposite personalities', 'From two different planets']), 'Different, but it works', any(['Basically the same person', 'Twins separated at birth'])][person],
    n >= 4 ? any(['Potential best friends', 'Future partners in crime']) : n >= 2 ? any(['Would survive a road trip', 'Great team, terrible planners']) : any(['Would argue over pizza', 'A sitcom waiting to happen']),
  ] };
}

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
  if (g.kind === 'compat') {
    const h = mix(HUMOUR), p = mix(PERSONALITY);
    g.qs = [h[0], p[0], h[1], p[1], any(WILD)];
    g.same = [];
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
  if (g.kind === 'compat') {
    if (v > 3 || g.picks[p] !== null) return false;
    g.picks[p] = v;
    if (g.picks[1 - p] === null) return true;
    g.same.push(g.picks[0] === g.picks[1]);
    g.picks = [null, null];
    if (g.same.length === 5) { g.final = verdict(g.same); finish(g, 'draw'); }
    return true;
  }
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
  if (g.kind === 'compat') {
    o.same = g.same;
    if (g.phase === 'over') o.final = g.final;
    else { [o.question, o.options] = g.qs[g.same.length]; o.you = g.picks[p]; }
  }
  if (g.kind === 'this') o.options = THIS[g.q];
  if (g.kind === 'laugh') o.left = Math.max(0, g.endsAt - Date.now());
  return o;
}

module.exports = { invite, begin, move, view };
