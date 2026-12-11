// «Мафия»: роли, ночь, день, голосование, победа, что кому видно, чат, таймер, боты.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const F = require("../shared/mafia.js");
const { HOST, lobby, allBots, playOut, throwsMsg } = require("./helpers");

function started(n, setup) {
  return F.apply(lobby(F, { humans: n - 1, setup }), HOST, { type: "start" });
}
// Партия людей с заданными ролями по местам.
function game(roles, mods) {
  const s = started(roles.length);
  if (mods) s.mods = mods;
  roles.forEach((r, i) => { s.players[i].role = r; });
  return s;
}
const id = (s, i) => s.players[i].id;
const act = (s, i, a) => F.apply(s, id(s, i), a);
// Базовый расклад: 0 — мафия, 1 — шериф, 2 — доктор, 3 и 4 — мирные.
const ROLES5 = ["mafia", "sheriff", "doctor", "civ", "civ"];
function night(s, { kill, heal, check }) {
  for (const i of F.alive(s)) {
    const P = s.players[i];
    if (s.phase !== "night") break;
    if (F.isMafia(P)) s = act(s, i, { type: "kill", target: kill });
    else if (P.role === "doctor") s = act(s, i, { type: "heal", target: heal });
    else if (P.role === "sheriff") s = act(s, i, { type: "check", target: check });
  }
  return s;
}
// Все по очереди молчат, кроме тех, кто выставляет: noms — {кто: кого}.
function speeches(s, noms = {}) {
  while (s.phase === "speech") {
    const c = s.cur;
    if (noms[c] != null) s = act(s, c, { type: "nominate", target: noms[c] });
    s = act(s, c, { type: "done" });
  }
  return s;
}
function voteAll(s, votes) {
  for (const i of F.alive(s)) if ((s.phase === "vote" || s.phase === "revote") && s.votes[i] === undefined) s = act(s, i, { type: "vote", target: votes[i] ?? null });
  return s;
}

describe("Мафия: раздача ролей", () => {
  test("число мафии по числу игроков, шериф и доктор всегда есть", () => {
    for (const [n, m] of [[5, 1], [6, 2], [8, 2], [9, 3], [12, 3]]) {
      const s = started(n), roles = s.players.map((p) => p.role);
      assert.equal(roles.filter((r) => r === "mafia" || r === "don").length, m);
      assert.equal(roles.filter((r) => r === "sheriff").length, 1);
      assert.equal(roles.filter((r) => r === "doctor").length, 1);
      assert.equal(roles.filter((r) => r === "don").length, m >= 2 ? 1 : 0);
      assert.equal(s.phase, "night");
      assert.equal(s.day, 1);
    }
  });

  test("без дополнения «Дон» дона нет", () => {
    const s = started(8, (x) => F.apply(x, HOST, { type: "setMod", mod: "don", on: false }));
    assert.ok(!s.players.some((p) => p.role === "don"));
  });
});

describe("Мафия: ночь", () => {
  test("убийство, лечение и проверка; ночь кончается, когда все сходили", () => {
    let s = game(ROLES5);
    throwsMsg(() => act(s, 3, { type: "kill", target: 4 }), /только мафия/);
    throwsMsg(() => act(s, 0, { type: "kill", target: 0 }), /не из мафии/);
    throwsMsg(() => act(s, 0, { type: "heal", target: 3 }), /только доктор/);
    throwsMsg(() => act(s, 1, { type: "check", target: 1 }), /живого/);
    s = act(s, 0, { type: "kill", target: 3 });
    s = act(s, 1, { type: "check", target: 0 });
    throwsMsg(() => act(s, 1, { type: "check", target: 4 }), /уже проверили/);
    assert.equal(s.phase, "night");
    s = act(s, 2, { type: "heal", target: 4 });
    assert.equal(s.phase, "speech");
    assert.equal(s.players[3].dead, true);
    assert.equal(s.players[3].how, "night");
    assert.deepEqual(s.lastNight, { day: 1, killed: 3, saved: false });
    assert.deepEqual(s.players[1].checks, [{ t: 0, day: 1, mafia: true }]);
    assert.match(s.log.join("\n"), /убит @3 \(мирный житель\)/);
  });

  test("доктор спасает выбранного мафией", () => {
    let s = night(game(ROLES5), { kill: 3, heal: 3, check: 4 });
    assert.equal(s.players[3].dead, false);
    assert.equal(s.lastNight.saved, true);
  });

  test("доктор: не одного и того же две ночи подряд, себя — один раз", () => {
    let s = night(game(ROLES5), { kill: null, heal: 2, check: 3 });
    assert.equal(s.players[2].selfHeal, true);
    s = speeches(s);
    assert.equal(s.phase, "night");
    assert.equal(s.day, 2);
    throwsMsg(() => act(s, 2, { type: "heal", target: 2 }), /две ночи подряд/);
    s.players[2].lastHeal = 4;
    throwsMsg(() => act(s, 2, { type: "heal", target: 2 }), /один раз за игру/);
  });

  test("дон ищет шерифа, своих не проверяет; при ничьей у мафии решает дон", () => {
    let s = game(["don", "mafia", "sheriff", "doctor", "civ", "civ", "civ"], { don: true, reveal: true });
    throwsMsg(() => act(s, 0, { type: "check", target: 1 }), /Своих/);
    s = act(s, 0, { type: "check", target: 2 });
    s = act(s, 0, { type: "kill", target: 4 });
    s = act(s, 1, { type: "kill", target: 5 });
    s = act(s, 2, { type: "check", target: 6 });
    s = act(s, 3, { type: "heal", target: 6 });
    assert.deepEqual(s.players[0].checks, [{ t: 2, day: 1, sheriff: true }]);
    assert.equal(s.players[4].dead, true, "голос дона решает");
    assert.equal(s.players[5].dead, false);
  });

  test("мафия без единого голоса никого не убивает (время вышло)", () => {
    let s = game(ROLES5);
    s = F.timeoutStep(s);
    assert.equal(s.phase, "speech");
    assert.equal(s.lastNight.killed, null);
    assert.equal(F.alive(s).length, 5);
  });
});

describe("Мафия: день", () => {
  test("речь, выставление, голосование, казнь", () => {
    let s = night(game(ROLES5), { kill: 4, heal: 3, check: 0 });
    assert.deepEqual(s.order, [0, 1, 2, 3]);
    throwsMsg(() => act(s, 1, { type: "nominate", target: 0 }), /в свою речь/);
    throwsMsg(() => act(s, 0, { type: "nominate", target: 4 }), /живого/);
    s = act(s, 0, { type: "nominate", target: 3 });
    throwsMsg(() => act(s, 0, { type: "nominate", target: 1 }), /уже выставили/);
    s = act(s, 0, { type: "done" });
    throwsMsg(() => act(s, 1, { type: "nominate", target: 3 }), /уже выставлен/);
    s = act(s, 1, { type: "nominate", target: 0 });
    s = speeches(s);
    assert.equal(s.phase, "vote");
    assert.deepEqual(s.cands, [3, 0]);
    throwsMsg(() => act(s, 0, { type: "vote", target: 0 }), /нельзя/);
    throwsMsg(() => act(s, 0, { type: "vote", target: 2 }), /нельзя/);
    throwsMsg(() => act(s, 4, { type: "vote", target: 0 }), /выбыли/);
    s = act(s, 0, { type: "vote", target: 3 });
    throwsMsg(() => act(s, 0, { type: "vote", target: 3 }), /уже проголосовали/);
    s = voteAll(s, { 1: 0, 2: 0, 3: 0 });
    assert.equal(s.players[0].dead, true);
    assert.equal(s.status, "over");
    assert.equal(s.winTeam, "town");
    assert.deepEqual(s.winners, [1, 2, 3, 4]);
    const r = F.results(s);
    assert.ok(r.filter((x) => x.place === 1).every((x) => s.winners.includes(x.i)));
  });

  test("никого не выставили — сразу ночь", () => {
    let s = night(game(ROLES5), { kill: null, heal: 3, check: 4 });
    s = speeches(s);
    assert.equal(s.phase, "night");
    assert.equal(s.day, 2);
  });

  test("ничья — переголосование, вторая ничья — никого не казнят", () => {
    let s = night(game(ROLES5), { kill: null, heal: 3, check: 4 });
    s = speeches(s, { 0: 3, 1: 4 });
    s = voteAll(s, { 0: 3, 1: 4, 2: null, 3: 4, 4: 3 });
    assert.equal(s.phase, "revote");
    assert.deepEqual(s.cands.sort(), [3, 4]);
    s = voteAll(s, { 0: 3, 1: 4, 2: null, 3: 4, 4: 3 });
    assert.equal(s.phase, "night");
    assert.equal(F.alive(s).length, 5);
    assert.match(s.log.join("\n"), /никого не казнят/);
  });

  test("мафия побеждает, когда её не меньше, чем мирных", () => {
    let s = night(game(ROLES5), { kill: 3, heal: 4, check: 2 });
    s = speeches(s, { 0: 1 });
    s = voteAll(s, { 0: 1, 2: 1, 4: 1 });
    assert.equal(s.players[1].dead, true);
    s = night(s, { kill: 4, heal: 2 });
    assert.equal(s.status, "over");
    assert.equal(s.winTeam, "mafia");
    assert.deepEqual(s.winners, [0]);
  });
});

describe("Мафия: что кому видно", () => {
  test("мирный видит только свою роль; мафия — своих; убитые раскрыты", () => {
    let s = game(["don", "mafia", "sheriff", "doctor", "civ", "civ", "civ"], { don: true, reveal: true });
    const civ = F.view(s, id(s, 4));
    assert.deepEqual(civ.players.map((p) => p.role), [null, null, null, null, "civ", null, null]);
    const maf = F.view(s, id(s, 1));
    assert.deepEqual(maf.players.map((p) => p.role).slice(0, 3), ["don", "mafia", null]);
    s = act(s, 0, { type: "kill", target: 6 });
    assert.deepEqual(F.view(s, id(s, 1)).night.kill, { 0: 6 }, "мафия видит голоса своих");
    assert.deepEqual(F.view(s, id(s, 4)).night.kill, {});
    assert.equal(F.view(s, id(s, 4)).night.done, 1);
    s = act(s, 1, { type: "kill", target: 6 });
    s = act(s, 0, { type: "check", target: 4 });
    s = act(s, 2, { type: "check", target: 0 });
    s = act(s, 3, { type: "heal", target: 5 });
    assert.equal(F.view(s, id(s, 4)).players[6].role, "civ");
    assert.deepEqual(F.view(s, id(s, 4)).players[2].checks, [], "чужие проверки скрыты");
    assert.equal(F.view(s, id(s, 2)).players[2].checks.length, 1);
  });

  test("без «Открывать роль» роль убитого скрыта", () => {
    let s = night(game(ROLES5, { reveal: false }), { kill: 3, heal: 4, check: 2 });
    assert.equal(F.view(s, id(s, 4)).players[3].role, null);
    assert.doesNotMatch(s.log.at(-2), /мирный/);
  });

  test("голоса скрыты до подсчёта", () => {
    let s = night(game(ROLES5), { kill: null, heal: 3, check: 4 });
    s = speeches(s, { 0: 3 });
    s = act(s, 0, { type: "vote", target: 3 });
    assert.deepEqual(F.view(s, id(s, 1)).votes, { 0: true });
    assert.deepEqual(F.view(s, id(s, 0)).votes, { 0: 3 });
  });

  test("после конца партии видно всё", () => {
    const s = game(ROLES5);
    s.status = "over";
    assert.equal(F.view(s, id(s, 3)).players[0].role, "mafia");
  });
});

describe("Мафия: чат", () => {
  test("каналы: общий, мафия, мёртвые", () => {
    let s = game(ROLES5);
    assert.deepEqual(F.chatChannels(s, 0).map((c) => c.id), ["all", "mafia"]);
    assert.deepEqual(F.chatChannels(s, 3).map((c) => c.id), ["all"]);
    assert.match(F.chatCheck(s, 3, "all"), /Ночью/);
    assert.equal(F.chatCheck(s, 0, "mafia"), null);
    s = night(s, { kill: 3, heal: 4, check: 2 });
    assert.equal(F.chatCheck(s, 4, "all"), null);
    assert.deepEqual(F.chatChannels(s, 3).map((c) => c.id), ["dead"]);
    assert.equal(F.chatSees(s, 0, { ch: "mafia" }), true);
    assert.equal(F.chatSees(s, 4, { ch: "mafia" }), false);
    assert.equal(F.chatSees(s, 3, { ch: "dead" }), true);
    assert.equal(F.chatSees(s, 4, { ch: "dead" }), false);
    assert.equal(F.chatSees(s, -1, { ch: "all" }), true);
    assert.equal(F.chatSees(s, -1, { ch: "mafia" }), false);
  });
});

describe("Мафия: таймер", () => {
  test("время фаз и доигрывание по таймеру", () => {
    let s = game(ROLES5);
    assert.equal(F.phaseTime(s), F.NIGHT_TIME);
    s = night(s, { kill: null, heal: 3, check: 4 });
    s.turnTime = 30;
    assert.equal(F.phaseTime(s), 30);
    const cur = s.cur;
    s = F.timeoutStep(s);
    assert.notEqual(s.cur, cur);
    assert.equal(s.players[cur].nominated, null, "по таймеру молчащий никого не выставляет");
    s = speeches(s, { [s.cur]: 0 });
    assert.equal(F.phaseTime(s), F.VOTE_TIME);
    s = F.timeoutStep(s);
    assert.equal(s.phase, "night", "никто не проголосовал — никого не казнят");
  });
});

describe("Мафия: боты доигрывают партию", () => {
  for (const n of [5, 7, 10, 12]) {
    test(`${n} игроков`, () => {
      const wins = { town: 0, mafia: 0 };
      for (let k = 0; k < 15; k++) {
        const s = allBots(F, F.apply(lobby(F, { bots: n - 1 }), HOST, { type: "start" }));
        const { s: end } = playOut(F, s);
        wins[end.winTeam]++;
        const live = F.alive(end), maf = live.filter((i) => F.isMafia(end.players[i])).length;
        if (end.winTeam === "town") assert.equal(maf, 0);
        else assert.ok(maf >= live.length - maf);
        for (const i of end.winners) assert.equal(F.ROLES[end.players[i].role].team, end.winTeam);
      }
      assert.equal(wins.town + wins.mafia, 15);
    });
  }
});
