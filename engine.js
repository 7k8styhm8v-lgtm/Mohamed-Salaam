/* Lowest Wins: game rules, shared by the server and the browser. */
(function (root, factory) {
  const E = factory();
  if (typeof module === 'object' && module.exports) module.exports = E;
  else root.LW = E;
})(typeof self !== 'undefined' ? self : this, function () {
  const SU = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };
  const RK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const RN = { J: 'Jack', Q: 'Queen', K: 'King' };
  const TURN = ['draw', 'take', 'cancel', 'drop', 'power', 'skip', 'back', 'got', 'call-now', 'end', 'end-call', 'slot'];

  const lab = c => (c && c.r !== undefined ? String(c.r) + (SU[c.s] || '') : '?');
  const royal = c => !!c && (c.r === 'J' || c.r === 'Q' || c.r === 'K');

  function rnd(n) {
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n;
      }
    } catch (e) {}
    try { if (typeof require === 'function') return require('crypto').randomInt(n); } catch (e) {}
    return Math.floor(Math.random() * n);
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function val(c, set) {
    if (c.r === 'A') return 1; if (c.r === '10') return 0;
    if (c.r === 'J') return +set.j || 0; if (c.r === 'Q') return +set.q || 0; if (c.r === 'K') return +set.k || 0;
    return +c.r || 0;
  }
  function total(g, P) { return P.hand.reduce((a, c) => a + val(c, g.set), 0); }
  function uniq(list) {
    const out = [];
    list.forEach((x, i) => { let nm = String(x || '').trim().slice(0, 14) || ('Player ' + (i + 1)); const b = nm; let k = 2; while (out.includes(nm)) nm = b + ' ' + (k++); out.push(nm); });
    return out;
  }
  function addLog(g, x, by) { g.log.push({ x, by }); }

  function dealGame(names, set, start, uids) {
    const deck = []; let id = 0;
    for (const s of 'SHDC') for (const r of RK) deck.push({ id: id++, r, s });
    shuffle(deck);
    const players = uniq(names).map((name, i) => ({ name, uid: uids ? uids[i] : null, hand: [], known: {}, seen: 0 }));
    for (let k = 0; k < 4; k++) for (const p of players) p.hand.push(deck.pop());
    for (const p of players) { p.known[p.hand[0].id] = 1; p.known[p.hand[3].id] = 1; }
    const n = players.length, st = ((start % n) + n) % n;
    const g = { deal: Date.now().toString(36) + rnd(1e6).toString(36), set: Object.assign({}, set), players, deck, pile: [], cur: st, start: st, turns: 0, called: null, left: 0, stage: 'choose', drawn: null, sel: null, peek: null, used: null, note: '', log: [], peekAt: st, over: false, res: null, lo: 0 };
    addLog(g, 'Cards shuffled and dealt. ' + players[st].name + ' goes first.', -1);
    return g;
  }
  function pub(g, c) { for (const p of g.players) p.known[c.id] = 1; }
  function toPile(g, c) { g.pile.push(c); pub(g, c); }
  function drawCard(g) {
    if (!g.deck.length) {
      const top = g.pile.pop();
      for (const c of g.pile) for (const p of g.players) delete p.known[c.id];
      g.deck = shuffle(g.pile); g.pile = top ? [top] : [];
      addLog(g, 'The deck ran out, so the pile was shuffled into a new deck.', -1);
    }
    return g.deck.pop();
  }
  const canDraw = g => g.deck.length > 0 || g.pile.length > 1;
  const canCall = (g, extra) => g.called === null && g.turns + extra >= g.set.min * g.players.length;
  function finish(g) { const res = g.players.map((p, i) => ({ i, t: total(g, p) })); g.lo = Math.min(...res.map(r => r.t)); g.res = res.sort((a, b) => a.t - b.t); g.over = true; }
  function endTurn(g, call) {
    const n = g.players.length, P = g.players[g.cur];
    g.turns++;
    if (call) { g.called = g.cur; g.left = g.set.last ? n - 1 : 0; addLog(g, P.name + ' called game!' + (g.set.last ? ' Everyone else gets one last turn.' : ''), g.cur); }
    else if (g.called !== null) g.left--;
    Object.assign(g, { stage: 'choose', drawn: null, sel: null, peek: null, used: null, note: '' });
    if (g.called !== null && g.left <= 0) { finish(g); return; }
    g.cur = (g.cur + 1) % n;
  }
  function skipTurn(g) {
    const P = g.players[g.cur];
    if (g.drawn) toPile(g, g.drawn);
    addLog(g, P.name + "'s turn was skipped because they were offline.", -1);
    endTurn(g, false);
  }
  function slot(g, p, i) {
    const m = g.players[g.cur], mine = p === g.cur, P = g.players[p], st = g.stage;
    if (!P || !(i >= 0 && i < 4)) return;
    if (st === 'drawn' && mine) {
      const c = g.drawn, old = m.hand[i]; m.hand[i] = c; g.drawn = null; toPile(g, old);
      addLog(g, `${m.name} drew from the deck, swapped it into card ${i + 1} and dropped the ${lab(old)}.`, g.cur);
      g.note = `You swapped the ${lab(c)} into card ${i + 1} and dropped the ${lab(old)}.`; g.stage = 'done';
    } else if (st === 'take' && mine) {
      const c = g.pile.pop(), old = m.hand[i]; m.hand[i] = c; toPile(g, old);
      addLog(g, `${m.name} took the ${lab(c)} from the pile, swapped it into card ${i + 1} and dropped the ${lab(old)}.`, g.cur);
      g.note = `You took the ${lab(c)} into card ${i + 1} and dropped the ${lab(old)}.`; g.stage = 'done';
    } else if ((st === 'k1' || st === 'k2') && mine) { g.sel = i; g.stage = 'k2'; }
    else if (st === 'k2' && !mine) {
      const a = m.hand[g.sel]; m.hand[g.sel] = P.hand[i]; P.hand[i] = a;
      addLog(g, `${m.name} used a King: swapped their card ${g.sel + 1} with ${P.name}'s card ${i + 1}.`, g.cur);
      g.note = `You swapped your card ${g.sel + 1} with ${P.name}'s card ${i + 1}.`; g.sel = null; g.stage = 'done';
    } else if (st === 'q' && !mine) {
      m.known[P.hand[i].id] = 1; g.peek = { p, i }; g.stage = 'look';
      addLog(g, `${m.name} used a Queen to look at ${P.name}'s card ${i + 1}.`, g.cur);
    } else if (st === 'j' && mine) {
      m.known[m.hand[i].id] = 1; g.peek = { p, i }; g.stage = 'look';
      addLog(g, `${m.name} used a Jack to look at their own card ${i + 1}.`, g.cur);
    }
  }
  function turnAct(g, a, d) {
    d = d || {};
    const m = g.players[g.cur], st = g.stage, top = g.pile[g.pile.length - 1];
    if (a === 'draw') { if (st !== 'choose' || !canDraw(g)) return; g.drawn = drawCard(g); m.known[g.drawn.id] = 1; g.stage = 'drawn'; }
    else if (a === 'take') { if (st === 'choose' && top) g.stage = 'take'; }
    else if (a === 'cancel') { if (st === 'take') g.stage = 'choose'; }
    else if (a === 'drop') {
      if (st !== 'drawn') return; const c = g.drawn; g.drawn = null; toPile(g, c);
      addLog(g, `${m.name} drew from the deck and dropped the ${lab(c)}${royal(c) ? ' without using its power' : ''}.`, g.cur); g.note = `You dropped the ${lab(c)}.`; g.stage = 'done';
    }
    else if (a === 'power') { if (st !== 'drawn' || !royal(g.drawn)) return; const c = g.drawn; g.drawn = null; toPile(g, c); g.used = c; g.stage = { K: 'k1', Q: 'q', J: 'j' }[c.r]; }
    else if (a === 'skip') { if (!['k1', 'k2', 'q', 'j'].includes(st)) return; addLog(g, `${m.name} drew the ${lab(g.used)} and dropped it without using its power.`, g.cur); g.note = 'You skipped the power.'; g.sel = null; g.stage = 'done'; }
    else if (a === 'back') { if (st === 'k2') { g.stage = 'k1'; g.sel = null; } }
    else if (a === 'got') { if (st === 'look') { g.peek = null; g.stage = 'done'; } }
    else if (a === 'call-now') { if (st === 'choose' && canCall(g, 0)) endTurn(g, true); }
    else if (a === 'end') { if (st === 'done') endTurn(g, false); }
    else if (a === 'end-call') { if (st === 'done' && canCall(g, 1)) endTurn(g, true); }
    else if (a === 'slot') { slot(g, +d.p, +d.i); }
  }
  function addTally(t, g, key) {
    for (const r of g.res) { const P = g.players[r.i], k = key(P); const e = t[k] || (t[k] = { name: P.name, pts: 0, wins: 0, games: 0 }); e.name = P.name; e.pts += r.t; e.games++; if (r.t === g.lo) e.wins++; }
    return t;
  }
  return { SU, RK, RN, TURN, lab, royal, rnd, shuffle, val, total, dealGame, canDraw, canCall, turnAct, skipTurn, addTally };
});
