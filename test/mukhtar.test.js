// «Мухтар»: тропа, пещеры, карты стаи, Мухтар и тайганы, конец раунда, очки, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const M = require("../shared/mukhtar.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

const { LEN, FORK } = M;
function started(n = 2, setup) {
  return M.apply(lobby(M, { humans: n - 1, setup }), HOST, { type: "start" });
}
// Чистая тропа без рек, кустов и отар; руки и позиции — какие скажем.
function clean(n = 2, { pos, hands, caves } = {}) {
  const s = started(n);
  s.path = Array(LEN + 1).fill("");
  s.flock = {};
  s.mx = 0;
  s.noise = 0;
  s.deck = Array(30).fill("step");
  s.discard = [];
  s.row = ["step", "step", "step"];
  s.caves = (caves || [3]).map((cap, i) => ({ name: M.CAVE_NAMES[i], cap, n: 0, open: false }));
  s.players.forEach((p, i) => {
    p.pos = pos ? pos[i] : 10;
    p.hand = hands ? [...hands[i]] : ["step", "trot", "run"];
    p.base = {};
  });
  return s;
}
const id = (s, i) => s.players[i].id;
const play = (s, i, a) => M.apply(s, id(s, i), { type: "play", ...a });

describe("Мухтар: начало партии", () => {
  test("пещеры по числу игроков, мест меньше, чем волков (или ровно столько)", () => {
    for (const [n, k] of [[2, 1], [3, 2], [4, 2], [5, 3], [6, 3]]) {
      for (let t = 0; t < 30; t++) {
        const s = started(n), cap = s.caves.reduce((a, c) => a + c.cap, 0);
        assert.equal(s.caves.length, k);
        assert.ok(s.caves.every((c) => c.cap >= 1 && c.cap <= 3 && c.n === 0 && !c.open));
        assert.ok(cap === n || (cap >= Math.ceil(n / 2) && cap <= Math.max(Math.ceil(n / 2), n - 1)), `мест ${cap} при ${n} волках`);
      }
    }
  });

  test("волки с форой, стартовая рука, открытый ряд, ягнёнок у каждого", () => {
    const s = started(5);
    assert.equal(M.headFor(s), 5 + 1);
    for (const p of s.players) {
      assert.equal(p.role, "wolf");
      assert.equal(p.pos, M.headFor(s));
      assert.deepEqual(p.hand, M.BASE);
      assert.equal(p.lambs, 1);
    }
    assert.equal(s.row.length, M.ROW);
    assert.equal(s.cur, 0);
    const deckSize = Object.values(M.CARDS).reduce((a, c) => a + c.n, 0);
    assert.equal(s.deck.length + s.row.length, deckSize);
  });

  test("фора настраивается", () => {
    let s = lobby(M, { bots: 1 });
    s = M.apply(s, HOST, { type: "setHead", head: 7 });
    assert.equal(M.apply(s, HOST, { type: "start" }).players[0].pos, 7);
    throwsMsg(() => M.apply(s, HOST, { type: "setHead", head: 4 }), /фора/);
  });

  test("тропа: реки, кусты и отары — только до развилки, в отарах по 2 ягнёнка", () => {
    for (let t = 0; t < 30; t++) {
      const s = started(2), cells = s.path.map((c, i) => [c, i]).filter(([c]) => c);
      assert.ok(cells.every(([c]) => ["river", "bush", "flock"].includes(c)));
      assert.ok(cells.every(([, i]) => i > 0 && i < FORK));
      assert.ok(Object.values(s.flock).every((n) => n === 2));
    }
  });

  test("тропа: объекты не затирают друг друга (с «Большой отарой» — три отары по 3)", () => {
    for (let t = 0; t < 500; t++) {
      const s = started(2);
      assert.equal(s.path.filter(Boolean).length, 7, "2 реки + 3 куста + 2 отары");
      const big = started(2, (x) => M.apply(x, HOST, { type: "setMod", mod: "flock", on: true }));
      assert.equal(big.path.filter(Boolean).length, 8, "2 реки + 3 куста + 3 отары");
      assert.equal(Object.keys(big.flock).length, 3);
      assert.ok(Object.values(big.flock).every((n) => n === 3));
    }
  });
});

describe("Мухтар: ход волка", () => {
  test("шаг, рысь и бег; лай раунда — максимум сыгранных; ход переходит", () => {
    let s = clean(2);
    throwsMsg(() => play(s, 1, { card: 0 }), /не ваш ход/);
    throwsMsg(() => play(s, 0, { card: 5 }), /нет в руке/);
    s = play(s, 0, { card: 2 });
    assert.equal(s.players[0].pos, 13);
    assert.equal(s.noise, 2);
    assert.equal(s.players[0].hand.length, M.HAND, "добор до трёх");
    assert.equal(s.cur, 1);
    assert.equal(s.last.card, "run");
    assert.ok(s.fx.ev.some((e) => e.k === "move" && e.p === 0 && e.from === 10 && e.to === 13));
    s = play(s, 1, { card: 0 });
    // Конец раунда: Мухтар бежит на 2 клетки.
    assert.equal(s.round, 2);
    assert.equal(s.mx, 2);
    assert.equal(s.noise, 0);
    assert.equal(s.cur, 0);
  });

  test("базовые карты уходят из игры, остальные — в сброс", () => {
    let s = clean(2);
    s.players[0].base = { step: 1, trot: 1, run: 1 };
    s = play(s, 0, { card: 0 });
    assert.equal(s.discard.length, 0);
    assert.equal(s.players[0].base.step, 0);
    s.players[1].hand = ["dash", "step", "step"];
    s = play(s, 1, { card: 0 });
    assert.deepEqual(s.discard, ["dash"]);
  });

  test("река останавливает волка; отара даёт ягнёнка", () => {
    let s = clean(2);
    s.path[12] = "river";
    s = play(s, 0, { card: 2 });
    assert.equal(s.players[0].pos, 12);
    let t = clean(2);
    t.path[11] = "flock";
    t.flock = { 11: 2 };
    t = play(t, 0, { card: 0 });
    assert.equal(t.players[0].lambs, 2);
    assert.equal(t.flock[11], 1);
  });

  test("развилка: волк сворачивает к цели и забегает в пещеру", () => {
    let s = clean(3, { pos: [FORK - 1, 5, 5], caves: [1, 2] });
    s = M.apply(s, id(s, 0), { type: "aim", cave: 1 });
    s = play(s, 0, { card: 2 });
    assert.equal(s.players[0].br, 1);
    assert.equal(s.players[0].pos, FORK + 2);
    s.players[0].pos = LEN - 1;
    s.cur = 0;
    s = play(s, 0, { card: 0 });
    assert.equal(s.players[0].role, "cave");
    assert.equal(s.players[0].caveNo, 1);
    assert.equal(s.caves[1].n, 1);
    assert.equal(s.caves[1].open, true, "первый вошедший открывает пещеру");
    throwsMsg(() => M.apply(s, id(s, 0), { type: "aim", cave: 0 }), /до того, как свернули/);
  });

  test("полная пещера разворачивает волка, у развилки его ловит Мухтар", () => {
    let s = clean(2, { pos: [FORK + 1, 3] });
    s.caves = [{ name: "Волчья", cap: 1, n: 1, open: true }, { name: "Орлиная", cap: 2, n: 0, open: false }];
    s.players[0].br = 0;
    s.mx = FORK;
    s = play(s, 0, { card: 0 });
    assert.equal(s.players[0].role, "dog", "вернулся к развилке, где караулит Мухтар");
  });
});

describe("Мухтар: Мухтар и тайганы", () => {
  test("Мухтар догоняет волка: тот становится тайганом, тайганы получают очки, Мухтар сыт", () => {
    let s = clean(3, { pos: [3, 10, 10] });
    s.players[0].lambs = 2;
    s.players[2].role = "dog";
    s.players[2].pos = null;
    s.noise = 3;
    s.cur = 1;
    s = play(s, 1, { card: 0 });
    // Ход тайгана 2: лаем.
    s = play(s, 2, { card: 0, mode: "bark" });
    assert.equal(s.players[0].role, "dog");
    assert.equal(s.players[0].lambs, 0);
    assert.equal(s.players[2].score, M.HUNT + 2);
    assert.equal(s.players[2].sc.hunt, M.HUNT + 2);
    assert.equal(s.fed, true);
  });

  test("сытый Мухтар бежит на 2 клетки меньше", () => {
    const s = clean(2);
    s.noise = 3;
    assert.equal(M.runReal(s), 3);
    s.fed = true;
    assert.equal(M.runReal(s), 1);
    s.mods = { tireless: true };
    s.noise = 0;
    s.fed = false;
    assert.equal(M.runLen(s), 1, "«Неутомимый» бежит хотя бы на 1");
  });

  test("кусты прячут волка от одного забега и от подножки", () => {
    let s = clean(2, { pos: [3, 10] });
    s.path[3] = "bush";
    s.noise = 4;
    s.cur = 1;
    s = play(s, 1, { card: 0 });
    assert.equal(s.players[0].role, "wolf", "в кустах не поймали");
    assert.equal(s.mx, 2);
    assert.equal(s.sniff, 3);
    assert.equal(M.hidden(s, s.players[0]), true);
    assert.equal(M.canTarget(s, 1, 0, M.CARDS.trip), false);
  });

  test("тайган: лай до 4 и «Загнать» только до развилки", () => {
    let s = clean(3, { pos: [10, 10, 10] });
    s.players[0].role = "dog";
    s.noise = 4;
    s = play(s, 0, { card: 0, mode: "bark" });
    assert.equal(s.noise, 4);
    let t = clean(3, { pos: [10, 6, 10] });
    t.players[0].role = "dog";
    t.mx = 5;
    throwsMsg(() => play(t, 0, { card: 0 }), /как сыграть/);
    throwsMsg(() => play(t, 0, { card: 0, mode: "drive", target: 0 }), /волка на тропе/);
    t = play(t, 0, { card: 0, mode: "drive", target: 1 });
    assert.equal(t.players[1].role, "dog", "загнали прямо к Мухтару");
    t.players[2].br = 0;
    t.players[2].pos = FORK + 2;
    assert.equal(M.canTarget(t, 0, 2), false);
  });
});

describe("Мухтар: особые карты", () => {
  test("«Подножка»: другой волк назад на 2, вы — вперёд на 1", () => {
    let s = clean(2, { pos: [10, 12] });
    s.players[0].hand = ["trip", "step", "step"];
    throwsMsg(() => play(s, 0, { card: 0 }), /подножки/);
    s = play(s, 0, { card: 0, target: 1 });
    assert.equal(s.players[1].pos, 10);
    assert.equal(s.players[0].pos, 11);
  });

  test("«Укус» отнимает ягнёнка у соседа", () => {
    let s = clean(2, { pos: [10, 11] });
    s.players[0].hand = ["bite", "step", "step"];
    s = play(s, 0, { card: 0, target: 1 });
    assert.equal(s.players[0].lambs, 2);
    assert.equal(s.players[1].lambs, 0);
    let far = clean(2, { pos: [10, 14] });
    far.players[0].hand = ["bite", "step", "step"];
    throwsMsg(() => play(far, 0, { card: 0, target: 1 }), /Цели для этой карты нет/);
    far = play(far, 0, { card: 0 });
    assert.match(far.log.join("\n"), /кусать некого/);
  });

  test("«Завал» убирает место и обновляет шёпот", () => {
    let s = clean(2, { caves: [2] });
    s = M.apply(s, id(s, 1), { type: "whisper", cave: 0 });
    assert.deepEqual(s.players[1].whisper, { c: 0, cap: 2, rocks: 0 });
    throwsMsg(() => M.apply(s, id(s, 1), { type: "whisper", cave: 0 }), /уже использован/);
    s.players[0].hand = ["rock", "step", "step"];
    throwsMsg(() => play(s, 0, { card: 0, cave: 5 }), /пещеру/);
    s = play(s, 0, { card: 0, cave: 0 });
    assert.equal(s.caves[0].cap, 1);
    assert.deepEqual(s.players[1].whisper, { c: 0, cap: 1, rocks: 1 });
  });

  test("«Наводка», «Затаиться», «Приманка», «Вой»", () => {
    let s = clean(2, { pos: [10, 12] });
    s.players[0].hand = ["scent", "hide", "bait"];
    s = play(s, 0, { card: 0 });
    assert.equal(s.mx, 2);
    s.cur = 0;
    s.noise = 3;
    s = play(s, 0, { card: 0 });
    assert.equal(s.noise, 1);
    s.cur = 0;
    s.mx = 6;
    s = play(s, 0, { card: 0 });
    assert.equal(s.mx, 2);
    assert.equal(s.players[0].lambs, 0);
    s.cur = 0;
    s.players[0].hand = ["bait", "howl", "step"];
    throwsMsg(() => play(s, 0, { card: 0 }), /нужен ягнёнок/);
    const before = s.players.map((p) => p.pos);
    s = play(s, 0, { card: 1 });
    assert.deepEqual(s.players.map((p) => p.pos), before.map((x) => x + 1));
  });
});

describe("Мухтар: сброс, обмен вслепую, открытый ряд", () => {
  test("сброс 1–2 карт шумит", () => {
    let s = clean(2);
    throwsMsg(() => M.apply(s, id(s, 0), { type: "swap", cards: [] }), /одну или две/);
    throwsMsg(() => M.apply(s, id(s, 0), { type: "swap", cards: [0, 1, 2] }), /одну или две/);
    s = M.apply(s, id(s, 0), { type: "swap", cards: [0, 1] });
    assert.equal(s.noise, 1);
    assert.equal(s.players[0].hand.length, 3);
    assert.equal(s.cur, 1);
  });

  test("обмен картой с другим волком", () => {
    let s = clean(2);
    s.players[0].hand = ["dash", "dash", "dash"];
    s.players[1].hand = ["step", "step", "step"];
    throwsMsg(() => M.apply(s, id(s, 0), { type: "give", card: 0, to: 0 }), /другим волком/);
    s = M.apply(s, id(s, 0), { type: "give", card: 0, to: 1 });
    assert.deepEqual(s.players[0].hand.sort(), ["dash", "dash", "step"]);
    assert.deepEqual(s.players[1].hand.sort(), ["dash", "step", "step"]);
  });

  test("карта из открытого ряда — шорох +1", () => {
    let s = clean(2);
    s.row = ["dash", "step", "step"];
    s = play(s, 0, { card: 0, take: 0 });
    assert.ok(s.players[0].hand.includes("dash"));
    assert.equal(s.noise, 1);
    assert.equal(s.row.length, M.ROW);
    throwsMsg(() => play(s, 1, { card: 0, take: 7 }), /открытом ряду/);
  });
});

describe("Мухтар: конец и очки", () => {
  test("все пещеры полны: волкам — пещера, очередь и ягнята", () => {
    let s = clean(3, { pos: [LEN - 1, LEN - 1, 3], caves: [2] });
    s.players[0].br = 0;
    s.players[1].br = 0;
    s.players[1].lambs = 2;
    s = play(s, 0, { card: 0 });
    s = play(s, 1, { card: 0 });
    assert.equal(s.status, "over");
    assert.equal(s.how, "full");
    assert.equal(s.players[0].score, M.CAVE + M.ORDER[0] + M.LAMB);
    assert.equal(s.players[1].score, M.CAVE + M.ORDER[1] + 2 * M.LAMB);
    assert.equal(s.players[2].score, 0);
    assert.equal(s.winner, 1);
    const r = M.results(s);
    assert.deepEqual(r.map((x) => x.i), [1, 0, 2]);
  });

  test("волков на тропе не осталось: незаполненная пещера кормит тайганов, волки в ней ни с чем", () => {
    let s = clean(2, { pos: [LEN - 1, 1], caves: [2] });
    s.players[0].br = 0;
    s.mx = 0;
    s.noise = 2;
    s = play(s, 0, { card: 0 });
    s = play(s, 1, { card: 0 });
    assert.equal(s.status, "over");
    assert.equal(s.how, "done");
    assert.equal(s.players[0].score, 0);
    // Пойманный сам становится тайганом, но за свою же поимку очков не получает — только за незаполненную пещеру.
    assert.equal(s.players[1].role, "dog");
    assert.equal(s.players[1].score, M.FEAST);
  });
});

describe("Мухтар: анимация и предпросмотр", () => {
  test("маршрут через развилку и обратно", () => {
    assert.deepEqual(M.route(FORK - 1, null, FORK + 1, 0), [[FORK - 1, null], [FORK, null], [FORK + 1, 0]]);
    assert.deepEqual(M.route(FORK + 1, 0, FORK + 1, 1), [[FORK + 1, 0], [FORK, null], [FORK + 1, 1]]);
  });

  test("таймлайн: Мухтар бежит после волков, поимка — когда добежал", () => {
    const ev = [{ k: "move", p: 0, from: 5, to: 7, fromBr: null, br: null }, { k: "dog", from: 0, to: 7 }, { k: "catch", p: 0 }];
    const { T, total } = M.timeline(ev);
    assert.equal(T[1].at, T[0].at + T[0].dur);
    assert.equal(T[2].at, T[1].at + T[1].dur);
    assert.ok(total >= T[2].at + 900);
    assert.ok(M.botWait({ fx: { ev } }) >= total);
  });

  test("предпросмотр не меняет состояние и не знает закрытой вместимости", () => {
    const s = clean(2), before = JSON.stringify(s);
    const v = { ...s, caves: s.caves.map((c) => ({ ...c, cap: null })) };
    const p = M.preview(v, 0, { card: 2 });
    assert.equal(p.sim.players[0].pos, 13);
    assert.equal(JSON.stringify(s), before);
    assert.match(M.preview(s, 0, { card: 9 }).error, /нет в руке/);
  });

  test("ходы бота допустимы", () => {
    const s = started(4);
    for (const m of M.moves(s, 0)) assert.doesNotThrow(() => play(s, 0, m));
  });
});

describe("Мухтар: боты доигрывают партию", () => {
  for (const [name, opt] of [["2 средних", { bots: 1 }], ["4 сложных", { bots: 3, level: "hard" }], ["6 лёгких, все дополнения", { bots: 5, level: "easy", setup: (s) => ["tireless", "flock"].reduce((x, mod) => M.apply(x, HOST, { type: "setMod", mod, on: true }), s) }]]) {
    test(name, () => {
      for (let k = 0; k < 15; k++) {
        const s = allBots(M, M.apply(lobby(M, opt), HOST, { type: "start" }));
        const { s: end } = playOut(M, s, {
          check: (x) => {
            for (const C of x.caves) assert.ok(C.n <= C.cap || C.cap < 0, "в пещере не больше мест, чем есть");
            assert.ok(x.mx >= 0 && x.mx <= FORK);
            for (const p of x.players) assert.ok(p.hand.length <= M.HAND);
          },
        });
        assert.ok(["full", "done"].includes(end.how));
        assert.equal(end.players[end.winner].score, Math.max(...end.players.map((p) => p.score)));
        assert.ok(end.caves.every((c) => c.open));
      }
    });
  }
});
