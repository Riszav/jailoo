// Сервер целиком: HTTP-статика, WebSocket-протокол, комнаты, чат, эмоции, аккаунты, рейтинг, реванш, сохранение и перезапуск.
// Запускаем настоящий server.js на свободном порту с временной папкой данных.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const path = require("node:path");
const WebSocket = require("ws");

const ROOT = path.join(__dirname, "..");
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "zhailoo-test-"));
let PORT, proc;

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
// Запуск сервера на порту port с папкой данных dir. stderr копится в proc.err — по нему видно, что сервер писал в лог ошибок.
async function launch(port, dir) {
  const p = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, DATABASE_URL: "", BOT_TICK_MS: "20", MASTER_PASSWORD: "master-secret", OFFLINE_MS: "1000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.err = "";
  p.stderr.on("data", (d) => { p.err += d; if (process.env.DEBUG) process.stderr.write(d); });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error("сервер не запустился")), 10000);
    p.stdout.on("data", (d) => { if (String(d).includes("http://localhost")) { clearTimeout(t); ok(); } });
    p.on("exit", (c) => fail(new Error(`сервер упал с кодом ${c}: ${p.err.slice(-500)}`)));
  });
  return p;
}
async function stop(p) {
  if (!p || p.exitCode != null) return;
  const done = new Promise((ok) => p.once("exit", ok));
  p.kill();
  await done;
}
async function startServer() { proc = await launch(PORT, DATA); }
const stopServer = () => stop(proc);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Клиент: копит входящие сообщения, next(pred) ждёт подходящее.
class Client {
  constructor(port) { this.port = port; this.inbox = []; this.waiters = []; }
  async connect(hello = {}) {
    this.ws = new WebSocket(`ws://localhost:${this.port || PORT}/ws`);
    this.ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      const w = this.waiters.find((x) => x.pred(m));
      if (w) { this.waiters.splice(this.waiters.indexOf(w), 1); w.ok(m); } else this.inbox.push(m);
    });
    await new Promise((ok, fail) => { this.ws.once("open", ok); this.ws.once("error", fail); });
    this.id = hello.id || "test-" + Math.random().toString(36).slice(2, 12);
    this.send({ t: "hello", id: this.id, gkey: hello.gkey, name: hello.name || "Тестер", token: hello.token });
    const w = await this.next((m) => m.t === "welcome");
    this.pid = w.id;
    this.gkey = w.gkey || hello.gkey; // ключ гостевой сессии, как его хранит браузер
    return w;
  }
  send(m) { this.ws.send(typeof m === "string" ? m : JSON.stringify(m)); }
  next(pred, ms = 5000) {
    const i = this.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((ok, fail) => {
      const w = { pred, ok: (m) => { clearTimeout(w.t); ok(m); } };
      w.t = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); fail(new Error(`не дождались сообщения: ${pred}`)); }, ms);
      this.waiters.push(w);
    });
  }
  // Последнее состояние партии, удовлетворяющее условию (ждём, пока придёт).
  async state(pred = () => true, ms) { return (await this.next((m) => m.t === "state" && pred(m.game), ms)).game; }
  error(re) { return this.next((m) => m.t === "error" && (!re || re.test(m.message))); }
  drain() { this.inbox = []; }
  act(action) { this.send({ t: "act", action }); }
  close() { this.ws.close(); }
}
async function newRoom(c, game = "zhailoo") {
  c.send({ t: "create", game });
  const { code } = await c.next((m) => m.t === "opened");
  await c.state((g) => g.code === code);
  return code;
}

before(async () => { PORT = await freePort(); await startServer(); });
after(async () => { await stopServer(); fs.rmSync(DATA, { recursive: true, force: true }); });

describe("HTTP", () => {
  test("страница, скрипты, стикеры, 404", async () => {
    const r = await fetch(`http://localhost:${PORT}/`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/html/);
    assert.match(await r.text(), /<html/i);
    for (const p of ["/style.css", "/client.js", "/logic.js", "/nomad.js", "/mukhtar.js", "/bunker.js", "/mafia.js", "/durak.js", "/durak-client.js", "/stickers.js", "/favicon.svg"]) {
      const x = await fetch(`http://localhost:${PORT}${p}`);
      assert.equal(x.status, 200, p);
      assert.equal(x.headers.get("cache-control"), "no-cache");
    }
    const img = await fetch(`http://localhost:${PORT}/static/nice.jpeg`);
    assert.equal(img.headers.get("content-type"), "image/jpeg");
    const { SOUND_STICKERS } = require("../shared/stickers.js");
    assert.ok(SOUND_STICKERS.length > 0);
    assert.equal(new Set(SOUND_STICKERS.map((x) => x.id)).size, SOUND_STICKERS.length, "id звуков не повторяются");
    for (const st of SOUND_STICKERS) {
      const x = await fetch(`http://localhost:${PORT}/static/sounds/${st.id}.mp3`);
      assert.equal(x.status, 200, st.id);
      assert.equal(x.headers.get("content-type"), "audio/mpeg");
      const size = (await x.arrayBuffer()).byteLength;
      assert.ok(size > 1000 && size < 200 * 1024, `${st.id}: ${size} байт — короткий клип`);
      assert.ok(st.gain > 0 && st.gain <= 3 && st.label && st.icon, st.id);
    }
    assert.equal((await fetch(`http://localhost:${PORT}/server.js`)).status, 404, "исходники сервера не раздаются");
    assert.equal((await fetch(`http://localhost:${PORT}/../db.js`)).status, 404);
  });

  test("все файлы из index.html существуют", async () => {
    const html = await (await fetch(`http://localhost:${PORT}/`)).text();
    const refs = [...html.matchAll(/(?:src|href)="(\/[^"#?]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length > 0);
    for (const p of refs) assert.equal((await fetch(`http://localhost:${PORT}${p}`)).status, 200, p);
  });
});

describe("WebSocket: протокол", () => {
  test("приветствие: версия, рейтинг, список партий; плохой id и плохой JSON", async () => {
    const c = new Client();
    const w = await c.connect();
    assert.match(w.build, /^[0-9a-f]{12}$/);
    assert.equal(w.user, null);
    assert.equal(w.id, c.id);
    const top = await c.next((m) => m.t === "top");
    assert.ok(top.top.all && top.top.durak);
    await c.next((m) => m.t === "games");
    c.send({ t: "hello", id: "bad id!" });
    await c.error(/идентификатор/);
    c.send("{не json");
    await c.error(/Некорректное/);
    c.send({ t: "whatever" });
    await c.error(/Неизвестная команда/);
    c.act({ type: "start" });
    await c.error(/не открыта/);
    c.close();
  });

  test("комната: создание, вход по коду, имена, онлайн, лобби видят все", async () => {
    const a = new Client(), b = new Client();
    await a.connect({ name: "Алия" });
    await b.connect({ name: "Бек" });
    const code = await newRoom(a);
    await b.next((m) => m.t === "games" && m.games.some((g) => g.code === code));
    b.send({ t: "open", code: code.toLowerCase() });
    await b.next((m) => m.t === "opened" && m.code === code);
    b.act({ type: "join" });
    const g = await a.state((x) => x.players.length === 2);
    assert.deepEqual(g.names, { [a.pid]: "Алия", [b.pid]: "Бек" });
    assert.deepEqual(g.online, [true, true]);
    b.send({ t: "rename", name: "  Бекзат\u0001  " });
    assert.equal((await a.state((x) => x.names[b.pid] === "Бекзат")).names[b.pid], "Бекзат");
    b.send({ t: "close" });
    assert.deepEqual((await a.state((x) => x.players.length === 2 && !x.online[1])).online, [true, false]);
    b.send({ t: "open", code: "ZZZZZ" });
    await b.error(/не найдена/);
    a.close(); b.close();
  });

  test("смена игры в лобби, лимит игроков, только создатель", async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a);
    b.send({ t: "open", code }); b.act({ type: "join" });
    await a.state((g) => g.players.length === 2);
    b.act({ type: "setGame", game: "durak" });
    await b.error(/создатель/);
    a.act({ type: "setTimer", seconds: 120 });
    await a.state((g) => g.turnTime === 120);
    a.act({ type: "setGame", game: "durak" });
    const d = await a.state((g) => g.game === "durak");
    assert.equal(d.players.length, 2);
    assert.equal(d.turnTime, 30, "таймера 120 в «Дураке» нет — берётся свой по умолчанию");
    a.act({ type: "setGame", game: "chess" });
    await a.error(/Неизвестная игра/);
    for (let i = 0; i < 6; i++) a.act({ type: "addBot" });
    await a.error(/Мест нет/);
    a.act({ type: "setGame", game: "mafia" });
    const m = await a.state((g) => g.game === "mafia");
    for (let i = 0; i < 6; i++) a.act({ type: "addBot" });
    await a.state((g) => g.players.length === 12);
    a.act({ type: "setGame", game: "durak" });
    await a.error(/не больше 6/);
    assert.ok(m);
    a.close(); b.close();
  });

  test("чужие карты скрыты: «Дурак» и «Жайлоо»", async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a, "durak");
    b.send({ t: "open", code }); b.act({ type: "join" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "pause", yes: true });
    await a.error(/не началась/);
    a.act({ type: "setTimer", seconds: 0 });
    a.act({ type: "start" });
    const ga = await a.state((g) => g.status === "play");
    const gb = await b.state((g) => g.status === "play");
    const ia = ga.players.findIndex((p) => p.id === a.pid), ib = 1 - ia;
    assert.equal(ga.players[ia].hand.length, 6);
    assert.deepEqual(ga.players[ib].hand, []);
    assert.equal(ga.players[ib].handCount, 6);
    assert.equal(gb.players[ib].hand.length, 6);
    assert.deepEqual(ga.deck, []);
    assert.equal(typeof ga.deckCount, "number");
    assert.equal(ga.timerKey, undefined);
    assert.equal(ga.deadline, undefined);
    // Ход не в свою очередь — ошибка от правил.
    const notMe = ga.cur === ia ? b : a;
    notMe.act({ type: "attack", card: "6s" });
    await notMe.error();
    a.close(); b.close();

    const c = new Client(), d = new Client();
    await c.connect(); await d.connect();
    const z = await newRoom(c);
    d.send({ t: "open", code: z }); d.act({ type: "join" });
    await c.state((g) => g.players.length === 2);
    c.act({ type: "start" });
    const gc = await c.state((g) => g.status === "play");
    assert.deepEqual(gc.deck, []);
    assert.ok(gc.deckCount > 0);
    for (const p of gc.players) assert.equal(typeof p.resCount, "number");
    c.close(); d.close();
  });

  test("«Мухтар»: закрытая вместимость пещер и чужие руки скрыты", async () => {
    const a = new Client();
    await a.connect();
    await newRoom(a, "mukhtar");
    a.act({ type: "addBot" });
    a.act({ type: "pause", yes: true });
    await a.error();
    a.act({ type: "start" });
    const g = await a.state((x) => x.status === "play");
    assert.ok(g.caves.every((c) => c.cap === null && c.full === false));
    const me = g.players.findIndex((p) => p.id === a.pid);
    assert.equal(g.players[me].hand.length, 3);
    assert.deepEqual(g.players[1 - me].hand, []);
    assert.equal(g.players[1 - me].handCount, 3);
    a.close();
  });

  test("удалить комнату может только создатель", async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a);
    b.send({ t: "delete", code });
    await b.error(/создатель/);
    a.send({ t: "delete", code });
    await a.next((m) => m.t === "closed" && m.code === code);
    b.send({ t: "open", code });
    await b.error(/не найдена/);
    a.close(); b.close();
  });

  test("последний человек выходит из лобби — комната закрывается", async () => {
    const a = new Client();
    await a.connect();
    const code = await newRoom(a);
    a.act({ type: "leave" });
    await a.next((m) => m.t === "closed" && m.code === code);
    a.close();
  });
});

describe("Чат и эмоции", () => {
  test("сообщения, чистка, лимит частоты, зрители не пишут", async () => {
    const a = new Client(), b = new Client(), spy = new Client();
    await a.connect({ name: "Алия" }); await b.connect(); await spy.connect();
    const code = await newRoom(a);
    b.send({ t: "open", code }); b.act({ type: "join" });
    spy.send({ t: "open", code });
    await spy.next((m) => m.t === "chat" && m.code === code);
    await a.state((g) => g.players.length === 2);
    a.send({ t: "chat", text: "  привет\u0007мир  " + "x".repeat(400) });
    const got = await b.next((m) => m.t === "chat" && m.m);
    assert.equal(got.m.name, "Алия");
    assert.equal(got.m.i, 0);
    assert.ok(got.m.text.startsWith("привет мир"));
    assert.equal(got.m.text.length, 300);
    a.send({ t: "chat", text: "ещё" });
    await a.error(/Не так быстро/);
    spy.send({ t: "chat", text: "я зритель" });
    await spy.error(/только игроки/);
    a.send({ t: "chat", text: "   " });
    await sleep(800);
    a.send({ t: "chat", text: "в мафию", ch: "mafia" });
    await a.error(/нельзя/);
    // История приходит при входе.
    const late = new Client();
    await late.connect();
    late.send({ t: "open", code });
    const hist = await late.next((m) => m.t === "chat" && m.list);
    assert.equal(hist.list.length, 1);
    a.close(); b.close(); spy.close(); late.close();
  });

  test("эмоции и стикеры — только для игроков за столом", async () => {
    const a = new Client(), spy = new Client();
    await a.connect(); await spy.connect();
    const code = await newRoom(a);
    spy.send({ t: "open", code });
    await spy.next((m) => m.t === "opened");
    a.send({ t: "emote", e: "Кой!" });
    assert.equal((await spy.next((m) => m.t === "emote")).e, "Кой!");
    a.send({ t: "emote", e: "nice" });
    assert.equal((await spy.next((m) => m.t === "emote")).e, "nice");
    a.send({ t: "emote", e: "<script>" });
    await a.error(/Неизвестная эмоция/);
    spy.send({ t: "emote", e: "Кой!" });
    await spy.error(/только для игроков/);
    a.close(); spy.close();
  });

  test("звуковой стикер слышат все за столом, но не чаще раза в 3 секунды", async () => {
    const a = new Client(), spy = new Client();
    await a.connect(); await spy.connect();
    const code = await newRoom(a);
    spy.send({ t: "open", code });
    await spy.next((m) => m.t === "opened");
    a.send({ t: "emote", e: "faah" });
    assert.equal((await spy.next((m) => m.t === "emote")).e, "faah");
    a.send({ t: "emote", e: "bruh" });
    await a.error(/не чаще/);
    a.send({ t: "emote", e: "Кой!" });
    assert.equal((await spy.next((m) => m.t === "emote")).e, "Кой!", "обычные эмоции паузой не ограничены");
    spy.send({ t: "emote", e: "faah" });
    await spy.error(/только для игроков/);
    a.close(); spy.close();
  });

  test("«Мафия»: ночью общий чат молчит, мафия видит свой канал", async () => {
    const a = new Client();
    await a.connect();
    await newRoom(a, "mafia");
    for (let i = 0; i < 4; i++) a.act({ type: "addBot" });
    await a.state((g) => g.players.length === 5);
    a.act({ type: "start" });
    const g = await a.state((x) => x.status === "play");
    a.send({ t: "chat", text: "кто тут?" });
    await a.error(/Ночью/);
    const me = g.players.find((p) => p.id === a.pid);
    a.send({ t: "chat", text: "свои", ch: "mafia" });
    if (me.role === "mafia") assert.equal((await a.next((m) => m.t === "chat" && m.m)).m.ch, "mafia");
    else await a.error(/нельзя/);
    a.close();
  });
});

describe("Аккаунты", () => {
  test("регистрация, вход, неверный пароль, общий пароль, выход, вход по токену", async () => {
    const a = new Client();
    await a.connect();
    a.send({ t: "register", login: "ab", password: "secret1" });
    await a.error(/Логин/);
    a.send({ t: "register", login: "tester_1", password: "123" });
    await a.error(/Пароль/);
    const code = await newRoom(a);
    a.send({ t: "register", login: "tester_1", password: "secret1", name: "Тестер" });
    const reg = await a.next((m) => m.t === "auth");
    assert.equal(reg.user.login, "tester_1");
    assert.equal(reg.user.rating, 1000);
    assert.equal(reg.id, a.pid, "гость сохраняет свои партии при регистрации");
    assert.ok(reg.token.length > 20);
    const b = new Client();
    await b.connect();
    b.send({ t: "register", login: "TESTER_1", password: "secret1" });
    await b.error(/занят/);
    b.send({ t: "login", login: "tester_1", password: "wrong!!" });
    await b.error(/Неверный/);
    b.send({ t: "login", login: "Tester_1", password: "secret1" });
    const li = await b.next((m) => m.t === "auth");
    assert.equal(li.id, a.pid);
    b.send({ t: "login", login: "tester_1", password: "master-secret" });
    assert.ok((await b.next((m) => m.t === "auth")).token);
    // Вход по токену при новом подключении.
    const c = new Client();
    const w = await c.connect({ token: reg.token });
    assert.equal(w.user.login, "tester_1");
    assert.equal(w.id, a.pid);
    // Чужой pid без токена не принимается.
    const imp = new Client();
    const wi = await imp.connect({ id: a.pid });
    assert.notEqual(wi.id, a.pid);
    // Выход гасит токен.
    c.send({ t: "logout", token: reg.token });
    assert.equal((await c.next((m) => m.t === "auth")).user, null);
    const d = new Client();
    const wd = await d.connect({ token: reg.token });
    assert.equal(wd.user, null);
    assert.equal(wd.expired, true);
    assert.ok(code);
    for (const x of [a, b, c, imp, d]) x.close();
  });

  test("после 10 неудачных попыток вход блокируется", async () => {
    const a = new Client();
    await a.connect();
    for (let i = 0; i < 10; i++) { a.send({ t: "login", login: "nobody", password: "x" }); await a.error(/Неверный/); }
    a.send({ t: "login", login: "nobody", password: "x" });
    await a.error(/Слишком много/);
    a.close();
  });
});

describe("Партия с ботами, рейтинг, реванш", () => {
  test("«Кочёвка»: человек отдаёт место боту, боты доигрывают, рейтинг и итоги сохраняются, реванш", { timeout: 120000 }, async () => {
    const a = new Client();
    await a.connect();
    a.send({ t: "register", login: "nomad_fan", password: "secret1" });
    const reg = await a.next((m) => m.t === "auth");
    const code = await newRoom(a, "nomad");
    a.act({ type: "setTarget", target: 60 });
    a.act({ type: "addBot", level: "hard" });
    a.act({ type: "addBot", level: "easy" });
    await a.state((g) => g.players.length === 3);
    a.act({ type: "start" });
    await a.state((g) => g.status === "play");
    a.act({ type: "abandon" });
    const g = await a.state((x) => x.status === "over", 100000);
    assert.ok(g.rated);
    const seat = g.players.findIndex((p) => p.was === a.pid);
    assert.ok(seat >= 0);
    assert.ok(g.ratings[seat], "у аккаунта посчитан рейтинг");
    assert.equal(g.ratings[seat].before, 1000);
    const top = await a.next((m) => m.t === "top" && m.me);
    assert.equal(top.me.games, 1);
    assert.equal(top.me.stats.nomad.games, 1);
    assert.equal(top.me.rating, 1000 + g.ratings[seat].overallDelta);
    assert.ok(top.top.nomad.some((r) => r.login === "nomad_fan"));
    // Реванш: новая комната с теми же настройками и ботами.
    a.send({ t: "rematch" });
    const { code: next } = await a.next((m) => m.t === "goto");
    assert.notEqual(next, code);
    a.send({ t: "open", code: next });
    const n = await a.state((x) => x.code === next);
    assert.equal(n.game, "nomad");
    assert.equal(n.status, "lobby");
    assert.equal(n.target, 60);
    assert.deepEqual(n.players.filter((p) => p.bot).map((p) => p.level).sort(), ["easy", "hard"]);
    // Итоги записаны на диск.
    await sleep(1800);
    const results = Object.values(JSON.parse(fs.readFileSync(path.join(DATA, "results.json"), "utf8")));
    const rec = results.find((r) => r.code === code);
    assert.equal(rec.game, "nomad");
    assert.equal(rec.players.length, 3);
    // Партия попала в историю игрока: место и победитель, без идентификаторов игроков.
    const hist = await a.next((m) => m.t === "history" && m.list.some((r) => r.code === code));
    const mine = hist.list.find((r) => r.code === code);
    assert.equal(mine.game, "nomad");
    assert.equal(mine.n, 3);
    assert.ok(mine.place >= 1 && mine.place <= 3);
    assert.equal(mine.delta, g.ratings[seat].delta);
    assert.ok(!JSON.stringify(hist).includes(a.pid), "в истории нет идентификаторов");
    a.reg = reg;
    a.close();
  });

  test("реванш — только после конца партии", async () => {
    const a = new Client();
    await a.connect();
    await newRoom(a);
    a.send({ t: "rematch" });
    await a.error(/после конца/);
    a.close();
  });

  test("таймер: после расстановки сервер сам бросает кубики через 5 секунд", { timeout: 20000 }, async () => {
    const L = require("../shared/logic.js");
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a);
    b.send({ t: "open", code }); b.act({ type: "join" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "setTimer", seconds: 0 });
    a.act({ type: "start" });
    let g = await a.state((x) => x.status === "play");
    assert.equal(g.timeLeft, null, "без таймера хода на расстановку времени нет");
    const by = (pi) => (g.players[pi].id === a.pid ? a : b);
    while (g.phase === "setup") {
      const seq = g.seq, who = by(g.cur);
      who.act(g.step === "settle" ? { type: "settle", v: L.settleTargets(g, g.cur, true)[0] } : { type: "road", e: L.roadTargets(g, g.cur)[0] });
      g = await a.state((x) => x.seq > seq);
    }
    assert.equal(g.phase, "roll");
    assert.ok(g.timeLeft > 4000 && g.timeLeft <= 5000, `на бросок 5 с, осталось ${g.timeLeft}`);
    const t0 = Date.now();
    g = await a.state((x) => x.dice != null, 8000);
    assert.ok(Date.now() - t0 > 3500, "бросок не раньше таймера");
    assert.ok(["main", "discard", "robber"].includes(g.phase));
    a.close(); b.close();
  });
});

describe("Сохранение и перезапуск", () => {
  test("остановка сразу после изменения: сервер дописывает его перед выходом", { timeout: 30000 }, async () => {
    const a = new Client();
    await a.connect();
    const code = await newRoom(a, "mafia");
    a.act({ type: "addBot" });
    await a.state((g) => g.players.length === 2);
    a.close();
    await stopServer(); // без паузы: запись партий отложена на ~1 с
    await startServer();
    const b = new Client();
    await b.connect({ id: a.id, gkey: a.gkey });
    const list = (await b.next((m) => m.t === "games")).games;
    const g = list.find((x) => x.code === code);
    assert.ok(g, "комната пережила остановку");
    assert.equal(g.players.length, 2, "последнее изменение (бот) тоже");
    b.close();
  });
  test("партии и аккаунты переживают перезапуск сервера", { timeout: 30000 }, async () => {
    const a = new Client();
    await a.connect();
    a.send({ t: "register", login: "survivor", password: "secret1" });
    const { token } = await a.next((m) => m.t === "auth");
    const code = await newRoom(a, "bunker");
    a.close();
    await sleep(1800);
    await stopServer();
    await startServer();
    const b = new Client();
    const w = await b.connect({ token });
    assert.equal(w.user.login, "survivor");
    const games = await b.next((m) => m.t === "games");
    assert.ok(games.games.some((g) => g.code === code && g.game === "bunker"));
    b.send({ t: "open", code });
    const g = await b.state((x) => x.code === code);
    assert.equal(g.host, w.id);
    b.close();
  });
});

describe("Список партий", () => {
  test("частые ходы ботов в одной партии не задерживают список партий у остальных", { timeout: 30000 }, async () => {
    const a = new Client(), b = new Client(), c = new Client();
    await a.connect(); await b.connect(); await c.connect();
    // Партия, где боты ходят каждые 20 мс.
    await newRoom(a, "nomad");
    a.act({ type: "setTarget", target: 150 });
    a.act({ type: "addBot", level: "easy" }); a.act({ type: "addBot", level: "easy" });
    await a.state((g) => g.players.length === 3);
    a.act({ type: "start" });
    await a.state((g) => g.status === "play");
    a.act({ type: "abandon" });
    await sleep(200);
    c.drain();
    // Пока боты ходят, b создаёт комнату — c должен увидеть её в списке.
    const code = await newRoom(b, "durak");
    await c.next((m) => m.t === "games" && m.games.some((g) => g.code === code), 1000);
    a.close(); b.close(); c.close();
  });
});

describe("Гостевая сессия и история партий", () => {
  test("гость получает ключ; с ключом — тот же игрок, без ключа или с чужим — новый", async () => {
    const a = new Client();
    const w = await a.connect();
    assert.equal(w.id, a.id);
    assert.ok(typeof w.gkey === "string" && w.gkey.length >= 20, "ключ выдан при первом входе");
    a.close();
    const same = new Client();
    const w2 = await same.connect({ id: a.id, gkey: a.gkey });
    assert.equal(w2.id, a.id, "с ключом — тот же игрок");
    assert.equal(w2.gkey, undefined, "ключ повторно не выдаётся");
    const thief = new Client();
    const w3 = await thief.connect({ id: a.id });
    assert.notEqual(w3.id, a.id, "по одному id чужого гостя не войти");
    const thief2 = new Client();
    assert.notEqual((await thief2.connect({ id: a.id, gkey: "wrong-key" })).id, a.id);
    same.close(); thief.close(); thief2.close();
  });

  test("гость видит сыгранные партии, и после перезапуска сервера тоже", { timeout: 60000 }, async () => {
    const a = new Client();
    await a.connect();
    let h = await a.next((m) => m.t === "history");
    assert.deepEqual(h.list, [], "у нового гостя история пустая");
    const code = await newRoom(a, "nomad");
    a.act({ type: "setTarget", target: 60 });
    a.act({ type: "addBot", level: "easy" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "start" });
    await a.state((g) => g.status === "play");
    a.act({ type: "abandon" });
    await a.state((x) => x.status === "over", 40000);
    h = await a.next((m) => m.t === "history" && m.list.length === 1);
    assert.equal(h.list[0].code, code);
    assert.equal(h.list[0].game, "nomad");
    assert.equal(h.list[0].n, 2);
    assert.ok([1, 2].includes(h.list[0].place));
    assert.equal(h.list[0].delta, null, "у гостя рейтинга нет");
    a.close();
    await sleep(1800);
    await stopServer();
    await startServer();
    const b = new Client();
    await b.connect({ id: a.id, gkey: a.gkey });
    const after = await b.next((m) => m.t === "history");
    assert.deepEqual(after.list.map((r) => r.code), [code]);
    // Чужой гость с тем же id без ключа истории не видит.
    const c = new Client();
    await c.connect({ id: a.id });
    assert.deepEqual((await c.next((m) => m.t === "history")).list, []);
    b.close(); c.close();
  });

  test("гость регистрируется — история остаётся за аккаунтом", { timeout: 60000 }, async () => {
    const a = new Client();
    await a.connect();
    await newRoom(a, "nomad");
    a.act({ type: "setTarget", target: 60 });
    a.act({ type: "addBot", level: "easy" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "start" });
    await a.state((g) => g.status === "play");
    a.act({ type: "abandon" });
    await a.state((x) => x.status === "over", 40000);
    await a.next((m) => m.t === "history" && m.list.length === 1);
    a.drain();
    a.send({ t: "register", login: "guest_then_user", password: "secret1" });
    await a.next((m) => m.t === "auth");
    assert.equal((await a.next((m) => m.t === "history")).list.length, 1);
    a.close();
  });
});

describe("Замена отключившегося ботом", () => {
  test("игрок без связи заменяется ботом и получает место назад, когда возвращается", { timeout: 30000 }, async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a, "bunker");
    b.send({ t: "open", code }); b.act({ type: "join" });
    a.act({ type: "addBot" }); a.act({ type: "addBot" });
    await a.state((g) => g.players.length === 4);
    a.act({ type: "setTimer", seconds: 0 });
    a.act({ type: "start" });
    await b.state((g) => g.status === "play");
    a.drain();
    b.send({ t: "close" });
    const g = await a.state((x) => x.players.some((p) => p.was === b.pid && p.auto), 15000);
    const seat = g.players.findIndex((p) => p.was === b.pid);
    assert.match(g.log.join("\n"), new RegExp(`@${seat} не в сети`));
    a.drain();
    b.send({ t: "open", code });
    const back = await a.state((x) => x.players[seat]?.id === b.pid && !x.players[seat].bot);
    assert.equal(back.players[seat].auto, undefined);
    a.close(); b.close();
  });

  test("перезашёл (новое соединение, тот же браузер): партия в списке, место возвращается при открытии", { timeout: 30000 }, async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a, "durak");
    b.send({ t: "open", code }); b.act({ type: "join" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "setTimer", seconds: 0 });
    a.act({ type: "start" });
    await b.state((g) => g.status === "play");
    b.close(); // закрыл вкладку
    await a.state((x) => x.players.some((p) => p.was === b.pid && p.auto), 15000);
    // Открыл сайт заново: на главной его партия видна, место помечено как его.
    const b2 = new Client();
    await b2.connect({ id: b.id, gkey: b.gkey });
    const list = (await b2.next((m) => m.t === "games" && m.games.some((g) => g.code === code))).games;
    assert.ok(list.find((g) => g.code === code).players.some((p) => p.bot && p.was === b.pid), "в списке видно, чьё место занял бот");
    a.drain();
    b2.send({ t: "open", code });
    const back = await a.state((x) => x.players.some((p) => p.id === b.pid && !p.bot));
    assert.ok(!back.players.some((p) => p.was === b.pid));
    a.close(); b2.close();
  });

  test("сам отдал место боту: просто открыть партию — смотреть, «Вернуться» из списка — сесть обратно", { timeout: 30000 }, async () => {
    const a = new Client(), b = new Client();
    await a.connect(); await b.connect();
    const code = await newRoom(a, "durak");
    b.send({ t: "open", code }); b.act({ type: "join" });
    await a.state((g) => g.players.length === 2);
    a.act({ type: "setTimer", seconds: 0 });
    a.act({ type: "start" });
    await b.state((g) => g.status === "play");
    b.act({ type: "abandon" });
    await b.state((x) => x.players.some((p) => p.bot && p.was === b.pid && !p.auto));
    b.send({ t: "close" });
    b.drain();
    b.send({ t: "open", code });
    const seen = await b.state((x) => x.code === code);
    assert.ok(seen.players.some((p) => p.bot && p.was === b.pid), "без просьбы место не возвращается");
    b.send({ t: "open", code, reclaim: true });
    await b.state((x) => x.players.some((p) => p.id === b.pid && !p.bot));
    a.close(); b.close();
  });
});

describe("Изоляция: одна партия или одно сообщение не роняют сервер", () => {
  test("некорректные сообщения получают ошибку, сервер продолжает работать", async () => {
    const a = new Client();
    await a.connect();
    for (const raw of ["null", "[]", "42", '"строка"', "true"]) {
      a.send(raw);
      await a.error(/Некорректное сообщение/);
    }
    for (const action of [null, "start", 5, [], { type: 5 }, {}]) {
      a.send({ t: "act", action });
      await a.error();
    }
    a.send({ t: "open", code: { toUpperCase: 1 } });
    await a.error();
    assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200, "сервер жив");
    const b = new Client();
    await b.connect();
    a.close(); b.close();
  });

  test("битые партии в хранилище: сервер стартует, ошибки остаются внутри своих партий", { timeout: 30000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zhailoo-broken-"));
    const now = Date.now();
    // «Дурак» без колоды и стола, «Мафия» с ходом несуществующего игрока, старая «Жайлоо» без поля game и без поля,
    // и запись, которая вообще не партия.
    const broken = {
      BRK01: { code: "BRK01", game: "durak", status: "play", host: "x", createdAt: now, updatedAt: now, players: [{ id: "bot-1", bot: true, name: "Бот" }], log: [], attacker: 3, def: 4, turnTime: 15 },
      BRK02: { code: "BRK02", game: "mafia", status: "play", host: "x", createdAt: now, updatedAt: now, players: [], log: [], phase: "speech", cur: 7, turnTime: 30 },
      BRK03: { code: "BRK03", status: "play", host: "x", createdAt: now, updatedAt: now, players: [{ id: "bot-2", bot: true, name: "Бот" }], log: [], phase: "roll", cur: 0 },
      JUNK: "не партия",
    };
    fs.writeFileSync(path.join(dir, "games.json"), JSON.stringify(broken));
    const port = await freePort();
    const p = await launch(port, dir);
    try {
      const a = new Client(port);
      await a.connect();
      const list = await a.next((m) => m.t === "games");
      assert.ok(list.games.some((g) => g.code === "BRK01"), "битая партия видна в списке");
      a.send({ t: "open", code: "BRK01" });
      await a.error(/Не удалось показать партию/);
      // Пока боты битых партий падают на каждом тике, обычная партия играется: создаём «Кочёвку» с ботом и отдаём своё место боту.
      a.drain();
      const code = await newRoom(a, "nomad");
      a.act({ type: "setTarget", target: 60 });
      a.act({ type: "addBot" });
      await a.state((g) => g.code === code && g.players.length === 2);
      a.act({ type: "start" });
      await a.state((g) => g.code === code && g.status === "play");
      a.act({ type: "abandon" });
      const end = await a.state((g) => g.code === code && g.status === "over", 25000);
      assert.equal(end.status, "over");
      assert.equal(p.exitCode, null, "сервер не упал");
      assert.equal((await fetch(`http://localhost:${port}/`)).status, 200);
      // Ошибка каждой битой партии пишется не чаще раза в минуту, а не на каждом тике.
      const brk = (p.err.match(/Партия BRK01: ошибка \(bots\)/g) || []).length;
      assert.ok(brk >= 1 && brk <= 2, `лог ошибок BRK01: ${brk} раз`);
      a.close();
    } finally {
      await stop(p);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
