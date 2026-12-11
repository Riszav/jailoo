// Общие помощники для тестов: лобби с ботами, прогон партии ботами до конца.
const assert = require("node:assert/strict");

const HOST = "host-0000";

// Лобби: создатель + humans людей + bots ботов.
function lobby(R, { humans = 0, bots = 0, level, setup } = {}) {
  let s = R.newGame("TEST1", HOST);
  for (let i = 0; i < humans; i++) s = R.apply(s, `human-${i}-xxxx`, { type: "join" });
  for (let i = 0; i < bots; i++) s = R.apply(s, HOST, { type: "addBot", ...(level ? { level } : {}) });
  if (setup) s = setup(s);
  return s;
}

// Все места — боты, кроме создателя (он тоже отдаётся боту), чтобы партию можно было доиграть botStep.
function allBots(R, s) {
  for (const p of s.players) if (!p.bot) s = R.apply(s, p.id, { type: "abandon" });
  return s;
}

// Гоняем botStep, пока партия не кончится. check(s) — инварианты после каждого шага.
function playOut(R, s, { max = 20000, check } = {}) {
  let steps = 0;
  while (s.status === "play" && steps < max) {
    const next = R.botStep(s);
    if (!next) {
      // Никто из ботов не ходит — значит, ждём таймера (например, общее обсуждение в «Бункере»).
      const t = R.timeoutStep(s);
      assert.ok(t, `партия застряла: ни бот, ни таймер не делают ход (шаг ${steps})`);
      s = t;
    } else s = next;
    if (check) check(s);
    steps++;
  }
  assert.equal(s.status, "over", `партия не закончилась за ${max} шагов`);
  return { s, steps };
}

const throwsMsg = (fn, re) => assert.throws(fn, (e) => (re ? re.test(e.message) : true));

module.exports = { HOST, lobby, allBots, playOut, throwsMsg };
