// Общее для всех шести игр: лобби, старт, пауза голосованием, «Отдать боту» и «Вернуть управление».
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { HOST, lobby, throwsMsg } = require("./helpers");

const GAMES = {
  zhailoo: { R: require("../shared/logic.js"), min: 2, max: 8, levels: true, mod: "fate", timer: 60 },
  nomad: { R: require("../shared/nomad.js"), min: 2, max: 6, levels: true, mod: "berkut", timer: 60 },
  mukhtar: { R: require("../shared/mukhtar.js"), min: 2, max: 6, levels: true, mod: "flock", timer: 30 },
  bunker: { R: require("../shared/bunker.js"), min: 4, max: 12, levels: false, mod: null, timer: 30 },
  mafia: { R: require("../shared/mafia.js"), min: 5, max: 12, levels: false, mod: "don", timer: 30 },
  durak: { R: require("../shared/durak.js"), min: 2, max: 6, levels: true, mod: "perevod", timer: 15 },
};

for (const [name, G] of Object.entries(GAMES)) {
  const { R } = G;
  describe(`${name}: лобби`, () => {
    test("новая игра: создатель — единственный игрок и хозяин", () => {
      const s = R.newGame("ABCDE", HOST);
      assert.equal(s.code, "ABCDE");
      assert.equal(s.status, "lobby");
      assert.equal(s.host, HOST);
      assert.equal(s.players.length, 1);
      assert.equal(s.players[0].id, HOST);
      assert.equal(s.players[0].bot, false);
    });

    test("вход, повторный вход и выход", () => {
      let s = R.newGame("ABCDE", HOST);
      s = R.apply(s, "guest-1234", { type: "join" });
      assert.equal(s.players.length, 2);
      throwsMsg(() => R.apply(s, "guest-1234", { type: "join" }), /уже в игре/);
      s = R.apply(s, "guest-1234", { type: "leave" });
      assert.equal(s.players.length, 1);
      throwsMsg(() => R.apply(s, "guest-1234", { type: "leave" }), /не в игре/);
    });

    test("apply не меняет исходное состояние", () => {
      const s = R.newGame("ABCDE", HOST), before = JSON.stringify(s);
      R.apply(s, "guest-1234", { type: "join" });
      assert.equal(JSON.stringify(s), before);
    });

    test("уход создателя передаёт комнату человеку; последний человек закрывает комнату", () => {
      let s = R.newGame("ABCDE", HOST);
      s = R.apply(s, HOST, { type: "addBot" });
      s = R.apply(s, "guest-1234", { type: "join" });
      s = R.apply(s, HOST, { type: "leave" });
      assert.equal(s.host, "guest-1234");
      assert.equal(R.apply(s, "guest-1234", { type: "leave" }), null);
    });

    test("настройки меняет только создатель", () => {
      let s = R.newGame("ABCDE", HOST);
      s = R.apply(s, "guest-1234", { type: "join" });
      throwsMsg(() => R.apply(s, "guest-1234", { type: "addBot" }), /создатель/);
      throwsMsg(() => R.apply(s, "guest-1234", { type: "setTimer", seconds: G.timer }), /создатель/);
      throwsMsg(() => R.apply(s, "guest-1234", { type: "start" }), /создатель/);
    });

    test("боты: имена не повторяются, лимит мест", () => {
      let s = R.newGame("ABCDE", HOST);
      while (s.players.length < G.max) s = R.apply(s, HOST, { type: "addBot" });
      const names = s.players.filter((p) => p.bot).map((p) => p.name);
      assert.equal(new Set(names).size, names.length);
      throwsMsg(() => R.apply(s, HOST, { type: "addBot" }), /Мест нет/);
      throwsMsg(() => R.apply(s, "late-12345", { type: "join" }), /Мест нет/);
    });

    if (G.levels) {
      test("сложность бота", () => {
        let s = lobby(R, { bots: 1, level: "hard" });
        assert.equal(s.players[1].level, "hard");
        s = R.apply(s, HOST, { type: "setBotLevel", i: 1, level: "easy" });
        assert.equal(s.players[1].level, "easy");
        throwsMsg(() => R.apply(s, HOST, { type: "setBotLevel", i: 1, level: "godlike" }), /сложность/);
        throwsMsg(() => R.apply(s, HOST, { type: "setBotLevel", i: 0, level: "easy" }), /не бот/);
        s = R.apply(s, HOST, { type: "addBot", level: "nonsense" });
        assert.equal(s.players[2].level, "medium");
      });
    }

    test("таймер хода", () => {
      let s = R.newGame("ABCDE", HOST);
      s = R.apply(s, HOST, { type: "setTimer", seconds: G.timer });
      assert.equal(s.turnTime, G.timer);
      s = R.apply(s, HOST, { type: "setTimer", seconds: 0 });
      assert.equal(s.turnTime, 0);
      throwsMsg(() => R.apply(s, HOST, { type: "setTimer", seconds: 7 }), /таймер/);
    });

    test("дополнения", () => {
      let s = R.newGame("ABCDE", HOST);
      // В «Бункере» дополнений нет вовсе — setMod там просто неизвестное действие.
      throwsMsg(() => R.apply(s, HOST, { type: "setMod", mod: "nope", on: true }), G.mod ? /дополнение/ : /./);
      if (!G.mod) return;
      s = R.apply(s, HOST, { type: "setMod", mod: G.mod, on: true });
      assert.equal(s.mods[G.mod], true);
      s = R.apply(s, HOST, { type: "setMod", mod: G.mod, on: false });
      assert.equal(s.mods[G.mod], false);
    });

    test("исключение игрока; себя исключить нельзя", () => {
      let s = lobby(R, { bots: 1 });
      throwsMsg(() => R.apply(s, HOST, { type: "kick", i: 0 }), /Нельзя/);
      s = R.apply(s, HOST, { type: "kick", i: 1 });
      assert.equal(s.players.length, 1);
    });

    test(`старт: нужно минимум ${G.min} игрока`, () => {
      const s = lobby(R, { bots: G.min - 2 });
      throwsMsg(() => R.apply(s, HOST, { type: "start" }), /минимум/);
      const ok = R.apply(R.apply(s, HOST, { type: "addBot" }), HOST, { type: "start" });
      assert.equal(ok.status, "play");
      assert.equal(ok.players.length, G.min);
      assert.equal(new Set(ok.players.map((p) => p.color)).size, G.min, "у всех разные цвета");
    });

    test("до старта игровые действия запрещены", () => {
      throwsMsg(() => R.apply(R.newGame("ABCDE", HOST), HOST, { type: "zzz" }), /не началась/);
    });
  });

  describe(`${name}: в партии`, () => {
    const started = (humans) => R.apply(lobby(R, { humans, bots: Math.max(0, G.min - 1 - humans) }), HOST, { type: "start" });

    test("зритель не может ходить", () => {
      throwsMsg(() => R.apply(started(0), "stranger-1", { type: "pause", yes: true }), /зритель/);
    });

    test("пауза: один человек ставит и снимает сам, на паузе боты стоят и ходы запрещены", () => {
      let s = started(0);
      s = R.apply(s, HOST, { type: "pause", yes: true });
      assert.equal(s.paused, true);
      assert.equal(R.botPending(s), -1);
      assert.equal(R.botStep(s), null);
      throwsMsg(() => R.apply(s, HOST, { type: "zzz" }), /паузе/);
      s = R.apply(s, HOST, { type: "pause", yes: true });
      assert.equal(s.paused, false);
    });

    test("пауза: с тремя людьми нужно большинство, «нет» проваливает голосование", () => {
      let s = started(2);
      const ids = s.players.filter((p) => !p.bot).map((p) => p.id);
      assert.equal(ids.length, 3);
      s = R.apply(s, ids[0], { type: "pause", yes: true });
      assert.ok(!s.paused);
      assert.ok(s.pauseVote);
      throwsMsg(() => R.apply(s, ids[0], { type: "pause", yes: true }), /уже проголосовали/);
      const passed = R.apply(s, ids[1], { type: "pause", yes: true });
      assert.equal(passed.paused, true);
      assert.equal(passed.pauseVote, null);
      let failed = R.apply(s, ids[1], { type: "pause", yes: false });
      failed = R.apply(failed, ids[2], { type: "pause", yes: false });
      assert.ok(!failed.paused);
      assert.equal(failed.pauseVote, null);
      throwsMsg(() => R.apply(started(2), ids[0], { type: "pause", yes: false }), /Голосования нет/);
    });

    test("«Отдать боту» и «Вернуть управление»", () => {
      let s = started(1);
      const guest = s.players.find((p) => p.id === "human-0-xxxx");
      const seat = s.players.indexOf(guest);
      s = R.apply(s, "human-0-xxxx", { type: "abandon" });
      const B = s.players[seat];
      assert.equal(B.bot, true);
      assert.equal(B.was, "human-0-xxxx");
      assert.notEqual(B.id, "human-0-xxxx");
      throwsMsg(() => R.apply(s, "human-0-xxxx", { type: "pause", yes: true }), /зритель/);
      throwsMsg(() => R.apply(s, "stranger-1", { type: "reclaim" }), /Нет места/);
      s = R.apply(s, "human-0-xxxx", { type: "reclaim" });
      assert.equal(s.players[seat].bot, false);
      assert.equal(s.players[seat].id, "human-0-xxxx");
      assert.equal(s.players[seat].was, undefined);
    });

    test("уход создателя передаёт хозяина другому человеку", () => {
      let s = started(1);
      s = R.apply(s, HOST, { type: "abandon" });
      assert.equal(s.host, "human-0-xxxx");
    });

    test("ушедший создатель снимается с голосования за паузу", () => {
      let s = started(2);
      s = R.apply(s, HOST, { type: "pause", yes: true });
      const seat = s.players.findIndex((p) => p.id === HOST);
      s = R.apply(s, HOST, { type: "abandon" });
      assert.ok(!s.pauseVote.yes.includes(seat));
    });

    test("view/turnKey/phaseTime/botPending работают на свежей партии", () => {
      const s = started(0);
      assert.equal(typeof R.turnKey(s), "string");
      assert.equal(typeof R.phaseTime(s), "number");
      assert.equal(typeof R.botPending(s), "number");
      if (R.view) assert.equal(R.view(s, HOST).status, "play");
    });
  });
}
