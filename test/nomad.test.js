// «Кочёвка»: тайлы, стыковка, объекты, очки, чабаны, сезоны, буран, река, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const N = require("../shared/nomad.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

const TID = Object.fromEntries(N.TILES.map((t, i) => [t.id, i]));
const START = { "0,0": { t: TID.start, r: 0 } };
function started(n = 2, setup) {
  return N.apply(lobby(N, { humans: n - 1, setup }), HOST, { type: "start" });
}
// Партия, в которой сейчас на руке нужный тайл, на поле только стартовый.
function withTile(tile, { n = 2, mods = {}, deck } = {}) {
  const s = started(n);
  s.mods = mods;
  s.tiles = structuredClone(START);
  s.chabans = [];
  s.tile = TID[tile];
  s.deck = deck || Array(40).fill(TID.straight);
  s.autumnAt = 0;
  s.target = 0;
  return s;
}
const id = (s, i) => s.players[i].id;
const featOf = (tile, r, type) => N.INST[TID[tile]][r].feats.findIndex((f) => f.type === type);
// Поворот, при котором у тайла на стороне side нужный край.
const rotFor = (tile, side, edge) => [0, 1, 2, 3].find((r) => N.INST[TID[tile]][r].edges[side] === edge);

describe("Кочёвка: тайлы", () => {
  test("каждое место края принадлежит ровно одному объекту, края совпадают с объектами", () => {
    N.TILES.forEach((def, t) => {
      if (def.storm) return assert.equal(N.INST[t], null);
      for (let r = 0; r < 4; r++) {
        const I = N.INST[t][r];
        assert.equal(I.slotFeat.length, 12);
        assert.ok(I.slotFeat.every((f) => f >= 0), `${def.id}: место без объекта`);
        for (let s = 0; s < 4; s++) {
          const mid = I.feats[I.slotFeat[s * 3 + 1]].type, e = I.edges[s];
          const want = { A: "ail", T: "trail", R: "river", P: "pasture" }[e];
          assert.equal(mid, want, `${def.id} r${r} сторона ${s}`);
        }
      }
    });
  });

  test("поворот на 90° сдвигает края по часовой", () => {
    const I = N.INST[TID.start];
    assert.deepEqual(I[0].edges, ["A", "T", "P", "T"]);
    assert.deepEqual(I[1].edges, ["T", "A", "T", "P"]);
  });

  test("стыковка: края должны совпадать и рядом должен быть тайл", () => {
    const cap = N.INST[TID.cap];
    assert.equal(N.fits(START, 0, -1, cap[2]), true, "аил к аилу");
    assert.equal(N.fits(START, 0, -1, cap[0]), false, "пастбище к аилу");
    assert.equal(N.fits(START, 0, 0, cap[2]), false, "место занято");
    assert.equal(N.fits(START, 5, 5, cap[2]), false, "не рядом");
    const ps = N.placements(START, TID.cap);
    assert.ok(ps.length > 0);
    for (const p of ps) assert.ok(N.fits(START, p.x, p.y, cap[p.r]));
  });
});

describe("Кочёвка: объекты и очки", () => {
  test("значения объектов", () => {
    const g = (type, size, o = {}) => ({ type, tiles: new Set(Array.from({ length: size }, (_, i) => String(i))), orn: 0, wells: 0, caravan: 0, herd: 0, n: 0, ...o });
    assert.equal(N.value(g("ail", 3, { orn: 1 }), true), 8);
    assert.equal(N.value(g("ail", 3, { orn: 1 }), false), 4);
    assert.equal(N.value(g("trail", 3, { wells: 2 }), true), 7);
    assert.equal(N.value(g("trail", 3, { wells: 2, caravan: 1 }), true), 14);
    assert.equal(N.value(g("trail", 3), false), 3);
    assert.equal(N.value(g("kurgan", 1, { n: 4 }), true), 6);
    assert.equal(N.value(g("kurgan", 1, { n: 2 }), false), 3);
    assert.equal(N.value(g("pasture", 9, { herd: 1 }), true), 4);
  });

  test("два тайла замыкают аил, чабан приносит очки и возвращается", () => {
    let s = withTile("cap");
    const f = featOf("cap", 2, "ail");
    s = N.apply(s, id(s, 0), { type: "turn", x: 0, y: -1, r: 2, f });
    assert.equal(s.players[0].score, 4);
    assert.equal(s.players[0].sc.ail, 4);
    assert.equal(s.chabans.length, 0);
    assert.equal(N.supplyLeft(s, 0), N.SUPPLY);
    assert.equal(s.cur, 1);
    assert.ok(s.fx.ev.some((e) => e.p === 0 && e.pts === 4 && e.kind === "ail"));
  });

  test("тропа с двумя колодцами", () => {
    let s = withTile("dead");
    const rE = rotFor("dead", 3, "T"), rW = rotFor("dead", 1, "T");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r: rE, f: featOf("dead", rE, "trail") });
    assert.equal(s.chabans.length, 1);
    s.tile = TID.dead;
    s = N.apply(s, id(s, 1), { type: "turn", x: -1, y: 0, r: rW });
    assert.equal(s.players[0].score, 3 + 2 * 2);
    assert.equal(s.chabans.length, 0);
  });

  test("на занятый объект второго чабана не поставить", () => {
    let s = withTile("straight");
    const r = rotFor("straight", 3, "T");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r, f: featOf("straight", r, "trail") });
    s.tile = TID.straight;
    throwsMsg(() => N.apply(s, id(s, 1), { type: "turn", x: 2, y: 0, r, f: featOf("straight", r, "trail") }), /уже стоит/);
  });

  test("делёж: у кого больше чабанов — все очки, остальные — половину; беркутчи за двоих", () => {
    const ch = [{ p: 0 }, { p: 0 }, { p: 1 }, { p: 2, big: true }];
    const got = (ids, pts) => {
      // shares не экспортирован — проверяем через preview на собранном поле ниже; здесь — сама формула.
      const cnt = {};
      for (const i of ids) cnt[ch[i].p] = (cnt[ch[i].p] || 0) + (ch[i].big ? 2 : 1);
      const max = Math.max(...Object.values(cnt)), out = {};
      for (const p in cnt) out[p] = cnt[p] === max ? pts : Math.floor(pts / 2);
      return out;
    };
    assert.deepEqual(got([0, 1, 2], 9), { 0: 9, 1: 4 });
    assert.deepEqual(got([0, 1, 3], 9), { 0: 9, 2: 9 });
    // То же через игру: два игрока на одной тропе, у 0 — беркутчи.
    let s = withTile("dead", { mods: { berkut: true } });
    const rE = rotFor("dead", 3, "T"), rW = rotFor("dead", 1, "T");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r: rE, f: featOf("dead", rE, "trail"), big: true });
    assert.equal(N.berkutLeft(s, 0), false);
    s.chabans.push({ p: 1, x: 0, y: 0, f: 1, big: false });
    s.tile = TID.dead;
    s = N.apply(s, id(s, 1), { type: "turn", x: -1, y: 0, r: rW });
    assert.equal(s.players[0].score, 7);
    assert.equal(s.players[1].score, 3);
  });

  test("предпросмотр показывает выигрыш и свободные объекты", () => {
    const s = withTile("cap");
    s.chabans = [{ p: 1, x: 0, y: 0, f: 0, big: false }];
    const pv = N.preview(s, 0, -1, 2);
    assert.deepEqual(pv.gains, { 1: 4 });
    const ail = pv.feats[featOf("cap", 2, "ail")];
    assert.equal(ail.free, false);
    assert.equal(ail.complete, true);
  });
});

describe("Кочёвка: чабаны", () => {
  test("ошибки хода", () => {
    const s = withTile("cap");
    throwsMsg(() => N.apply(s, id(s, 1), { type: "turn", x: 0, y: -1, r: 2 }), /не ваш ход/);
    throwsMsg(() => N.apply(s, id(s, 0), { type: "turn", x: 0, y: -1, r: 0 }), /не ложится/);
    throwsMsg(() => N.apply(s, id(s, 0), { type: "turn", x: 0.5, y: -1, r: 2 }), /не ложится/);
    throwsMsg(() => N.apply(s, id(s, 0), { type: "place" }), /Неизвестное/);
    const t = structuredClone(s);
    t.chabans = Array.from({ length: N.SUPPLY }, (_, i) => ({ p: 0, x: 100 + i, y: 0, f: 0, big: false }));
    throwsMsg(() => N.apply(t, id(t, 0), { type: "turn", x: 0, y: -1, r: 2, f: 0 }), /Свободных чабанов нет/);
    throwsMsg(() => N.apply(s, id(s, 0), { type: "turn", x: 0, y: -1, r: 2, f: 0, big: true }), /Беркутчи/);
  });

  test("перекочёвка с соседнего тайла", () => {
    let s = withTile("straight");
    const r = rotFor("straight", 3, "T");
    s.chabans = [{ p: 0, x: 0, y: 0, f: 2, big: false }];
    throwsMsg(() => N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r, move: 0 }), /куда перекочует/);
    throwsMsg(() => N.apply(s, id(s, 1), { type: "turn", x: 1, y: 0, r, move: 0, f: 0 }), /не ваш ход/);
    const pf = N.INST[TID.straight][r].feats.findIndex((f) => f.type === "pasture");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r, move: 0, f: pf });
    assert.deepEqual(s.chabans, [{ p: 0, x: 1, y: 0, f: pf, big: false }]);
    let far = withTile("straight");
    far.chabans = [{ p: 0, x: 0, y: 0, f: 2, big: false }];
    far.tiles["1,0"] = { t: TID.straight, r };
    throwsMsg(() => N.apply(far, id(far, 0), { type: "turn", x: 2, y: 0, r, move: 0, f: pf }), /соседнего/);
  });
});

describe("Кочёвка: партия", () => {
  test("мешок: тайлы дополнений только с дополнением", () => {
    const plain = started(2), base = N.TILES.reduce((a, d) => a + (d.n && !d.mod ? d.n : 0), 0);
    assert.equal(plain.total, base);
    assert.equal(plain.deck.length, base - 1, "один тайл уже на руке");
    assert.ok(!plain.deck.some((t) => N.TILES[t].mod));
    for (let k = 0; k < 50; k++) {
      const s = started(2, (x) => ["caravan", "buran"].reduce((y, mod) => N.apply(y, HOST, { type: "setMod", mod, on: true }), x));
      assert.equal(s.total, base + 5 + 3);
      assert.ok(!N.TILES[s.tile].storm);
    }
  });

  test("буран не приходит в первые ходы", () => {
    for (let k = 0; k < 3000; k++) {
      const s = started(2, (x) => N.apply(x, HOST, { type: "setMod", mod: "buran", on: true }));
      assert.ok(!s.stormNo && !s.deck.slice(-5).some((t) => N.TILES[t].storm));
    }
  });

  test("река Нарын выкладывается сама от истока до озера", () => {
    for (let k = 0; k < 20; k++) {
      const s = started(2, (x) => N.apply(x, HOST, { type: "setMod", mod: "river", on: true }));
      const ts = Object.values(s.tiles).map((t) => N.TILES[t.t].id);
      assert.ok(ts.includes("rSrc") && ts.includes("rLake"));
      assert.ok(ts.length >= 7 && ts.length <= 9);
      for (const k2 in s.tiles) {
        const [x, y] = k2.split(",").map(Number), rest = { ...s.tiles };
        delete rest[k2];
        if (Object.keys(rest).length) assert.ok(N.fits(rest, x, y, N.INST[s.tiles[k2].t][s.tiles[k2].r]), "речные тайлы стыкуются");
      }
    }
  });

  test("цель по очкам: партия кончается, как только кто-то дошёл", () => {
    let s = withTile("cap");
    s.target = 4;
    s = N.apply(s, id(s, 0), { type: "turn", x: 0, y: -1, r: 2, f: featOf("cap", 2, "ail") });
    assert.equal(s.status, "over");
    assert.equal(s.winner, 0);
    assert.equal(N.results(s)[0].i, 0);
    let t = lobby(N, {});
    throwsMsg(() => N.apply(t, HOST, { type: "setTarget", target: 77 }), /цель/);
    assert.equal(N.apply(t, HOST, { type: "setTarget", target: 150 }).target, 150);
  });

  test("конец лета: пастбища приносят очки, чабаны с них уходят", () => {
    let s = withTile("straight");
    s.autumnAt = 40;
    const r = rotFor("straight", 3, "T"), pf = N.INST[TID.straight][r].feats.findIndex((f) => f.type === "pasture");
    s.chabans = [{ p: 1, x: 0, y: 0, f: 0, big: false }];
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r, f: pf });
    assert.equal(s.season, "autumn");
    assert.equal(s.fx.season, true);
    assert.ok(s.chabans.every((c) => N.analyze(s.tiles).group(c.x, c.y, c.f).type !== "pasture"));
    assert.equal(s.chabans.length, 1, "аил остался");
  });

  test("буран прогоняет чабанов с пастбищ без очков", () => {
    let s = withTile("straight", { mods: { buran: true }, deck: [TID.straight, TID.straight, TID.buran] });
    const r = rotFor("straight", 3, "T"), pf = N.INST[TID.straight][r].feats.findIndex((f) => f.type === "pasture");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r, f: pf });
    assert.equal(s.chabans.length, 0);
    assert.equal(s.players[0].score, 0);
    assert.equal(s.stormNo, 1);
  });

  test("тайлы кончились: недостроенное и пастбища считаются, партия окончена", () => {
    let s = withTile("straight", { deck: [] });
    s.chabans = [{ p: 1, x: 0, y: 0, f: 0, big: false }];
    const r = rotFor("straight", 3, "T");
    s = N.apply(s, id(s, 0), { type: "turn", x: 1, y: 0, r });
    assert.equal(s.status, "over");
    assert.equal(s.players[1].score, 1, "недостроенный аил из одного тайла");
    assert.match(s.log.join("\n"), /недостроен/);
  });

  test("время вышло: ход делает бот", () => {
    const s = withTile("cap");
    const t = N.timeoutStep(s);
    assert.equal(Object.keys(t.tiles).length, 2);
    assert.equal(t.cur, 1);
  });
});

describe("Кочёвка: боты доигрывают партию", () => {
  const all = (s) => ["river", "berkut", "caravan", "buran"].reduce((x, mod) => N.apply(x, HOST, { type: "setMod", mod, on: true }), s);
  for (const [name, opt] of [["2 средних до конца мешка", { bots: 1, setup: (s) => N.apply(s, HOST, { type: "setTarget", target: 0 }) }], ["4 сложных", { bots: 3, level: "hard" }], ["6 лёгких, все дополнения", { bots: 5, level: "easy", setup: all }]]) {
    test(name, () => {
      for (let k = 0; k < 3; k++) {
        const s = allBots(N, N.apply(lobby(N, opt), HOST, { type: "start" }));
        const { s: end } = playOut(N, s, {
          check: (x) => {
            for (let p = 0; p < x.players.length; p++) {
              assert.ok(N.supplyLeft(x, p) >= 0, "чабанов не больше запаса");
              assert.ok(x.chabans.filter((c) => c.p === p && c.big).length <= 1);
            }
            const A = N.analyze(x.tiles);
            for (const [, ids] of N.occupancy(A, x.chabans)) assert.ok(ids.length >= 1);
          },
        });
        const best = Math.max(...end.players.map((p) => p.score));
        assert.equal(end.players[end.winner].score, best);
        if (end.target) assert.ok(best >= end.target || end.deck.length === 0);
        for (const p of end.players) assert.equal(p.score, Object.values(p.sc).reduce((a, b) => a + b, 0));
      }
    });
  }
});
