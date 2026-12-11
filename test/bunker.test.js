// «Бункер»: раздача карт, раунды, открытие карт, обсуждение, голосование, выбывание, видимость, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const B = require("../shared/bunker.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

function started(n, setup) {
  return B.apply(lobby(B, { humans: n - 1, setup }), HOST, { type: "start" });
}
const id = (s, i) => s.players[i].id;
const act = (s, i, a) => B.apply(s, id(s, i), a);
// Все говорящие по очереди открывают первую закрытую карту (в первом раунде — профессию).
function round(s) {
  const r = s.round;
  while (s.phase === "speech" && s.round === r) {
    const P = s.players[s.cur];
    const key = s.round === 1 ? "prof" : B.TRAITS.map(([k]) => k).find((k) => !P.open.includes(k));
    if (!s.revealed) s = act(s, s.cur, { type: "reveal", key });
    s = act(s, s.cur, { type: "done" });
  }
  return s;
}
function readyAll(s) {
  for (const i of B.alive(s)) if (s.phase === "talk") s = act(s, i, { type: "ready" });
  return s;
}
function voteAll(s, votes) {
  for (const i of B.alive(s)) if ((s.phase === "vote" || s.phase === "revote") && s.votes[i] === undefined) s = act(s, i, { type: "vote", target: votes[i] ?? null });
  return s;
}

describe("Бункер: начало", () => {
  test("у каждого полный набор разных карт, мест — половина", () => {
    for (const n of [4, 5, 9, 12]) {
      const s = started(n);
      assert.equal(s.seats, Math.floor(n / 2));
      assert.equal(s.features.length, 3);
      assert.ok(B.CATS.some((c) => c.name === s.cat.name));
      for (const [k] of B.TRAITS) {
        const vals = s.players.map((p) => p.cards[k]);
        assert.ok(vals.every(Boolean), `карта ${k} у всех`);
        if (k !== "bio") assert.equal(new Set(vals).size, n, `карты ${k} не повторяются`);
      }
      assert.match(s.players[0].cards.bio, /^(Мужчина|Женщина), \d+ (год|года|лет)$/);
      assert.equal(s.phase, "speech");
      assert.equal(s.round, 1);
    }
  });

  test("время обсуждения", () => {
    let s = lobby(B, {});
    s = B.apply(s, HOST, { type: "setTalk", seconds: 180 });
    assert.equal(s.talk, 180);
    throwsMsg(() => B.apply(s, HOST, { type: "setTalk", seconds: 5 }), /обсуждения/);
  });
});

describe("Бункер: раунды", () => {
  test("первый раунд — только профессия и без голосования", () => {
    let s = started(4);
    const c = s.cur;
    throwsMsg(() => act(s, (c + 1) % 4, { type: "reveal", key: "prof" }), /другой игрок/);
    throwsMsg(() => act(s, c, { type: "done" }), /Сначала откройте/);
    throwsMsg(() => act(s, c, { type: "reveal", key: "health" }), /профессию/);
    throwsMsg(() => act(s, c, { type: "reveal", key: "nope" }), /Нет такой/);
    s = act(s, c, { type: "reveal", key: "prof" });
    throwsMsg(() => act(s, c, { type: "reveal", key: "prof" }), /уже открыли/);
    s = round(s);
    assert.equal(s.round, 2);
    assert.equal(s.phase, "speech");
    assert.ok(s.players.every((p) => p.open.includes("prof")));
  });

  test("со второго раунда: обсуждение, готовность, голосование, выбывание", () => {
    let s = round(round(started(4)));
    assert.equal(s.phase, "talk");
    throwsMsg(() => act(s, 0, { type: "vote", target: 1 }), /не голосуют/);
    s = act(s, 0, { type: "ready" });
    assert.equal(s.phase, "talk");
    s = readyAll(s);
    assert.equal(s.phase, "vote");
    throwsMsg(() => act(s, 0, { type: "vote", target: 0 }), /нельзя/);
    s = voteAll(s, { 0: 3, 1: 3, 2: 3, 3: 0 });
    assert.equal(s.players[3].out, true);
    assert.equal(s.players[3].outRound, 2);
    assert.equal(s.players[3].open.length, B.TRAITS.length, "выбывший раскрывает все карты");
    throwsMsg(() => act(s, 3, { type: "ready" }), /не попали/);
    assert.equal(s.round, 3);
    s = readyAll(round(s));
    s = voteAll(s, { 0: 2, 1: 2, 2: 0 });
    assert.equal(s.status, "over");
    assert.deepEqual(s.winners, [0, 1]);
    const r = B.results(s);
    assert.deepEqual(r.map((x) => x.place), [1, 1, 3, 4]);
    assert.equal(r.find((x) => x.i === 3).place, 4, "выбывший первым — последний");
  });

  test("боты не задерживают начало голосования", () => {
    let s = B.apply(lobby(B, { bots: 3 }), HOST, { type: "start" });
    s.phase = "talk";
    s.ready = [];
    s.round = 2;
    const me = s.players.findIndex((p) => !p.bot);
    s = act(s, me, { type: "ready" });
    assert.equal(s.phase, "vote");
  });

  test("за столом одни боты (человек отдал место) — обсуждение не ждёт таймера", () => {
    let s = allBots(B, B.apply(lobby(B, { bots: 5 }), HOST, { type: "start" }));
    for (let steps = 0; s.status === "play" && steps < 5000; steps++) {
      const next = B.botStep(s);
      assert.ok(next, `боты стоят в фазе «${s.phase}» и ждут таймера`);
      s = next;
    }
    assert.equal(s.status, "over");
  });

  test("пока за столом есть живой человек, боты сами обсуждение не заканчивают", () => {
    let s = B.apply(lobby(B, { bots: 3 }), HOST, { type: "start" });
    s.phase = "talk";
    s.ready = [];
    s.round = 2;
    assert.equal(B.botPending(s), -1);
  });

  test("ничья — переголосование, вторая ничья — жребий", () => {
    let s = readyAll(round(round(started(4))));
    s = voteAll(s, { 0: 1, 1: 0, 2: 1, 3: 0 });
    assert.equal(s.phase, "revote");
    assert.deepEqual(s.cands.sort(), [0, 1]);
    throwsMsg(() => act(s, 2, { type: "vote", target: 3 }), /нельзя/);
    s = voteAll(s, { 0: 1, 1: 0, 2: 1, 3: 0 });
    assert.equal(s.outs.length, 1);
    assert.ok([0, 1].includes(s.outs[0]));
    assert.match(s.log.join("\n"), /по жребию/);
  });
});

describe("Бункер: видимость и таймер", () => {
  test("у чужих видны только открытые карты, голоса скрыты", () => {
    let s = started(4);
    const c = s.cur, other = (c + 1) % 4;
    s = act(s, c, { type: "reveal", key: "prof" });
    const v = B.view(s, id(s, other));
    assert.deepEqual(v.players[c].cards, { prof: s.players[c].cards.prof });
    assert.deepEqual(v.players[other].cards, s.players[other].cards);
    const over = structuredClone(s);
    over.status = "over";
    assert.deepEqual(B.view(over, id(s, other)).players[c].cards, s.players[c].cards);
    let t = readyAll(round(round(started(4))));
    t = act(t, 0, { type: "vote", target: 1 });
    assert.deepEqual(B.view(t, id(t, 2)).votes, { 0: true });
  });

  test("время вышло: карта открывается сама, обсуждение переходит в голосование, молчуны воздерживаются", () => {
    let s = started(4);
    s.turnTime = 30;
    assert.equal(B.phaseTime(s), 30);
    const c = s.cur;
    s = B.timeoutStep(s);
    assert.ok(s.players[c].open.includes("prof"));
    assert.notEqual(s.cur, c);
    s = round(round(s));
    assert.equal(B.phaseTime(s), s.talk);
    s = B.timeoutStep(s);
    assert.equal(s.phase, "vote");
    assert.equal(B.phaseTime(s), B.VOTE_TIME);
    s = act(s, 0, { type: "vote", target: 2 });
    s = B.timeoutStep(s);
    assert.equal(s.players[2].out, true);
  });

  test("чат: писать могут только сидящие за столом", () => {
    assert.match(B.chatCheck({}, -1), /только игроки/);
    assert.equal(B.chatCheck({}, 0), null);
  });
});

describe("Бункер: боты доигрывают партию", () => {
  for (const n of [4, 7, 12]) {
    test(`${n} игроков`, () => {
      for (let k = 0; k < 10; k++) {
        const s = allBots(B, B.apply(lobby(B, { bots: n - 1 }), HOST, { type: "start" }));
        const { s: end } = playOut(B, s);
        assert.equal(B.alive(end).length, Math.floor(n / 2));
        assert.equal(end.outs.length, n - Math.floor(n / 2));
        assert.ok(end.players.every((p) => p.open.length === B.TRAITS.length));
      }
    });
  }
});
