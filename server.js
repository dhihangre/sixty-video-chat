// Sixty: random 1-to-1 video chat. No npm packages needed.
// Video goes browser to browser (WebRTC). This server pairs people,
// passes connection messages and text, and enforces the one-minute rule.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const games = require('./games');

const PORT = Number(process.env.PORT) || 3000;
const LOCK_MS = (Number(process.env.LOCK_SECONDS) || 60) * 1000; // minimum chat length
const CONNECT_MS = 20000;      // give up on a video link that never connects
const GRACE_MS = 8000;         // allow short network drops
const REMATCH_MS = 10000;      // avoid the same person for this long
const BAN_REPORTS = Number(process.env.BAN_REPORTS) || 3; // different reporters in 24h
const DAY = 24 * 60 * 60 * 1000;
// Number of proxies in front of the app. 0 = don't trust X-Forwarded-For.
const TRUST_PROXY = Number(process.env.TRUST_PROXY) || 0;
const ICE = process.env.ICE_SERVERS
  ? JSON.parse(process.env.ICE_SERVERS)
  : [{ urls: 'stun:stun.l.google.com:19302' }];
const FORCE_RELAY = process.env.FORCE_RELAY === '1'; // needs a TURN server

const ASSETS = { '/filters.js': 'text/javascript; charset=utf-8', '/face.json': 'application/json' };
const users = new Map();     // session id -> user
const cooldown = new Map();  // browser id -> time they may match again
const blocked = new Map();   // "browserA|browserB" -> expiry
const reports = new Map();   // browser id or ip -> Map(reporter -> time)
const bans = new Map();      // browser id or ip -> expiry
const rid = () => crypto.randomBytes(18).toString('base64url');
const pairKey = (a, b) => [a.cid, b.cid].sort().join('|');

function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  if (TRUST_PROXY) return xff[xff.length - TRUST_PROXY] || null;
  // Behind an unconfigured proxy everybody shares one address, so don't use it.
  return xff.length ? null : req.socket.remoteAddress;
}

function send(u, type, data = {}) {
  const msg = `data: ${JSON.stringify({ type, ...data })}\n\n`;
  if (u.res) u.res.write(msg);
  else if (u.buffer.length < 200) u.buffer.push(msg);
}

function endPair(pair, leaver, reason) {
  if (pair.over) return;
  pair.over = true;
  clearTimeout(pair.timer);
  if (pair.game) clearTimeout(pair.game.timer);
  for (const u of [pair.a, pair.b]) {
    u.pair = null;
    u.state = 'idle';
    if (u !== leaver) send(u, 'ended', { reason });
  }
}

function showGame(p) {
  if (p.over) return;
  [p.a, p.b].forEach((u, i) => send(u, 'game', { game: p.game ? games.view(p.game, i) : null }));
}

function play(p, i, m) {
  const g = p.game, them = i ? p.a : p.b;
  if (m.op === 'invite') {
    if (g && g.phase !== 'invited') return showGame(p);
    // Both asked for the same game at once: just start it.
    if (g && g.host !== i && g.kind === m.kind) return play(p, i, { op: 'accept' });
    if (g && g.host !== i) return showGame(p);
    p.game = games.invite(m.kind, i) || g;
  } else if (!g) return;
  else if (m.op === 'accept' && g.phase === 'invited' && g.host !== i) games.begin(g, () => showGame(p));
  else if (m.op === 'again' && g.phase === 'over') games.begin(g, () => showGame(p));
  else if (m.op === 'move') { if (!games.move(g, i, m.v)) return; }
  else if (m.op === 'close') {
    clearTimeout(g.timer);
    p.game = null;
    send(them, 'gameclosed', { declined: g.phase === 'invited' && g.host !== i });
  } else return;
  showGame(p);
}

const isLocked = p => !p.unlockAt || Date.now() < p.unlockAt;

function find(u) {
  if (u.pair) return;
  u.state = 'waiting';
  u.since = Date.now();
  const until = cooldown.get(u.cid) || 0;
  send(u, 'waiting', { cooldown: Math.max(0, until - Date.now()) });
  match();
}

function match() {
  const now = Date.now();
  const q = [...users.values()]
    .filter(u => u.state === 'waiting' && u.res && (cooldown.get(u.cid) || 0) <= now)
    .sort((x, y) => x.since - y.since);
  while (q.length > 1) {
    const a = q.shift();
    const i = q.findIndex(b => {
      if (blocked.has(pairKey(a, b))) return false;
      const recent = a.last === b.id || b.last === a.id;
      return !recent || now - Math.max(a.since, b.since) > REMATCH_MS;
    });
    if (i < 0) continue;
    const b = q.splice(i, 1)[0];
    const pair = { id: rid(), a, b, unlockAt: 0, over: false };
    a.pair = b.pair = pair;
    a.state = b.state = 'chatting';
    a.last = b.id; b.last = a.id;
    pair.timer = setTimeout(() => endPair(pair, null, 'noconnect'), CONNECT_MS);
    send(a, 'matched', { pair: pair.id, caller: true });
    send(b, 'matched', { pair: pair.id, caller: false });
  }
}

function drop(u) {
  if (!users.delete(u.id)) return;
  clearTimeout(u.dropTimer);
  const p = u.pair;
  if (p) {
    // Closing the tab early doesn't beat the timer: they wait out the rest.
    if (isLocked(p)) cooldown.set(u.cid, p.unlockAt || Date.now() + LOCK_MS);
    endPair(p, u, 'left');
  }
  if (u.res) u.res.end();
}

function report(u) {
  const bad = u.pair.a === u ? u.pair.b : u.pair.a;
  const now = Date.now();
  blocked.set(pairKey(u, bad), now + DAY);
  let banned = false;
  for (const key of new Set([bad.cid, bad.ip].filter(Boolean))) {
    const by = reports.get(key) || new Map();
    by.set(u.ip || u.cid, now);
    reports.set(key, by);
    if (by.size >= BAN_REPORTS) { bans.set(key, now + DAY); banned = true; }
  }
  u.reported = bad.cid.slice(0, 8);
  console.log(JSON.stringify({ event: 'report', at: new Date(now), against: u.reported, banned }));
  endPair(u.pair, u, 'left');
  if (banned) { send(bad, 'banned'); drop(bad); }
}

function act(u, m) {
  const p = u.pair;
  const live = p && m.pair === p.id;
  const other = live && (p.a === u ? p.b : p.a);
  switch (m.type) {
    case 'find': return find(u);
    case 'skip':
    case 'stop':
      if (p) {
        // The rule is enforced here, so editing the page can't bypass it.
        if (isLocked(p)) return send(u, 'locked', { left: p.unlockAt ? p.unlockAt - Date.now() : LOCK_MS });
        endPair(p, u, 'left');
      }
      if (m.type === 'skip') return find(u);
      u.state = 'idle';
      return;
    case 'report': if (live) report(u); return;   // never locked
    case 'reason':
      if (u.reported) console.log(JSON.stringify({ event: 'reason', against: u.reported, reason: String(m.data).slice(0, 40) }));
      u.reported = null;
      return;
    case 'up':
      if (live && !p.unlockAt) {
        clearTimeout(p.timer);
        p.unlockAt = Date.now() + LOCK_MS;
        for (const x of [p.a, p.b]) send(x, 'started', { ms: LOCK_MS });
      }
      return;
    case 'lost': if (live) endPair(p, null, 'lost'); return;
    case 'signal': if (live) send(other, 'signal', { pair: p.id, data: m.data }); return;
    case 'typing': if (live) send(other, 'typing', { on: !!m.data }); return;
    case 'game':
      if (live && p.unlockAt && m.data && typeof m.data === 'object') play(p, p.a === u ? 0 : 1, m.data);
      return;
    case 'text': {
      const text = String(m.data || '').trim().slice(0, 500);
      if (live && text) send(other, 'text', { text });
      return;
    }
    case 'bye': return drop(u);
  }
}

function readJson(req) {
  return new Promise((ok, fail) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => {
      body += c;
      if (body.length > 65536) { fail(new Error('too big')); req.destroy(); }
    });
    req.on('end', () => {
      try { const j = JSON.parse(body || '{}'); ok(j && typeof j === 'object' ? j : {}); } catch (e) { fail(e); }
    });
    req.on('error', fail);
  });
}

const json = (res, code, obj, headers = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(self), microphone=(self)',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src blob:; frame-ancestors 'none'",
      });
      return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && ASSETS[url.pathname]) {
      res.writeHead(200, { 'Content-Type': ASSETS[url.pathname], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(__dirname, url.pathname.slice(1))).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/stats') return json(res, 200, { online: users.size });

    if (req.method === 'POST' && url.pathname === '/api/join') {
      await readJson(req);
      const old = /(?:^|;\s*)sixty=([\w-]{24})/.exec(req.headers.cookie || '');
      const cid = old ? old[1] : rid();
      const ip = clientIp(req);
      const now = Date.now();
      if ([cid, ip].some(k => (bans.get(k) || 0) > now)) return json(res, 403, { error: 'banned' });
      if (users.size >= 5000) return json(res, 503, { error: 'full' });
      const u = { id: rid(), cid, ip, res: null, buffer: [], state: 'idle', pair: null, since: 0, last: null, hits: 0 };
      users.set(u.id, u);
      u.dropTimer = setTimeout(() => drop(u), GRACE_MS);
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return json(res, 200, { id: u.id, ice: ICE, relay: FORCE_RELAY }, {
        'Set-Cookie': `sixty=${cid}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`,
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      const u = users.get(url.searchParams.get('id'));
      if (!u) return json(res, 404, { error: 'gone' });
      clearTimeout(u.dropTimer);
      if (u.res) u.res.end();
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1000\n\n');
      u.res = res;
      u.buffer.splice(0).forEach(m => res.write(m));
      req.on('close', () => {
        if (u.res !== res) return;
        u.res = null;
        u.dropTimer = setTimeout(() => drop(u), GRACE_MS);
      });
      return match();
    }

    if (req.method === 'POST' && url.pathname === '/api/act') {
      const m = await readJson(req);
      const u = users.get(m.id);
      if (!u) return json(res, 404, { error: 'gone' });
      if (++u.hits > 150 && m.type !== 'report' && m.type !== 'bye') return json(res, 429, { error: 'slow down' });
      act(u, m);
      return json(res, 200, {});
    }
    json(res, 404, { error: 'not found' });
  } catch {
    if (!res.headersSent) json(res, 400, { error: 'bad request' });
  }
});

setInterval(match, 1000).unref();
setInterval(() => { for (const u of users.values()) u.hits = 0; }, 10000).unref();
setInterval(() => { for (const u of users.values()) if (u.res) u.res.write(': hi\n\n'); }, 15000).unref();
setInterval(() => {
  const now = Date.now();
  for (const m of [cooldown, blocked, bans]) for (const [k, t] of m) if (t <= now) m.delete(k);
  for (const [k, by] of reports) {
    for (const [r, t] of by) if (now - t > DAY) by.delete(r);
    if (!by.size) reports.delete(k);
  }
}, 60000).unref();

server.listen(PORT, () => console.log(`Sixty is running: http://localhost:${PORT}`));
