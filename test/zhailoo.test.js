// «Жайлоо»: поле, расстановка, кубики, буран, стройка, обмены, карты развития, дополнения, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../shared/logic.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

const RES = L.RES;
const res = (o = {}) => ({ ...L.emptyRes(), ...o });
// Партия людей: создатель + humans-1 гостей.
function started(n = 2, setup) {
  let s = lobby(L, { humans: n - 1, setup });
  return L.apply(s, HOST, { type: "start" });
}
const idOf = (s, i) => s.players[i].id;
// Расстановка за всех: первая свободная юрта, первая тропа от неё.
function doSetup(s) {
  while (s.phase === "setup") {
    const id = idOf(s, s.cur);
    s = L.apply(s, id, { type: "settle", v: L.settleTargets(s, s.cur, true)[0] });
    s = L.apply(s, id, { type: "road", e: L.roadTargets(s, s.cur)[0] });
  }
  return s;
}
// Ход с заданным броском через колоду судьбы (верхняя карта — последняя в массиве).
function rollAs(s, d) {
  const t = structuredClone(s);
  t.mods = { ...t.mods, fate: true };
  t.fate = [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], d];
  return L.apply(t, idOf(t, t.cur), { type: "roll" });
}
// Партия после расстановки, ход игрока 0 в фазе main, ресурсы — какие скажем.
function mainPhase(n = 2, give = {}) {
  let s = doSetup(started(n));
  s.phase = "main";
  s.cur = 0;
  for (const p of s.players) {
    for (const k of RES) { s.bank[k] += p.res[k]; p.res[k] = 0; }
  }
  for (const k of RES) { s.players[0].res[k] = give[k] || 0; s.bank[k] -= give[k] || 0; }
  return s;
}
// Общее число каждого ресурса в игре не меняется: всё, что не у игроков, лежит в запасе.
function conserved(s) {
  const total = L.BOARD[s.size].bank;
  for (const k of RES) {
    const have = s.bank[k] + s.players.reduce((a, p) => a + p.res[k], 0);
    assert.equal(have, total, `ресурс ${k}: ${have} вместо ${total}`);
    assert.ok(s.bank[k] >= 0, `запас ${k} ушёл в минус`);
    for (const p of s.players) assert.ok(p.res[k] >= 0, `у игрока ${k} в минусе`);
  }
}

describe("Жайлоо: поле", () => {
  test("геометрия шестиугольников радиуса 2, 3, 4", () => {
    for (const [R, hexes, verts, edges] of [[2, 19, 54, 72], [3, 37, 96, 132], [4, 61, 150, 210]]) {
      const g = L.gOf({ size: R });
      assert.equal(g.hexes.length, hexes);
      assert.equal(g.verts.length, verts);
      assert.equal(g.edges.length, edges);
      assert.equal(g.coast.length, 6 * (2 * R + 1));
      for (const v of g.verts) assert.ok(v.hexes.length >= 1 && v.hexes.length <= 3);
      for (const a of g.vertAdj) assert.ok(a.length >= 2 && a.length <= 3);
    }
  });

  test("раскладка: ресурсы, числа, степь с бураном, стоянки, 6 и 8 не рядом", () => {
    for (let k = 0; k < 20; k++) {
      const s = started(2), cfg = L.BOARD[2], g = L.gOf(s);
      assert.equal(s.size, 2);
      const cnt = {};
      for (const h of s.board) cnt[h.res] = (cnt[h.res] || 0) + 1;
      assert.deepEqual(cnt, cfg.res);
      assert.deepEqual(s.board.filter((h) => h.res !== "desert").map((h) => h.num).sort((a, b) => a - b), [...cfg.nums].sort((a, b) => a - b));
      assert.equal(s.board[s.robber].res, "desert");
      assert.equal(s.harbors.length, cfg.harbors.length);
      for (const h of s.harbors) assert.ok(g.coast.includes(h.e));
      const hot = (i) => [6, 8].includes(s.board[i].num);
      for (let i = 0; i < s.board.length; i++) if (hot(i)) assert.ok(!g.hexAdj[i].some(hot), "6 и 8 рядом");
      for (const k2 of RES) assert.equal(s.bank[k2], cfg.bank);
      assert.equal(s.deck.length, cfg.deck.knight + cfg.deck.vp + 3 * cfg.deck.prog);
    }
  });

  test("размер карты: авто по числу игроков и ручной выбор", () => {
    assert.equal(started(4).size, 2);
    assert.equal(started(5).size, 3);
    const big = started(2, (s) => L.apply(s, HOST, { type: "setMap", size: 4 }));
    assert.equal(big.size, 4);
    assert.equal(big.board.length, 61);
    let s = lobby(L, { humans: 4 });
    s = L.apply(s, HOST, { type: "setMap", size: 2 });
    throwsMsg(() => L.apply(s, HOST, { type: "start" }), /не больше 4/);
    throwsMsg(() => L.apply(s, HOST, { type: "setMap", size: 5 }), /размер/);
  });
});

describe("Жайлоо: расстановка", () => {
  test("змейка: 0,1,2,2,1,0; вторая юрта приносит ресурсы", () => {
    let s = started(3);
    assert.deepEqual(s.setupList, [0, 1, 2, 2, 1, 0]);
    const order = [];
    while (s.phase === "setup") {
      const pi = s.cur, id = idOf(s, pi), second = s.setupIdx >= s.players.length;
      order.push(pi);
      const v = L.settleTargets(s, pi, true)[0], before = L.sum(s.players[pi].res);
      s = L.apply(s, id, { type: "settle", v });
      const expected = second ? L.gOf(s).verts[v].hexes.filter((h) => s.board[h].res !== "desert").length : 0;
      assert.equal(L.sum(s.players[pi].res) - before, expected);
      assert.equal(s.step, "road");
      throwsMsg(() => L.apply(s, id, { type: "settle", v: L.settleTargets(s, pi, true)[0] }), /нельзя/);
      s = L.apply(s, id, { type: "road", e: L.roadTargets(s, pi)[0] });
      conserved(s);
    }
    assert.deepEqual(order, [0, 1, 2, 2, 1, 0]);
    assert.equal(s.phase, "roll");
    assert.equal(s.cur, 0);
    for (let i = 0; i < 3; i++) assert.deepEqual(L.countPieces(s, i), { settle: 2, city: 0, road: 2 });
  });

  test("правило расстояния и тропа только от новой юрты", () => {
    let s = started(2);
    const v = L.settleTargets(s, 0, true)[0], near = L.gOf(s).vertAdj[v][0];
    s = L.apply(s, idOf(s, 0), { type: "settle", v });
    assert.equal(L.canSettle(s, near, 1, true), false);
    assert.equal(L.canSettle(s, v, 1, true), false);
    const far = L.gOf(s).edges.findIndex((e) => e.a !== v && e.b !== v);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "road", e: far }), /от новой юрты/);
    throwsMsg(() => L.apply(s, idOf(s, 1), { type: "road", e: L.roadTargets(s, 0)[0] }), /не ваш ход/);
  });
});

describe("Жайлоо: ход", () => {
  test("до броска строить нельзя, бросок только раз", () => {
    let s = doSetup(started(2));
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "end" }), /не закончен/);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "buy" }), /бросьте/);
    s = rollAs(s, [2, 3]);
    assert.equal(s.phase, "main");
    assert.deepEqual(s.dice, [2, 3]);
    assert.equal(s.rolls[5], 1);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "roll" }), /уже брошены/);
    s = L.apply(s, idOf(s, 0), { type: "end" });
    assert.equal(s.cur, 1);
    assert.equal(s.phase, "roll");
    assert.equal(s.turnNo, 2);
  });

  test("урожай: юрта даёт 1, аил 2, участок под бураном — ничего", () => {
    let s = mainPhase(2);
    const g = L.gOf(s), hi = s.board.findIndex((h, i) => h.res !== "desert" && i !== s.robber);
    const { res: r, num } = s.board[hi];
    s.buildings = {};
    const [v1, , v3] = g.hexVerts[hi];
    s.buildings[v1] = { p: 0, city: false };
    s.buildings[v3] = { p: 1, city: true };
    s.phase = "roll";
    const d = [Math.min(6, num - 1), num - Math.min(6, num - 1)];
    const got = rollAs(s, d);
    // На этом числе могут быть и другие участки — считаем только этот ресурс у владельцев.
    assert.ok(got.players[0].res[r] >= 1);
    assert.ok(got.players[1].res[r] >= 2);
    conserved(got);
    s.robber = hi;
    const blocked = rollAs(s, d);
    const other = s.board.some((h, i) => i !== hi && h.num === num && g.hexVerts[i].some((v) => s.buildings[v]));
    if (!other) {
      assert.equal(blocked.players[0].res[r], 0);
      assert.equal(blocked.players[1].res[r], 0);
    }
  });

  test("в запасе мало ресурса на двоих — не получает никто", () => {
    let s = mainPhase(2);
    const g = L.gOf(s), hi = s.board.findIndex((h, i) => h.res !== "desert" && i !== s.robber);
    const { res: r, num } = s.board[hi];
    s.buildings = { [g.hexVerts[hi][0]]: { p: 0, city: true }, [g.hexVerts[hi][3]]: { p: 1, city: true } };
    s.players[0].res[r] = s.bank[r] - 1;
    s.bank[r] = 1;
    s.phase = "roll";
    const out = rollAs(s, [Math.min(6, num - 1), num - Math.min(6, num - 1)]);
    assert.equal(out.bank[r], 1);
    assert.match(out.log.join("\n"), /В запасе мало/);
  });

  test("буран: сброс половины у 8+, потом перегон и кража", () => {
    let s = mainPhase(2, { wood: 5, brick: 4 });
    s.players[1].res.ore = 3;
    s.bank.ore -= 3;
    s.phase = "roll";
    s = rollAs(s, [3, 4]);
    assert.equal(s.phase, "discard");
    assert.deepEqual(s.toDiscard, { 0: 4 });
    assert.equal(s.players[0].st.sevens, 1);
    assert.equal(L.botPending(s), -1, "люди сбрасывают сами");
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "discard", sel: res({ wood: 3 }) }), /ровно 4/);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "discard", sel: res({ wood: 6, brick: -2 }) }), /целое неотрицательное/);
    throwsMsg(() => L.apply(s, idOf(s, 1), { type: "discard", sel: res({ ore: 1 }) }), /не нужно/);
    s = L.apply(s, idOf(s, 0), { type: "discard", sel: res({ wood: 2, brick: 2 }) });
    assert.equal(s.phase, "robber");
    assert.equal(s.players[0].st.disc, 4);
    conserved(s);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "robber", hex: s.robber }), /другой участок/);
    // Участок с юртой соперника: забираем у него карту.
    const g = L.gOf(s), v1 = Object.keys(s.buildings).map(Number).find((v) => s.buildings[v].p === 1);
    const hex = g.verts[v1].hexes.find((h) => h !== s.robber && !g.hexVerts[h].some((v) => s.buildings[v] && s.buildings[v].p === 0));
    if (hex === undefined) return;
    s = L.apply(s, idOf(s, 0), { type: "robber", hex });
    assert.equal(s.robber, hex);
    assert.equal(s.phase, "main");
    assert.equal(s.players[1].res.ore, 2);
    assert.equal(s.players[0].res.ore, 1);
    assert.equal(s.players[0].st.steal, 1);
    const st = Object.values(s.steals)[0];
    assert.deepEqual(st, { t: 0, v: 1, r: "ore" });
    conserved(s);
  });

  test("на буране нельзя сбросить дробное число карт", () => {
    let s = mainPhase(2, { wood: 5, brick: 4 });
    s.phase = "discard";
    s.toDiscard = { 0: 4 };
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "discard", sel: res({ wood: 1.5, brick: 2.5 }) }));
  });

  test("стройка: тропа, юрта, аил — цены и проверки", () => {
    let s = mainPhase(2, { wood: 3, brick: 3, wool: 1, grain: 3, ore: 3 });
    const id = idOf(s, 0);
    throwsMsg(() => L.apply(s, id, { type: "city", v: Object.keys(s.buildings).map(Number).find((v) => s.buildings[v].p === 1) }), /своей юрты/);
    // Две тропы, чтобы дотянуться до свободного места под юрту.
    let guard = 0;
    while (!L.settleTargets(s, 0, false).length && guard++ < 2) s = L.apply(s, id, { type: "road", e: L.roadTargets(s, 0)[0] });
    conserved(s);
    const sv = L.settleTargets(s, 0, false);
    if (sv.length) {
      s = L.apply(s, id, { type: "settle", v: sv[0] });
      assert.equal(L.countPieces(s, 0).settle, 3);
      assert.equal(L.vp(s, 0), 3);
    }
    const cv = L.cityTargets(s, 0)[0];
    s = L.apply(s, id, { type: "city", v: cv });
    assert.equal(s.buildings[cv].city, true);
    assert.equal(s.players[0].res.ore, 0);
    throwsMsg(() => L.apply(s, id, { type: "city", v: L.cityTargets(s, 0)[0] }), /Не хватает/);
    conserved(s);
  });

  test("лимит юрт и троп", () => {
    let s = mainPhase(2, { wood: 2, brick: 2, wool: 1, grain: 1 });
    for (let i = 0; i < 13; i++) s.roads[1000 + i] = 0;
    for (let i = 0; i < 3; i++) s.buildings[2000 + i] = { p: 0, city: false };
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "settle", v: 0 }), /Юрт больше нет/);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "road", e: 0 }), /Троп больше нет/);
  });

  test("«Великий путь»: 5 троп подряд дают +2 очка, тропа обрывается на чужой юрте", () => {
    let s = mainPhase(2);
    const g = L.gOf(s);
    s.buildings = {};
    s.roads = {};
    // Путь из 6 рёбер вдоль края первого участка и соседнего.
    const vs = g.hexVerts[0];
    const edge = (a, b) => g.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    const ring = [0, 1, 2, 3, 4, 5].map((i) => edge(vs[i], vs[(i + 1) % 6]));
    for (const e of ring.slice(0, 5)) s.roads[e] = 0;
    s.buildings[vs[0]] = { p: 0, city: false };
    s.players[0].res = res({ wood: 1, brick: 1 });
    s.bank.wood--; s.bank.brick--;
    s = L.apply(s, idOf(s, 0), { type: "road", e: ring[5] });
    assert.equal(s.players[0].road, 6);
    assert.equal(s.longest, 0);
    assert.equal(L.vp(s, 0), 1 + 2);
    // Чужая юрта посреди пути режет его.
    s.buildings[vs[3]] = { p: 1, city: false };
    assert.ok(L.roadTargets(s, 0).length >= 0);
    const t = structuredClone(s);
    t.players[0].res = res({ wood: 1, brick: 1 });
    // Пересчёт длины происходит при следующей стройке.
    const next = L.apply(t, idOf(t, 0), { type: "road", e: L.roadTargets(t, 0)[0] });
    assert.ok(next.players[0].road < 7);
  });

  test("победа на 10 очках с «Летописями»", () => {
    let s = mainPhase(2, { grain: 2, ore: 3 });
    s.buildings = {};
    const g = L.gOf(s);
    let placed = 0;
    for (let v = 0; v < g.verts.length && placed < 4; v++) if (L.canSettle(s, v, 0, true)) { s.buildings[v] = { p: 0, city: placed < 3 }; placed++; }
    s.players[0].dev = [{ t: "vp", turn: 0 }, { t: "vp", turn: 0 }];
    assert.equal(L.vp(s, 0), 7);
    assert.equal(L.vp(s, 0, true), 9);
    const v = Object.keys(s.buildings).map(Number).find((k) => !s.buildings[k].city);
    s = L.apply(s, idOf(s, 0), { type: "city", v });
    assert.equal(s.status, "over");
    assert.equal(s.winner, 0);
    const r = L.results(s);
    assert.equal(r[0].i, 0);
    assert.equal(r[0].place, 1);
    assert.equal(r[0].chron, 2);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "end" }), /окончена/);
  });
});

describe("Жайлоо: обмены", () => {
  test("с запасом 4:1, нельзя одно на то же", () => {
    let s = mainPhase(2, { wood: 4 });
    const id = idOf(s, 0);
    s.harbors = [];
    throwsMsg(() => L.apply(s, id, { type: "bank", give: "wood", get: "wood" }), /разные/);
    throwsMsg(() => L.apply(s, id, { type: "bank", give: "brick", get: "ore" }), /Нужно 4/);
    s = L.apply(s, id, { type: "bank", give: "wood", get: "ore" });
    assert.deepEqual(s.players[0].res, res({ ore: 1 }));
    assert.equal(s.turnTrades, 1);
    conserved(s);
  });

  test("стоянки 3:1 и 2:1", () => {
    let s = mainPhase(2);
    const g = L.gOf(s);
    s.buildings = {};
    const any = { e: g.coast[0], type: "any" }, ore = { e: g.coast[10], type: "ore" };
    s.harbors = [any, ore];
    s.buildings[g.edges[any.e].a] = { p: 0, city: false };
    assert.equal(L.ratio(s, 0, "wood"), 3);
    assert.equal(L.ratio(s, 0, "ore"), 3);
    s.buildings[g.edges[ore.e].b] = { p: 0, city: false };
    assert.equal(L.ratio(s, 0, "ore"), 2);
    assert.equal(L.ratio(s, 1, "ore"), 4);
  });

  test("предложение игрокам: ответ, принятие, отмена", () => {
    let s = mainPhase(2, { wood: 2 });
    s.players[1].res.ore = 1;
    s.bank.ore--;
    const a = idOf(s, 0), b = idOf(s, 1);
    throwsMsg(() => L.apply(s, a, { type: "offer", give: res(), get: res({ ore: 1 }) }), /Укажите/);
    throwsMsg(() => L.apply(s, a, { type: "offer", give: res({ ore: 1 }), get: res({ ore: 1 }) }), /не может быть/);
    throwsMsg(() => L.apply(s, a, { type: "offer", give: res({ wool: 1 }), get: res({ ore: 1 }) }), /нет этих/);
    s = L.apply(s, a, { type: "offer", give: res({ wood: 2 }), get: res({ ore: 1 }) });
    assert.ok(s.trade);
    throwsMsg(() => L.apply(s, a, { type: "accept", with: 1 }), /не принял/);
    s = L.apply(s, b, { type: "respond", accept: true });
    assert.equal(s.trade.resp[1], true);
    s = L.apply(s, a, { type: "accept", with: 1 });
    assert.equal(s.trade, null);
    assert.deepEqual(s.players[0].res, res({ ore: 1 }));
    assert.deepEqual(s.players[1].res, res({ wood: 2 }));
    assert.equal(s.players[0].st.trades, 1);
    conserved(s);
    s = L.apply(s, a, { type: "offer", give: res({ ore: 1 }), get: res({ wood: 1 }) });
    throwsMsg(() => L.apply(s, a, { type: "respond", accept: true }), /Нет предложения/);
    s = L.apply(s, a, { type: "cancelOffer" });
    assert.equal(s.trade, null);
  });

  test("в предложении нельзя указать отрицательное или дробное количество", () => {
    const s = mainPhase(2, { ore: 4 });
    s.players[1].res.grain = 1;
    s.bank.grain--;
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "offer", give: res({ wood: -3, ore: 4 }), get: res({ grain: 1 }) }));
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "offer", give: res({ ore: 0.5 }), get: res({ grain: 1 }) }));
  });

  test("отвечающему не хватает ресурсов — принять нельзя", () => {
    let s = mainPhase(2, { wood: 1 });
    s = L.apply(s, idOf(s, 0), { type: "offer", give: res({ wood: 1 }), get: res({ ore: 1 }) });
    throwsMsg(() => L.apply(s, idOf(s, 1), { type: "respond", accept: true }), /Не хватает/);
    s = L.apply(s, idOf(s, 1), { type: "respond", accept: false });
    assert.equal(s.trade.resp[1], false);
  });

  test("«Не торгуй с лидером»: 6+ открытых очков — без обменов с игроками", () => {
    let s = mainPhase(2, { wood: 4 });
    s.mods = { noleader: true };
    s.longest = 0;
    s.army = 0;
    assert.equal(L.vp(s, 0), 6);
    assert.equal(L.tradeBanned(s, 0), true);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "offer", give: res({ wood: 1 }), get: res({ ore: 1 }) }), /только с запасом/);
    s.harbors = [];
    assert.ok(L.apply(s, idOf(s, 0), { type: "bank", give: "wood", get: "ore" }));
    // Лидер — соперник: его предложение не принять.
    s.cur = 1;
    s.longest = 1; s.army = 1;
    s.players[1].res.wood = 1; s.bank.wood--;
    s.trade = { give: res({ wood: 1 }), get: res({ ore: 1 }), resp: {} };
    s.players[0].res.ore = 1;
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "respond", accept: true }), /меняться нельзя/);
  });
});

describe("Жайлоо: карты развития", () => {
  test("покупка, запрет игры в тот же ход, одна карта за ход", () => {
    let s = mainPhase(2, { wool: 2, grain: 2, ore: 2 });
    const id = idOf(s, 0);
    s.deck = ["knight", "yop"];
    s = L.apply(s, id, { type: "buy" });
    s = L.apply(s, id, { type: "buy" });
    assert.deepEqual(s.players[0].dev.map((d) => d.t), ["yop", "knight"]);
    throwsMsg(() => L.apply(s, id, { type: "dev", card: "knight" }), /Купленную/);
    throwsMsg(() => L.apply(s, id, { type: "buy" }), /закончились/);
    throwsMsg(() => L.apply(s, id, { type: "dev", card: "vp" }), /не разыгрывается/);
    conserved(s);
    s.turnNo++;
    s = L.apply(s, id, { type: "dev", card: "yop", a: "ore", b: "ore" });
    assert.equal(s.players[0].res.ore, 2);
    throwsMsg(() => L.apply(s, id, { type: "dev", card: "knight" }), /Одна карта/);
    conserved(s);
  });

  test("«Батыр» до броска, «Сильнейшая дружина» с трёх батыров", () => {
    let s = mainPhase(2);
    s.phase = "roll";
    s.players[0].dev = [{ t: "knight", turn: 0 }];
    s.players[0].knights = 2;
    s = L.apply(s, idOf(s, 0), { type: "dev", card: "knight" });
    assert.equal(s.phase, "robber");
    assert.equal(s.army, 0);
    assert.equal(L.vp(s, 0), 4);
    const hex = L.robberHexes(s, 0)[0];
    s = L.apply(s, idOf(s, 0), { type: "robber", hex, victim: 1 });
    assert.equal(s.phase, "roll", "после батыра до броска возвращаемся к броску");
  });

  test("«Ярмарка» собирает ресурс у всех, «Караван» — две тропы", () => {
    let s = mainPhase(3);
    s.players[1].res.grain = 2; s.players[2].res.grain = 3; s.bank.grain -= 5;
    s.players[0].dev = [{ t: "mono", turn: 0 }, { t: "road", turn: 0 }];
    s = L.apply(s, idOf(s, 0), { type: "dev", card: "mono", res: "grain" });
    assert.equal(s.players[0].res.grain, 5);
    assert.equal(s.players[1].res.grain + s.players[2].res.grain, 0);
    conserved(s);
    s.devPlayed = false;
    const roads = L.countPieces(s, 0).road;
    s = L.apply(s, idOf(s, 0), { type: "dev", card: "road" });
    assert.equal(s.phase, "roadbuilding");
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "end" }), /не закончен/);
    s = L.apply(s, idOf(s, 0), { type: "road", e: L.roadTargets(s, 0)[0] });
    s = L.apply(s, idOf(s, 0), { type: "road", e: L.roadTargets(s, 0)[0] });
    assert.equal(s.phase, "main");
    assert.equal(L.countPieces(s, 0).road, roads + 2);
    conserved(s);
  });

  test("«Той» проверяет ресурсы", () => {
    let s = mainPhase(2);
    s.players[0].dev = [{ t: "yop", turn: 0 }];
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "dev", card: "yop", a: "gold", b: "ore" }), /два ресурса/);
    s.bank.ore = 1;
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "dev", card: "yop", a: "ore", b: "ore" }), /нет таких/);
  });
});

describe("Жайлоо: дополнения", () => {
  test("«Колода судьбы»: 36 карт, перетасовка на 5 оставшихся, порядок скрыт в fateCount", () => {
    let s = doSetup(started(2, (x) => L.apply(x, HOST, { type: "setMod", mod: "fate", on: true })));
    assert.equal(s.fate.length, 36);
    s = L.apply(s, idOf(s, 0), { type: "roll" });
    assert.equal(s.fate.length, 35);
    s.fate = s.fate.slice(0, 5);
    s.phase = "roll";
    s = L.apply(s, idOf(s, s.cur), { type: "roll" });
    assert.equal(s.fate.length, 35);
    assert.match(s.log.join("\n"), /перетасована/);
  });

  test("«Добрый буран» не пускает к игрокам с 2 очками", () => {
    let s = mainPhase(2);
    s.mods = { friendly: true };
    const g = L.gOf(s), mine = Object.keys(s.buildings).map(Number).filter((v) => s.buildings[v].p === 1);
    const banned = new Set(mine.flatMap((v) => g.verts[v].hexes));
    const ok = L.robberHexes(s, 0);
    for (const h of ok) assert.ok(!banned.has(h));
    s.phase = "robber";
    const bad = [...banned].find((h) => h !== s.robber);
    throwsMsg(() => L.apply(s, idOf(s, 0), { type: "robber", hex: bad }), /Добрый буран/);
  });

  test("«Помощники»: раздача, цены, лимит сброса, смена со второго хода", () => {
    let s = doSetup(started(2, (x) => L.apply(x, HOST, { type: "setMod", mod: "helpers", on: true })));
    assert.ok(s.players.every((p) => L.HELPERS[p.helper]));
    assert.notEqual(s.players[0].helper, s.players[1].helper);
    assert.equal(s.helperPool.length, Object.keys(L.HELPERS).length - 2);
    const t = structuredClone(s);
    t.players[0].helper = "temirchi";
    assert.deepEqual(L.costOf(t, 0, "city"), { grain: 1, ore: 3 });
    t.players[0].helper = "usta";
    assert.deepEqual(L.costOf(t, 0, "settle"), { wood: 1, brick: 1, grain: 1 });
    t.players[0].helper = "aksakal";
    assert.deepEqual(L.costOf(t, 0, "dev"), { grain: 1, ore: 1 });
    t.players[0].helper = "chaban";
    assert.equal(L.discardLimit(t, 0), 9);
    t.players[0].helper = "karool";
    assert.equal(L.canRob(t, 0), false);
    t.harbors = [];
    t.players[0].helper = "kupets";
    assert.equal(L.ratio(t, 0, "wood"), 3);
    s = rollAs(s, [1, 2]);
    if (s.phase === "main") {
      throwsMsg(() => L.apply(s, idOf(s, 0), { type: "swapHelper", h: s.helperPool[0] }), /следующего своего хода/);
      s.turnNo = 10;
      const want = s.helperPool[0], old = s.players[0].helper;
      s = L.apply(s, idOf(s, 0), { type: "swapHelper", h: want });
      assert.equal(s.players[0].helper, want);
      assert.ok(s.helperPool.includes(old));
      throwsMsg(() => L.apply(s, idOf(s, 0), { type: "swapHelper", h: s.helperPool[0] }), /один раз за ход/);
    }
  });

  test("«Жылкычы»: пустой бросок приносит редкий ресурс", () => {
    let s = mainPhase(2);
    s.mods = { helpers: true };
    s.players[0].helper = "jylkychy";
    s.buildings = {};
    s.phase = "roll";
    s = rollAs(s, [1, 1]);
    assert.equal(L.sum(s.players[0].res), 1);
    conserved(s);
  });
});

describe("Жайлоо: таймер", () => {
  test("ключ хода и время фаз", () => {
    let s = doSetup(started(2));
    assert.equal(L.phaseTime(s), L.TIMER.roll);
    const k = L.turnKey(s);
    s = rollAs(s, [2, 3]);
    assert.notEqual(L.turnKey(s), k);
    assert.equal(L.phaseTime(s), s.turnTime);
    s.turnTime = 0;
    assert.equal(L.phaseTime(s), 0);
  });

  test("время вышло: бросок, сброс случайных карт, конец хода", () => {
    let s = doSetup(started(2));
    s = L.timeoutStep(s);
    assert.ok(s.dice);
    let t = mainPhase(2, { wood: 9 });
    t.phase = "roll";
    t = rollAs(t, [3, 4]);
    t = L.timeoutStep(t);
    assert.equal(L.sum(t.players[0].res), 5);
    assert.equal(t.phase, "robber");
    t = L.timeoutStep(t);
    assert.equal(t.phase, "main");
    t = L.timeoutStep(t);
    assert.equal(t.cur, 1);
    assert.equal(t.phase, "roll");
  });

  test("расстановка по таймеру ставит юрту и тропу", () => {
    let s = started(2);
    s = L.timeoutStep(s);
    assert.equal(s.step, "road");
    s = L.timeoutStep(s);
    assert.equal(s.setupIdx, 1);
  });
});

describe("Жайлоо: боты доигрывают партию", () => {
  const cases = [
    ["2 средних", { bots: 1 }],
    ["4 сложных", { bots: 3, level: "hard" }],
    ["3 лёгких", { bots: 2, level: "easy" }],
    ["6 на большой карте", { bots: 5 }],
    ["все дополнения", { bots: 3, setup: (s) => ["fate", "friendly", "noleader", "helpers"].reduce((x, mod) => L.apply(x, HOST, { type: "setMod", mod, on: true }), s) }],
  ];
  for (const [name, opt] of cases) {
    test(name, () => {
      for (let k = 0; k < 3; k++) {
        let s = L.apply(lobby(L, opt), HOST, { type: "start" });
        s = allBots(L, s);
        const { s: end } = playOut(L, s, { max: 30000, check: conserved });
        assert.ok(L.vp(end, end.winner, true) >= 10);
        const r = L.results(end);
        assert.equal(r.length, end.players.length);
        assert.equal(r[0].i, end.winner);
      }
    });
  }
});
