// Клиент: все скрипты страницы грузятся в одно глобальное окружение, как в браузере, без конфликтов имён;
// модули правил не мусорят глобальными именами; комната ожидания каждой игры рисуется, и создатель видит выбор сложности ботов.
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { HOST, lobby } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const SHARED = new Set(["common.js", "logic.js", "nomad.js", "mukhtar.js", "bunker.js", "mafia.js", "durak.js", "stickers.js"]);
const scripts = () => [...fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8").matchAll(/<script src="\/([^"]+)"/g)].map((m) => m[1]);

// Заглушка браузера: всё, чего тест не проверяет, — бездонный объект; элементы по id запоминают innerHTML.
function browser() {
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : any), apply: () => any, construct: () => any, set: () => true });
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) els.set(id, new Proxy({ innerHTML: "", value: "", classList: { add() {}, remove() {}, toggle() {}, contains: () => false } }, { get: (t, k) => (k in t ? t[k] : any), set: (t, k, v) => ((t[k] = v), true) }));
    return els.get(id);
  };
  const document = new Proxy({ getElementById: el, title: "" }, { get: (t, k) => (k in t ? t[k] : any), set: (t, k, v) => ((t[k] = v), true) });
  const ctx = vm.createContext({
    console, queueMicrotask, structuredClone, document,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: "", pathname: "/", origin: "http://x", protocol: "http:", host: "x", search: "" },
    navigator: {}, history: { replaceState() {}, pushState() {} }, crypto: { randomUUID: () => "abcdefgh-1234-5678" },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    WebSocket: function () { return any; }, innerWidth: 1280, innerHeight: 800,
  });
  ctx.window = ctx;
  return { ctx, el };
}
function loadPage() {
  const b = browser(), errors = [];
  for (const s of scripts()) {
    const f = path.join(ROOT, SHARED.has(s) ? "shared" : "public", s);
    try { vm.runInContext(fs.readFileSync(f, "utf8"), b.ctx, { filename: f }); } catch (e) { errors.push(`${s}: ${e.message}`); }
  }
  return { ...b, errors, run: (code) => vm.runInContext(code, b.ctx) };
}

describe("Клиент: загрузка страницы", () => {
  test("все скрипты index.html грузятся вместе без ошибок", () => {
    const { errors } = loadPage();
    assert.deepEqual(errors, []);
  });

  test("общий модуль грузится раньше правил игр", () => {
    const list = scripts();
    assert.ok(list.indexOf("common.js") >= 0 && list.indexOf("common.js") < list.indexOf("logic.js"));
  });

  test("модули правил отдают наружу только своё пространство имён", () => {
    const { run } = loadPage();
    for (const k of ["COMMON", "ZHAILOO", "NOMAD", "MUKHTAR", "BUNKER", "MAFIA", "DURAK"]) assert.equal(run(`typeof ${k}`), "object", k);
    // Внутренние имена правил «Жайлоо» раньше были глобальными и незаметно использовались другими играми.
    for (const k of ["RES_W", "botMain", "produce", "addLog", "fateDeck", "makeBoard", "G", "C"]) assert.equal(run(`typeof ${k}`), "undefined", k);
  });
});

describe("Клиент: комната ожидания", () => {
  const R = {
    zhailoo: require("../shared/logic.js"), nomad: require("../shared/nomad.js"), mukhtar: require("../shared/mukhtar.js"),
    bunker: require("../shared/bunker.js"), mafia: require("../shared/mafia.js"), durak: require("../shared/durak.js"),
  };
  // Рисуем лобби с двумя ботами глазами создателя или гостя и возвращаем HTML.
  function room(kind, { asHost = true } = {}) {
    const page = loadPage();
    let s = lobby(R[kind], { humans: 1, bots: 2, level: "hard" });
    s.names = {};
    page.ctx.__state = s;
    page.run(`game = __state; myId = ${JSON.stringify(asHost ? HOST : "human-0-xxxx")}; renderRoom();`);
    return page.el("view").innerHTML;
  }

  for (const kind of ["zhailoo", "nomad", "mukhtar", "bunker", "mafia", "durak"]) {
    test(`${kind}: лобби рисуется, сложность ботов ${R[kind].LEVELS ? "выбирается" : "не выбирается — у ботов этой игры её нет"}`, () => {
      const html = room(kind);
      assert.match(html, /class="slots"/);
      const picks = (html.match(/class="lvl"/g) || []).length;
      if (R[kind].LEVELS) {
        assert.equal(picks, 2, "у каждого бота — переключатель сложности");
        assert.match(html, /data-lvl="\d:hard" aria-pressed="true"/);
      } else assert.equal(picks, 0);
    });
  }

  test("гость видит сложность ботов, но не может её менять", () => {
    const html = room("zhailoo", { asHost: false });
    assert.equal((html.match(/class="lvl"/g) || []).length, 0);
    assert.match(html, /бот · сложный/);
  });
});
