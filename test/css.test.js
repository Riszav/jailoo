// Стили: правило из раздела одной игры не должно задевать другие игры.
// style.css размечен строками /* @section <игра> */ (common — общее). В разделе игры каждое правило должно быть
// привязано к ней: корень экрана (.ngame, .mgame, .bgame, .fgame, .dkgame, .zgame), класс игры на body,
// или хотя бы один класс, которого нет на экранах других игр. Общие компоненты (чат, окно правил, значки) — в разделах common.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(ROOT, "public/style.css"), "utf8");
// Экран каждой игры. client.js — оболочка для всех игр (лобби, чат, журнал) и экран «Жайлоо».
const SCREENS = { zhailoo: "client.js", nomad: "nomad-client.js", mukhtar: "mukhtar-client.js", bunker: "bunker-client.js", mafia: "mafia-client.js", durak: "durak-client.js" };
// «Мафия» нарочно построена на раскладке «Бункера» — для стилей это одна семья.
const FAMILY = { bunker: ["bunker", "mafia"], mafia: ["bunker", "mafia"] };
const SCOPE = {
  nomad: /\.ngame\b|body[\w.]*\.nomad\b/, mukhtar: /\.mgame\b|body[\w.]*\.mukhtar\b/, bunker: /\.bgame\b|body[\w.]*\.bunker\b/,
  mafia: /\.fgame\b|\.fnight\b|body[\w.]*\.bunker\b/, durak: /\.dkgame\b|body[\w.]*\.durak\b/, zhailoo: /\.zgame\b/,
};
const src = Object.fromEntries(Object.entries(SCREENS).map(([g, f]) => [g, fs.readFileSync(path.join(ROOT, "public", f), "utf8")]));
const usedBy = (c) => Object.keys(src).filter((g) => new RegExp(`(?<![\\w-])${c.replace(/-/g, "\\-")}(?![\\w-])`).test(src[g]));

// Правила с номером строки и разделом.
function rules() {
  const out = [];
  let section = "common";
  css.split("\n").forEach((line, i) => {
    const m = line.match(/\/\* @section (\w+) \*\//);
    if (m) section = m[1];
    const re = /([^{}]+)\{/g;
    let r;
    while ((r = re.exec(line.replace(/\/\*.*?\*\//g, "")))) {
      const sel = r[1].trim();
      if (!sel || sel.startsWith("@") || /^(from|to|[\d.]+%)/.test(sel)) continue;
      for (const part of sel.split(",")) out.push({ line: i + 1, section, sel: part.trim() });
    }
  });
  return out;
}

test("разделы всех игр размечены", () => {
  const found = new Set([...css.matchAll(/\/\* @section (\w+) \*\//g)].map((m) => m[1]));
  for (const g of ["common", "nomad", "mukhtar", "bunker", "mafia", "durak"]) assert.ok(found.has(g), `нет раздела ${g}`);
});

test("правила в разделе игры не задевают другие игры", () => {
  const leaks = [];
  for (const r of rules()) {
    if (r.section === "common" || !SCOPE[r.section]) continue;
    if (SCOPE[r.section].test(r.sel)) continue;
    const mine = FAMILY[r.section] || [r.section];
    const cls = [...r.sel.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);
    if (!cls.length) continue;
    const own = cls.some((c) => usedBy(c).every((g) => mine.includes(g)));
    if (!own) leaks.push(`style.css:${r.line} [${r.section}] ${r.sel} — эти классы есть и у других игр (${cls.map((c) => `${c}: ${usedBy(c).join("/")}`).join("; ")})`);
  }
  assert.deepEqual(leaks, [], "перенесите правило в раздел common или привяжите к корню игры");
});

test("класс .ghost («Мухтар») не гасит общие кнопки .btn.ghost", () => {
  // Правило, где селектор — один голый .ghost, гасит всё с этим классом на любой странице.
  assert.ok(!rules().some((r) => r.sel === ".ghost"), "голое .ghost{…} есть в style.css");
  // И внутри экрана «Мухтара»: .mgame .ghost гасил бы его собственные кнопки шапки — правило только для фигур SVG.
  const gameGhost = rules().filter((r) => /\.ghost\b/.test(r.sel) && r.section === "mukhtar");
  assert.ok(gameGhost.length && gameGhost.every((r) => /\bg\.ghost\b/.test(r.sel)), gameGhost.map((r) => r.sel).join(", "));
});

test("сетка выбора игры задаётся в одном месте", () => {
  const defs = rules().filter((r) => r.sel === ".gpick");
  assert.ok(defs.every((r) => r.section === "common"), defs.map((r) => `${r.line}:${r.section}`).join(", "));
});
