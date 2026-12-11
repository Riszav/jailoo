// «Дурак»: раздача, ход, подкидывание, отбой, «Беру», перевод, добор, выход, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const K = require("../shared/durak.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

function started(n = 2, setup) {
  return K.apply(lobby(K, { humans: n - 1, setup }), HOST, { type: "start" });
}
// Расклад вручную: руки, колода (последняя карта тянется первой), козырь, кто ходит.
function deal(hands, { trump = "h", deck = [], attacker = 0, mods = {} } = {}) {
  const s = started(hands.length);
  s.mods = mods;
  hands.forEach((h, i) => { s.players[i].hand = [...h]; });
  Object.assign(s, { deck: [...deck], trump, trumpCard: deck[0] || "6" + trump, table: [], discard: 0, first: true, taking: false, closing: null, passed: {}, attacker });
  s.def = (attacker + 1) % hands.length;
  return s;
}
const id = (s, i) => s.players[i].id;
// Закрыть кон (на сервере это делает botStep после паузы).
const close = (s) => { assert.ok(s.closing, "кон должен закрываться"); return K.botStep(s); };
const total = (s) => s.deck.length + s.discard + s.players.reduce((a, p) => a + p.hand.length, 0) + s.table.reduce((a, x) => a + (x.d ? 2 : 1), 0);

describe("Дурак: раздача", () => {
  test("по 6 карт, козырь — нижняя карта колоды, первым ходит младший козырь", () => {
    for (let k = 0; k < 30; k++) {
      const s = started(4);
      assert.ok(s.players.every((p) => p.hand.length === 6));
      assert.equal(s.deck.length, 36 - 24);
      assert.equal(s.deck[0], s.trumpCard);
      assert.equal(s.trump, K.suitOf(s.trumpCard));
      assert.equal(total(s), 36);
      const all = [...s.deck, ...s.players.flatMap((p) => p.hand)];
      assert.equal(new Set(all).size, 36);
      const trumps = s.players.flatMap((p, i) => p.hand.filter((c) => K.suitOf(c) === s.trump).map((c) => ({ i, r: K.rankOf(c) })));
      if (trumps.length) assert.equal(s.attacker, trumps.sort((a, b) => a.r - b.r)[0].i);
      assert.equal(s.def, (s.attacker + 1) % 4);
      assert.equal(s.cur, s.attacker);
    }
  });

  test("колода на 52 карты", () => {
    const s = started(6, (x) => K.apply(x, HOST, { type: "setMod", mod: "deck52", on: true }));
    assert.equal(total(s), 52);
  });

  test("достоинства, масти, кто кого бьёт", () => {
    assert.equal(K.rankOf("10s"), 10);
    assert.equal(K.suitOf("10s"), "s");
    assert.equal(K.cardRu("14h"), "Т♥");
    assert.equal(K.cardRu("11c"), "В♣");
    assert.ok(K.beats("6s", "7s", "h"));
    assert.ok(!K.beats("7s", "6s", "h"));
    assert.ok(K.beats("14s", "6h", "h"), "козырь бьёт любую некозырную");
    assert.ok(!K.beats("6h", "14s", "h"));
    assert.ok(!K.beats("6s", "7c", "h"), "другая масть не бьёт");
  });
});

describe("Дурак: кон", () => {
  test("ход, отбой, подкидывание, «Бито» — отбившийся ходит следующим", () => {
    let s = deal([["6s", "6c", "9d", "10d", "11d", "12d"], ["7s", "7c", "13d", "14d", "8c", "9c"]], { deck: ["6h", "7h", "8h", "9h"] });
    throwsMsg(() => K.apply(s, id(s, 1), { type: "attack", card: "7s" }), /отбиваетесь/);
    throwsMsg(() => K.apply(s, id(s, 0), { type: "attack", card: "14h" }), /нет/);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    assert.equal(s.cur, 1);
    assert.deepEqual(K.targets(s, "7s"), [0]);
    throwsMsg(() => K.apply(s, id(s, 1), { type: "defend", card: "7c", on: 0 }), /не бьёт/);
    s = K.apply(s, id(s, 1), { type: "defend", card: "7s", on: 0 });
    // Подкинуть можно только достоинство со стола (6 или 7).
    assert.deepEqual(K.addable(s, 0), ["6c"]);
    throwsMsg(() => K.apply(s, id(s, 0), { type: "attack", card: "9d" }), /того же достоинства/);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6c" });
    throwsMsg(() => K.apply(s, id(s, 0), { type: "pass" }), /Ждём/);
    s = K.apply(s, id(s, 1), { type: "defend", card: "7c", on: 1 });
    // Подкидывать больше нечего — кон закрывается сам.
    assert.equal(s.closing, "bito");
    throwsMsg(() => K.apply(s, id(s, 0), { type: "attack", card: "9d" }), /закрывается/);
    s = close(s);
    assert.equal(s.discard, 4);
    assert.equal(s.first, false);
    assert.equal(s.attacker, 1);
    assert.equal(s.def, 0);
    // Добор: сначала атаковавший, потом отбивавшийся.
    assert.equal(s.players[0].hand.length, 6);
    assert.equal(s.players[1].hand.length, 6);
    assert.equal(s.deck.length, 0);
    assert.equal(total(s), 16);
  });

  test("«Беру»: подкидывают вдогонку, отбивающийся забирает всё и пропускает ход", () => {
    let s = deal([["6s", "6c", "7d", "10d", "11d", "12d"], ["14h", "7c", "8c", "9c", "10c", "13c"], ["6h", "6d", "9s", "10s", "11s", "12s"]]);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    throwsMsg(() => K.apply(s, id(s, 0), { type: "take" }), /Берёт только/);
    s = K.apply(s, id(s, 1), { type: "take" });
    assert.equal(s.taking, true);
    throwsMsg(() => K.apply(s, id(s, 1), { type: "defend", card: "14h", on: 0 }), /уже берёте/);
    s = K.apply(s, id(s, 2), { type: "attack", card: "6h" });
    s = K.apply(s, id(s, 0), { type: "attack", card: "6c" });
    s = K.apply(s, id(s, 0), { type: "pass" });
    assert.equal(s.closing, null, "у игрока 2 ещё есть шестёрка, а он не спасовал");
    s = K.apply(s, id(s, 2), { type: "pass" });
    assert.equal(s.closing, "take");
    s = close(s);
    assert.equal(s.players[1].hand.length, 9);
    assert.equal(s.players[1].st.took, 1);
    assert.equal(s.attacker, 2, "взявший пропускает ход");
    assert.equal(s.def, 0);
  });

  test("в первом кону не больше 5 карт, и не больше, чем карт у отбивающегося", () => {
    let s = deal([["6s", "6c", "6d", "6h", "7s", "7c"], ["14h", "14s"]]);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    s = K.apply(s, id(s, 0), { type: "attack", card: "6c" });
    throwsMsg(() => K.apply(s, id(s, 0), { type: "attack", card: "6d" }), /хватает карт/);
    let t = deal([["6s", "6c", "6d", "6h", "7s", "7c"], ["14h", "14s", "13d", "13c", "13h", "13s"], ["14d", "7h", "8s", "8c", "8d", "8h"]]);
    t = K.apply(t, id(t, 0), { type: "attack", card: "6s" });
    t = K.apply(t, id(t, 0), { type: "attack", card: "6c" });
    t = K.apply(t, id(t, 0), { type: "attack", card: "6d" });
    t = K.apply(t, id(t, 0), { type: "attack", card: "6h" });
    t = K.apply(t, id(t, 1), { type: "defend", card: "14s", on: 0 });
    t = K.apply(t, id(t, 2), { type: "attack", card: "14d" });
    assert.equal(t.table.length, 5);
    throwsMsg(() => K.apply(t, id(t, 0), { type: "attack", card: "7s" }), /хватает карт/);
  });

  test("переводной: перевод картой того же достоинства на следующего", () => {
    let s = deal([["6s", "9c", "10c", "11c", "12c", "13c"], ["6c", "7s", "8s", "9s", "10s", "11s"], ["7d", "8d", "9d", "10d", "11d", "12d"]], { mods: { perevod: true } });
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    assert.ok(K.canTransfer(s, 1, "6c"));
    assert.ok(!K.canTransfer(s, 1, "7s"));
    s = K.apply(s, id(s, 1), { type: "transfer", card: "6c" });
    assert.equal(s.attacker, 1);
    assert.equal(s.def, 2);
    assert.equal(s.table.length, 2);
    assert.equal(s.players[1].st.moved, 1);
    // Без дополнения перевода нет.
    let t = deal([["6s"], ["6c", "7s"], ["7d", "8d"]]);
    t = K.apply(t, id(t, 0), { type: "attack", card: "6s" });
    throwsMsg(() => K.apply(t, id(t, 1), { type: "transfer", card: "6c" }), /перевести нельзя/);
  });

  test("перевод нельзя, когда хоть одна карта отбита", () => {
    let s = deal([["6s", "6d", "10c"], ["6c", "7s", "7d"], ["8d", "9d", "10d"]], { mods: { perevod: true } });
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    s = K.apply(s, id(s, 0), { type: "attack", card: "6d" });
    s = K.apply(s, id(s, 1), { type: "defend", card: "7s", on: 0 });
    assert.equal(K.canTransfer(s, 1, "6c"), false);
  });

  test("выход из игры и дурак", () => {
    let s = deal([["6s"], ["7s", "8c"]]);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    s = K.apply(s, id(s, 1), { type: "defend", card: "7s", on: 0 });
    s = close(s);
    assert.equal(s.status, "over");
    assert.equal(s.durak, 1);
    assert.equal(s.players[0].place, 1);
    assert.deepEqual(s.winners, [0]);
    const r = K.results(s);
    assert.equal(r[0].i, 0);
    assert.equal(r[1].durak, true);
    assert.equal(r[1].vp, 0);
  });

  test("ничья: карты кончились у всех разом", () => {
    let s = deal([["6s"], ["7s"]]);
    s = K.apply(s, id(s, 0), { type: "attack", card: "6s" });
    s = K.apply(s, id(s, 1), { type: "defend", card: "7s", on: 0 });
    s = close(s);
    assert.equal(s.status, "over");
    assert.equal(s.durak, null);
    assert.match(s.log.at(-1), /ничья/);
  });
});

describe("Дурак: видимость и таймер", () => {
  test("чужие руки и колода скрыты, число карт видно", () => {
    const s = started(3), me = s.players[0].id, v = K.view(s, me);
    assert.deepEqual(v.players[0].hand, s.players[0].hand);
    assert.deepEqual(v.players[1].hand, []);
    assert.equal(v.players[1].handCount, 6);
    assert.deepEqual(v.deck, []);
    assert.equal(v.deckCount, s.deck.length);
    assert.equal(v.trumpCard, s.trumpCard);
  });

  test("время вышло: атакующий ходит младшей, отбивающийся берёт, остальные пасуют", () => {
    let s = deal([["6s", "14h"], ["7c", "8c"], ["9d", "6d"]]);
    s = K.timeoutStep(s);
    assert.deepEqual(s.table[0], { a: "6s", d: null });
    s = K.timeoutStep(s);
    assert.equal(s.taking, true);
    s = K.timeoutStep(s);
    assert.equal(s.closing, "take");
    assert.equal(K.timeoutStep(s), null);
    assert.equal(K.phaseTime(s), 0);
  });
});

describe("Дурак: боты доигрывают партию", () => {
  const cases = [
    ["2 средних", { bots: 1 }],
    ["4 сложных, переводной", { bots: 3, level: "hard", setup: (s) => K.apply(s, HOST, { type: "setMod", mod: "perevod", on: true }) }],
    ["6 лёгких, 52 карты", { bots: 5, level: "easy", setup: (s) => K.apply(s, HOST, { type: "setMod", mod: "deck52", on: true }) }],
  ];
  for (const [name, opt] of cases) {
    test(name, () => {
      for (let k = 0; k < 20; k++) {
        let s = allBots(K, K.apply(lobby(K, opt), HOST, { type: "start" }));
        const N = total(s);
        const { s: end } = playOut(K, s, {
          check: (x) => {
            assert.equal(total(x), N, "карты не теряются и не появляются");
            for (const p of x.players) assert.equal(new Set(p.hand).size, p.hand.length);
          },
        });
        const lost = end.players.filter((p) => p.hand.length > 0);
        assert.ok(lost.length <= 1);
        if (end.durak != null) assert.equal(end.players[end.durak].hand.length > 0, true);
        const places = end.players.map((p) => p.place);
        assert.ok(places.every((x) => x >= 1 && x <= end.players.length));
      }
    });
  }
});
