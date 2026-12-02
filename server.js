/* Lowest Wins game server. No dependencies: run with `node server.js`. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const LW = require('./engine.js');

const PORT = process.env.PORT || 3000;
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/engine.js': 'engine.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const CODECH = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TURN = new Set(LW.TURN);
const SKIP_AFTER = 30000; // a player offline this long on their turn can be skipped
const rooms = new Map();

const newId = () => crypto.randomBytes(9).toString('base64url');
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
function cleanSet(s) {
  s = s || {};
  const num = (v, d, lo, hi) => { v = parseInt(v, 10); return isNaN(v) ? d : Math.max(lo, Math.min(hi, v)); };
  return { j: num(s.j, 11, -20, 50), q: num(s.q, 12, -20, 50), k: num(s.k, 13, -20, 50), min: num(s.min, 4, 0, 20), help: s.help !== false, last: s.last !== false };
}
function newCode() {
  for (let t = 0; t < 100; t++) {
    let c = ''; for (let i = 0; i < 4; i++) c += CODECH[crypto.randomInt(CODECH.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('No free game codes right now. Try again.');
}

/* ---------- what each player is allowed to see ---------- */
const face = c => ({ id: c.id, r: c.r, s: c.s });
function viewGame(g, pid) {
  const vi = g.players.findIndex(p => p.uid === pid), me = vi >= 0 ? g.players[vi] : null;
  const mine = vi === g.cur && !g.over;
  const sees = c => g.over || (me && me.known[c.id]);
  return {
    deal: g.deal, set: g.set, cur: g.cur, start: g.start, turns: g.turns, called: g.called, left: g.left,
    stage: g.stage, sel: mine ? g.sel : null, used: g.used ? face(g.used) : null, note: mine ? g.note : '',
    drawn: g.drawn ? (mine ? face(g.drawn) : { x: 1 }) : null,
    peek: mine ? g.peek : null,
    deck: new Array(g.deck.length).fill(0), pile: g.pile.map(face),
    players: g.players.map(p => ({ name: p.name, uid: p.uid, known: {}, seen: 0, hand: p.hand.map(c => (sees(c) ? face(c) : { x: 1 })) })),
    log: g.log.slice(-60), over: g.over, res: g.res, lo: g.lo, peekAt: g.peekAt,
  };
}
const online = room => new Set([...room.clients].map(c => c.pid));
function curOfflineLong(room) {
  if (room.status !== 'play' || !room.g) return false;
  const uid = room.g.players[room.g.cur].uid, since = room.offline[uid];
  return !online(room).has(uid) && since !== undefined && Date.now() - since >= SKIP_AFTER;
}
function view(room, pid) {
  const on = online(room), host = room.seats.find(s => s.id === room.hostId);
  const seated = room.seats.some(s => s.id === pid);
  return {
    code: room.code, status: room.status, you: pid,
    canDeal: seated && room.status !== 'play' && (pid === room.hostId || !on.has(room.hostId)),
    hostName: host ? host.name : '', canSkip: seated && curOfflineLong(room),
    seats: room.seats.map(s => ({ id: s.id, name: s.name, host: s.id === room.hostId, on: on.has(s.id) })),
    round: room.round, tally: Object.values(room.tally), g: room.g ? viewGame(room.g, pid) : null,
  };
}
function broadcast(room) {
  room.last = Date.now();
  for (const c of room.clients) { try { c.res.write('data: ' + JSON.stringify(view(room, c.pid)) + '\n\n'); } catch (e) {} }
}

/* ---------- HTTP helpers ---------- */
function readBody(req) {
  return new Promise((ok, bad) => {
    let d = '';
    req.on('data', ch => { d += ch; if (d.length > 20000) { bad(new Error('Request too large.')); req.destroy(); } });
    req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { bad(new Error('Bad request.')); } });
    req.on('error', bad);
  });
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
const fail = (res, code, msg) => json(res, code, { error: msg });
function seatOf(room, b) { const s = room && room.seats.find(x => x.id === b.pid); return s && s.token === b.token ? s : null; }

/* ---------- API ---------- */
const api = {
  create(b, res) {
    const name = cleanName(b.name); if (!name) return fail(res, 400, 'Type your name first.');
    const code = newCode(), pid = newId(), token = newId(), now = Date.now();
    rooms.set(code, { code, created: now, last: now, hostId: pid, status: 'lobby', seats: [{ id: pid, token, name, at: now }], g: null, tally: {}, round: 0, clients: new Set(), offline: {} });
    json(res, 200, { code, pid, token });
  },
  join(b, res) {
    const room = rooms.get(String(b.code || '').toUpperCase());
    if (!room) return fail(res, 404, 'No game found with that code. Check it with whoever created the game.');
    const s = seatOf(room, b);
    if (s) return json(res, 200, { pid: s.id, token: s.token });
    const name = cleanName(b.name); if (!name) return fail(res, 400, 'Type your name first.');
    if (room.seats.length >= 12) return fail(res, 400, 'That game is full.');
    const pid = newId(), token = newId();
    room.seats.push({ id: pid, token, name, at: Date.now() });
    broadcast(room);
    json(res, 200, { pid, token });
  },
  deal(b, res, room) {
    const s = seatOf(room, b); if (!s) return fail(res, 403, 'You are not in this game.');
    if (room.status === 'play') return fail(res, 400, 'A game is already being played.');
    if (s.id !== room.hostId && online(room).has(room.hostId)) return fail(res, 403, 'Only the host can deal.');
    const seats = room.seats.slice(0, 6); if (seats.length < 2) return fail(res, 400, 'You need at least 2 players.');
    room.g = LW.dealGame(seats.map(x => x.name), cleanSet(b.set), room.round, seats.map(x => x.id));
    room.status = 'play'; room.round++; room.hostId = s.id;
    broadcast(room); json(res, 200, { ok: true });
  },
  act(b, res, room) {
    const s = seatOf(room, b); if (!s) return fail(res, 403, 'You are not in this game.');
    const g = room.g; if (room.status !== 'play' || !g) return fail(res, 400, 'No game is being played.');
    if (g.players[g.cur].uid !== s.id) return fail(res, 400, "It isn't your turn.");
    if (!TURN.has(b.a)) return fail(res, 400, 'Unknown move.');
    const d = b.d || {};
    LW.turnAct(g, b.a, { p: parseInt(d.p, 10), i: parseInt(d.i, 10) });
    if (g.log.length > 200) g.log = g.log.slice(-120);
    if (g.over) { room.status = 'over'; LW.addTally(room.tally, g, p => p.uid); }
    broadcast(room); json(res, 200, { ok: true });
  },
  skip(b, res, room) {
    const s = seatOf(room, b); if (!s) return fail(res, 403, 'You are not in this game.');
    if (!curOfflineLong(room)) return fail(res, 400, 'That player is back, or not away long enough to skip.');
    LW.skipTurn(room.g);
    if (room.g.over) { room.status = 'over'; LW.addTally(room.tally, room.g, p => p.uid); }
    broadcast(room); json(res, 200, { ok: true });
  },
  leave(b, res, room) {
    const s = seatOf(room, b); if (!s) return json(res, 200, { ok: true });
    const inPlay = room.status === 'play' && room.g && room.g.players.some(p => p.uid === s.id);
    if (!inPlay) {
      room.seats = room.seats.filter(x => x !== s);
      if (room.hostId === s.id && room.seats.length) room.hostId = room.seats[0].id;
      if (!room.seats.length) rooms.delete(room.code);
    }
    broadcast(room); json(res, 200, { ok: true });
  },
  ping(b, res, room) { room.last = Date.now(); json(res, 200, { ok: true }); },
};

function stream(req, res, q) {
  const room = rooms.get(String(q.get('code') || '').toUpperCase());
  const s = seatOf(room, { pid: q.get('pid'), token: q.get('token') });
  if (!s) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('No such game'); }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  const client = { res, pid: s.id };
  room.clients.add(client); delete room.offline[s.id];
  broadcast(room);
  req.on('close', () => {
    room.clients.delete(client);
    if (!online(room).has(s.id)) { room.offline[s.id] = Date.now(); setTimeout(() => { if (rooms.has(room.code)) broadcast(room); }, SKIP_AFTER + 1000); }
    broadcast(room);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/stream') return stream(req, res, url.searchParams);
    if (req.method === 'GET' && url.pathname === '/healthz') return json(res, 200, { ok: true, rooms: rooms.size });
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const fn = api[url.pathname.slice(5)]; if (!fn) return fail(res, 404, 'Not found.');
      const b = await readBody(req);
      if (fn === api.create || fn === api.join) return fn(b, res);
      const room = rooms.get(String(b.code || '').toUpperCase());
      if (!room) return fail(res, 404, 'That game no longer exists. The server may have restarted: create a new game.');
      return fn(b, res, room);
    }
    if (req.method === 'GET' && FILES[url.pathname]) {
      const file = path.join(__dirname, FILES[url.pathname]);
      return fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(500); return res.end('Missing file: ' + FILES[url.pathname]); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' }); res.end(data);
      });
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
  } catch (e) { fail(res, 400, e.message || 'Something went wrong.'); }
});

// keep live connections open, and tidy up games nobody has used for 6 hours
setInterval(() => { for (const r of rooms.values()) for (const c of r.clients) { try { c.res.write(': ping\n\n'); } catch (e) {} } }, 25000);
setInterval(() => { const cut = Date.now() - 6 * 3600e3; for (const [k, r] of rooms) if (!r.clients.size && r.last < cut) rooms.delete(k); }, 600000);

server.listen(PORT, () => console.log('Lowest Wins is running on port ' + PORT));
