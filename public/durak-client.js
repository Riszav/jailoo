// Экран «Дурака»: соперники сверху, стол с парами карт, колода с козырем, своя рука внизу.
// Карта кладётся кликом; если вариантов несколько, сначала выбирается карта, потом — что ею бить.
// Грузится до client.js и пользуется его общими помощниками (ui, game, act, ava, ICON…) только из функций.
const DK = DURAK;
// Какие карты только что легли на стол — у них короткая анимация.
const dfx = { cards: new Set(), t: 0 };

function durakNotice(old, s) {
  if (!old || old.status !== "play" || s.status === "lobby") return;
  const had = new Set((old.table || []).flatMap((x) => [x.a, x.d])), now = (s.table || []).flatMap((x) => [x.a, x.d]).filter(Boolean);
  const fresh = now.filter((c) => !had.has(c));
  if (fresh.length) { dfx.cards = new Set(fresh); dfx.t = Date.now(); sfx("card"); }
  const me = myIndex();
  if (me < 0) return;
  if (s.status === "play" && !s.table.length && s.cur === me && old.cur !== me) fx.turn = { t: Date.now() };
  if (s.closing && !old.closing) sfx(s.closing === "take" ? "pop" : "chat");
  if (s.status === "play" && s.def === me && old.def !== me && s.table.length && fresh.length) toast("Атака перешла на вас — отбивайтесь или переводите");
  if (s.players[me].out && !old.players[me].out && s.status === "play") toast("Карты кончились — вы не дурак! Можно досмотреть партию", false, 5000);
}

const dkFresh = (c) => dfx.cards.has(c) && Date.now() - dfx.t < 450;
function dkCard(c, { tag = "span", cls = "", attr = "" } = {}) {
  const r = DK.rankRu(DK.rankOf(c)), su = DK.SUIT_SIGN[DK.suitOf(c)], red = "dh".includes(DK.suitOf(c));
  const end = tag === "button" ? ` type="button"` : "", tr = game && DK.suitOf(c) === game.trump && !cls.includes("trump");
  return `<${tag}${end} class="dk-card ${red ? "red" : ""} ${tr ? "tr" : ""} ${dkFresh(c) ? "fresh" : ""} ${cls}" ${attr} aria-label="${DK.cardRu(c)}"><i class="dk-c1"><b>${r}</b>${su}</i><span class="dk-su">${su}</span><i class="dk-c2"><b>${r}</b>${su}</i></${tag}>`;
}
const dkBack = (cls = "") => `<span class="dk-card back ${cls}" aria-hidden="true"></span>`;

// Козыри в конец, внутри масти — по возрастанию.
function dkSorted(s, hand) {
  const key = (c) => (DK.suitOf(c) === s.trump ? 40 : "scdh".indexOf(DK.suitOf(c)) * 10) * 10 + DK.rankOf(c);
  return [...hand].sort((a, b) => key(a) - key(b));
}
// Что можно сделать этой картой: положить на стол, побить какие карты, перевести.
function dkOptions(s, me, c) {
  if (me < 0 || s.status !== "play" || s.paused || s.closing || s.players[me].out) return { add: false, hit: [], move: false };
  return {
    add: DK.addable(s, me).includes(c),
    hit: me === s.def && !s.taking ? DK.targets(s, c) : [],
    move: DK.canTransfer(s, me, c),
  };
}
function dkHint(s, me) {
  if (s.paused) return "Игра на паузе";
  const P = s.players[me], who = (i) => nameOf(s, i);
  if (s.closing) return s.closing === "take" ? `${who(s.def)} забирает карты` : "Бито";
  if (!s.table.length) return s.attacker === me ? "Ваш ход: выберите карту" : `${who(s.attacker)} ходит на ${who(s.def)}`;
  if (P?.out) return "Вы вышли из игры. Досматриваем";
  if (me === s.def) {
    if (s.taking) return "Вы берёте. Остальные могут подкинуть вдогонку";
    if (DK.open(s)) return COMMON.mod(s, "perevod") && DK.canTransfer(s, me) ? "Отбейтесь, переведите или возьмите" : "Отбейтесь или возьмите карты";
    return "Отбились. Ждём, подкинут ли ещё";
  }
  if (!P) return s.taking ? `${who(s.def)} берёт` : `${who(s.def)} отбивается`;
  if (DK.addable(s, me).length) return s.taking ? `${who(s.def)} берёт: можно подкинуть вдогонку` : "Можно подкинуть";
  return s.taking ? `${who(s.def)} берёт` : `Отбивается ${who(s.def)}`;
}

// Веер дугой: угол и опускание каждой карты от её места в ряду.
function dkArc(n, k, maxStep, spread) {
  const step = n > 1 ? Math.min(maxStep, spread / (n - 1)) : 0, off = (k - (n - 1) / 2) * step;
  return { a: off.toFixed(1), y: ((off * off) / 24).toFixed(1) };
}
// Соперник за столом: веер рубашек над аватаром, число карт, пузырь со статусом.
function dkRival(s, i, me) {
  const p = s.players[i], n = p.handCount ?? p.hand.length, play = s.status === "play";
  const say = s.status === "over" && i === s.durak ? ["fool", "дурак"]
    : p.out ? ["win", `${p.place} место`]
    : !play ? null
    : i === s.def ? ["def", s.taking ? "беру" : "отбивается"]
    : s.passed?.[i] ? ["", s.taking ? "хватит" : "бито"]
    : i === s.attacker ? ["atk", "ходит"] : null;
  const tags = [
    p.bot ? `<span class="badge" title="Бот — сложность: ${COMMON.LEVEL_RU[p.level || "medium"]}">бот</span>` : "",
    offTag(s, i),
  ].join("");
  const m = Math.min(n, 10), backs = Array.from({ length: m }, (_, k) => `<span class="dk-card back" style="--a:${dkArc(m, k, 9, 70).a}deg" aria-hidden="true"></span>`).join("");
  return `<div class="dk-seat ${p.out ? "out" : ""} ${i === s.cur && play ? "cur" : ""}" style="--pc:${p.color}" title="${esc(nameOf(s, i))}: карт в руке — ${n}">
    <div class="dk-backs">${backs}</div>
    <div class="dk-avw">${ava(nameOf(s, i), p.color)}${!p.out ? `<b class="dk-cnt">${n}</b>` : ""}${say ? `<span class="dk-say ${say[0]}">${say[1]}</span>` : ""}</div>
    <span class="dk-nm">${esc(nameOf(s, i))}</span>${tags ? `<span class="dk-tags">${tags}</span>` : ""}</div>`;
}

function dkTable(s, me) {
  const chosen = ui.dk ? dkOptions(s, me, ui.dk) : null;
  const pairs = s.table.map((x, k) => {
    const can = chosen?.hit.includes(k);
    const bottom = can ? dkCard(x.a, { tag: "button", cls: "tgt", attr: `data-dkt="${k}" title="Побить этой картой"` }) : dkCard(x.a);
    return `<div class="dk-pair">${bottom}${x.d ? dkCard(x.d, { cls: "top" }) : ""}</div>`;
  }).join("");
  const banner = s.closing ? `<div class="dk-banner ${s.closing}">${s.closing === "take" ? "Забирает!" : "Бито!"}</div>` : "";
  return `<div class="dk-table ${s.taking ? "taking" : ""}">${pairs || `<p class="dk-empty">${s.status === "over" ? "" : "Стол пуст"}</p>`}${banner}</div>`;
}

function dkDeck(s) {
  const n = s.deckCount ?? s.deck.length, su = DK.SUIT_SIGN[s.trump], red = "dh".includes(s.trump);
  return `<div class="dk-deck" title="В колоде: ${n}. Козырь: ${DK.cardRu(s.trumpCard)}">
    <div class="dk-pile">${n > 0 ? dkCard(s.trumpCard, { cls: "trump" }) : ""}${n > 1 ? dkBack("top") : ""}${n ? `<b class="dk-n">${n}</b>` : `<span class="dk-suit ${red ? "red" : ""}">${su}</span>`}</div>
    <span class="dk-trumpchip">козырь <b class="${red ? "red" : ""}">${su}</b></span>
    <span class="dk-lbl m" title="Карт в отбое">бито: ${s.discard}</span></div>`;
}
// Отбой: стопка рубашек вразброс, чтобы было видно, что карты ушли.
function dkBito(s) {
  const m = Math.min(Math.ceil(s.discard / 4), 5), angles = [-14, 8, -4, 17, -9];
  const backs = Array.from({ length: m }, (_, k) => `<span class="dk-card back" style="--a:${angles[k]}deg" aria-hidden="true"></span>`).join("");
  return `<div class="dk-bito" title="Карт в отбое: ${s.discard}"><div class="dk-pile">${backs}</div><span class="dk-lbl">бито: ${s.discard}</span></div>`;
}

function dkHand(s, me) {
  const P = s.players[me];
  if (P.out && s.status === "play") return `<div class="panel spect"><span>Карты кончились, вы заняли ${P.place} место. Можно досмотреть партию.</span></div>`;
  const hand = dkSorted(s, P.hand);
  const cards = hand.map((c, k) => {
    const o = dkOptions(s, me, c), can = o.add || o.hit.length || o.move, arc = dkArc(hand.length, k, 5, 40);
    return `<span class="dk-slot">${dkCard(c, { tag: "button", cls: `${can ? "can" : "no"} ${ui.dk === c ? "sel" : ""}`, attr: `data-dk="${c}" style="--a:${arc.a}deg;--y:${arc.y}px" ${can ? "" : "disabled"}` })}</span>`;
  }).join("");
  const live = s.status === "play" && !s.paused && !s.closing && !P.out;
  const btn = (attr, label, cls, title = label) => `<button type="button" class="dk-btn ${cls}" ${attr} title="${esc(title)}">${label}</button>`;
  const acts = [
    live && ui.dk && dkOptions(s, me, ui.dk).move ? btn('data-da="transfer"', "Перевести", "move", "Перевести атаку на следующего этой картой") : "",
    live && me === s.def && !s.taking && DK.open(s) ? btn('data-da="take"', "Беру", "take", "Забрать все карты со стола") : "",
    live && me !== s.def && s.table.length && (s.taking || !DK.open(s)) && !s.passed?.[me] ? btn('data-da="pass"', s.taking ? "Хватит" : "Бито", "pass", s.taking ? "Больше не подкидывать" : "Больше не подкидывать, закончить кон") : "",
  ].join("");
  return `<div class="dk-hand">${cards || '<span class="dk-empty">Карт нет</span>'}</div>${acts ? `<div class="dk-acts">${acts}</div>` : ""}`;
}

function dkRulesHTML() {
  return `<div class="nrules">
    <p>Колода на 36 карт (с дополнением — на 52), старшинство от шестёрки до туза: 6, 7, 8, 9, 10, В, Д, К, Т. Каждому раздают по 6 карт. Нижняя карта колоды лежит открыто и задаёт козырь. Первым ходит тот, у кого младший козырь.</p>
    <p><b>Ход.</b> Атакующий кладёт карту на следующего игрока. Отбивающийся бьёт её старшей картой той же масти или козырем. Козырь бьётся только старшим козырем.</p>
    <p><b>Подкидывание.</b> Все, кроме отбивающегося, могут подкинуть карту того же достоинства, что уже есть на столе. В кону не больше 6 карт (до первого отбоя — 5), а неотбитых — не больше, чем карт на руке у отбивающегося.</p>
    <p><b>Конец кона.</b> Отбился и подкидывать больше не стали — бито, карты уходят в отбой, ход переходит к отбившемуся. Не смог или не захотел — нажимает «Беру»: остальные могут подкинуть вдогонку, он забирает всё и пропускает ход.</p>
    <p><b>Добор.</b> После кона все добирают до 6 карт: первым атакующий, потом остальные по кругу, отбивающийся последним.</p>
    <p><b>Переводной.</b> С этим дополнением, пока ни одна карта не отбита, можно положить карту того же достоинства и перевести атаку на следующего игрока, если ему хватит карт.</p>
    <p><b>Конец игры.</b> Когда колода пуста, игрок без карт выходит. Кто остался с картами последним — дурак. Если карты кончились у всех разом — ничья.</p>
  </div>`;
}
const DKSTEPS = [
  "Каждому раздают по 6 карт. Нижняя карта колоды лежит открыто и задаёт козырь. Первым ходит тот, у кого младший козырь.",
  "Атакующий кладёт карту на следующего игрока. Тот бьёт её старшей картой той же масти или козырем.",
  "Остальные могут подкинуть карту того же достоинства, что уже есть на столе. В кону не больше 6 карт, до первого отбоя — 5.",
  "Отбился — бито, и ход переходит к нему. Не отбился — забирает все карты и пропускает ход.",
  "После кона все добирают до 6 карт, отбивающийся последним. В переводном атаку можно перевести картой того же достоинства.",
  "Когда колода пуста, игрок без карт выходит. Кто остался с картами последним — дурак.",
];

function dkSummaryHTML(s, me) {
  if (me < 0) me = s.players.findIndex((p) => p.was === myId);
  const nm = (i) => { const p = s.players[i]; return (p.was && s.names?.[p.was]) || nameOf(s, i); };
  const rows = DK.results(s), my = me >= 0 && s.ratings?.[me], fool = s.durak;
  const info = [`${s.turnNo} ${plural(s.turnNo, "кон", "кона", "конов")}`, s.startedAt && s.endedAt && fmtDur(s.endedAt - s.startedAt), `козырь ${DK.SUIT_SIGN[s.trump]}`, ...Object.keys(DK.MODS).filter((k) => COMMON.mod(s, k)).map((k) => DK.MODS[k].name)].filter(Boolean).join(" · ");
  const title = fool == null ? "Ничья — дурака нет" : fool === me ? "Вы остались в дураках" : `${esc(nm(fool))} — дурак!`;
  const table = rows.map((r) => {
    const p = s.players[r.i], x = s.ratings?.[r.i];
    return `<tr class="${r.i === me ? "mine" : ""}"><td class="pl-n">${r.durak ? "🃏" : r.place <= 3 ? `<span class="medal m${r.place}">${r.place}</span>` : r.place}</td>
      <td><span class="who2">${ava(nm(r.i), p.color, "sm")}<span>${esc(nm(r.i))}${p.bot && !p.was ? `<small>бот · ${COMMON.LEVEL_RU[p.level || "medium"]}</small>` : p.was ? "<small>доигрывал бот</small>" : ""}</span></span></td>
      <td class="tn">${r.st.beaten}</td><td class="tn">${r.st.thrown}</td><td class="tn">${r.st.took}</td>${COMMON.mod(s, "perevod") ? `<td class="tn">${r.st.moved}</td>` : ""}<td class="tn">${r.left}</td>
      <td class="tn">${x ? `${x.before + x.delta} <b class="${x.delta >= 0 ? "up" : "down"}">${x.delta >= 0 ? "+" : ""}${x.delta}</b>` : '<span class="muted" title="Рейтинг считается только у игроков с аккаунтом">—</span>'}</td></tr>`;
  }).join("");
  return `<div class="over sum"><div class="panel">
    <div class="sum-h"><span class="fbig" aria-hidden="true">🃏</span><div><span class="w">${title}</span><span class="muted">${esc(info)}</span></div></div>
    ${my ? `<p class="myrate">Ваш рейтинг в игре: <b>${my.before + my.delta}</b> <b class="${my.delta >= 0 ? "up" : "down"}">${my.delta >= 0 ? "+" : ""}${my.delta}</b></p>` : me >= 0 && !account ? `<p class="hint">Партия не попала в рейтинг: <button class="link" data-a="authopen">войдите или зарегистрируйтесь</button>, чтобы следующие считались.</p>` : ""}
    <div class="tablewrap"><table class="sumtable"><thead><tr><th>Место</th><th>Игрок</th><th title="Сколько карт отбил">Отбил</th><th title="Сколько карт подкинул">Подкинул</th><th title="Сколько раз забирал карты">Брал</th>${COMMON.mod(s, "perevod") ? '<th title="Сколько раз переводил">Перевёл</th>' : ""}<th title="Сколько карт осталось на руке">Осталось</th><th>Рейтинг</th></tr></thead><tbody>${table}</tbody></table></div>
    <div class="row"><button class="btn green" data-a="back">К списку партий</button>${rematchBtn(s)}<button class="btn" data-a="hidesummary">Посмотреть стол</button></div>
  </div></div>`;
}

function renderDurak() {
  document.body.classList.add("ingame");
  const s = game, me = myIndex(), P = s.players[me], live = s.status === "play" && !s.paused;
  if (ui.dk && (!P || !P.hand.includes(ui.dk) || !dkOptions(s, me, ui.dk).hit.length && !dkOptions(s, me, ui.dk).move)) ui.dk = null;
  const pops = [];
  if (s.status === "play" && me >= 0 && s.pauseVote) {
    const v = s.pauseVote, needN = Math.floor(s.players.filter((p) => !p.bot).length / 2) + 1, voted = v.yes.includes(me) || v.no.includes(me);
    pops.push(pop(`${esc(nameOf(s, v.by))} предлагает ${v.to ? "поставить паузу" : "продолжить игру"}`, `<p class="hint" style="margin:0">За: ${v.yes.length}, нужно ${needN}</p>${voted ? `<p class="muted" style="margin:0">Вы проголосовали, ждём остальных</p>` : `<div class="row"><button class="btn green" data-pause="1">За</button><button class="btn red" data-pause="0">Против</button></div>`}`));
  }
  if (ui.dRules) pops.push(`<div class="panel pop"><div class="pop-h"><b>Правила «Дурака»</b><button class="x" data-da="rules" aria-label="Закрыть">×</button></div>${dkRulesHTML()}</div>`);
  let hud;
  if (P) hud = dkHand(s, me);
  else {
    const mySeat = s.status === "play" ? s.players.findIndex((p) => p.bot && p.was === myId) : -1;
    hud = mySeat >= 0
      ? `<div class="panel spect"><span class="muted">За вас играет бот — вы смотрите партию.</span><button class="btn green small" data-a="reclaim">${ICON("play")}Вернуть управление</button></div>`
      : `<div class="panel spect muted">Вы смотрите эту партию как зритель. Карты игроков скрыты.</div>`;
  }
  const mine = live && !s.closing && me >= 0 && s.cur === me, who = s.cur >= 0 ? s.cur : s.def, cur = s.players[who];
  const head = s.status === "over" ? "Игра окончена" : s.closing ? (s.closing === "take" ? "Забирает" : "Бито") : mine ? (me === s.def ? "Отбивайтесь!" : "Ваш ход!") : !s.table.length ? `Ходит ${esc(nameOf(s, s.attacker))}` : `Отбивается ${esc(nameOf(s, s.def))}`;
  const timer = timerEnd != null && s.status === "play" ? `<span class="timer ${s.paused ? "paused" : ""}" id="timer" title="Время вышло: атакующий походит младшей картой, отбивающийся возьмёт, остальные спасуют">${ICON("clock")}<b></b></span>` : "";
  const pauseBtn = me >= 0 && s.status === "play" && !s.pauseVote ? `<button class="btn ghost small" data-pause="1" title="${s.paused ? "Продолжить — снять паузу голосованием" : "Пауза — ставится голосованием игроков"}">${ICON(s.paused ? "play" : "pause")}<span class="tl">${s.paused ? "Продолжить" : "Пауза"}</span></button>` : "";
  // Соперники — по кругу, начиная со следующего за вами.
  const n = s.players.length, from = me >= 0 ? me + 1 : 0;
  const rivals = Array.from({ length: n }, (_, k) => (from + k) % n).filter((i) => i !== me).map((i) => dkRival(s, i, me)).join("");

  $("view").innerHTML = `<div class="game dkgame">
    <div class="stage">
      <div class="panel turn ${mine ? "mine" : ""}" style="--pc:${cur.color}">${ava(nameOf(s, who), cur.color)}
        <div class="txt"><span class="who">${head}</span><span class="hint">${s.status === "play" ? esc(dkHint(s, me)) : ""}</span></div>${timer}</div>
      <div class="topr"><span class="chip">Код <span class="code">${esc(s.code)}</span></span>${s.status === "over" && ui.summaryHidden ? `<button class="btn green small" data-a="summary">${ICON("cards")}<span class="tl">Итоги</span></button>` : ""}<button class="btn ghost small" data-a="theme" title="${themeIcon().label}" aria-label="${themeIcon().label}">${themeIcon().html}</button><button class="btn ghost small ${ui.dRules ? "on" : ""}" data-da="rules" title="Правила">${ICON("help")}<span class="tl">Правила</span></button>${pauseBtn}<button class="btn ghost small" data-a="back" title="К списку партий — ваше место остаётся за вами">${ICON("exit")}<span class="tl">Выйти</span></button>${me >= 0 && s.status === "play" ? `<button class="btn ghost small" data-a="abandon" title="Отдать место боту">${ICON("bot")}<span class="tl">Отдать боту</span></button>` : ""}${s.host === myId ? delBtn(s.code) : ""}</div>
      <div class="boardbox dk-box">
        <div class="dk-rivals">${rivals}</div>
        <div class="dk-mid">${dkDeck(s)}${dkTable(s, me)}${dkBito(s)}</div>
      </div>
      ${s.paused ? `<div class="over paused"><div class="panel">${ICON("pause")}<span class="w">Пауза</span><span class="muted">Таймеры и боты стоят. Снять паузу — голосованием игроков.</span></div></div>` : ""}
      ${mine && fxOn(fx.turn, 1800) ? `<div class="yourturn" ${fxDelay(fx.turn)}>${me === s.def ? "Отбивайтесь!" : "Ваш ход!"}</div>` : ""}
      ${pops.length ? `<div class="pops">${pops.join("")}</div>` : ""}
      ${s.status === "over" && !ui.summaryHidden ? dkSummaryHTML(s, me) : ""}
    </div>
    <div class="hud">${hud}</div>
    <aside class="side">
      <div class="panel logp"><div class="ph"><h3>Журнал</h3></div><div class="log" id="log">${s.log.map((t) => `<div>${bLog(s, t)}</div>`).join("")}</div></div>
    </aside></div>`;
  const lg = $("log");
  if (lg) lg.scrollTop = lg.scrollHeight;
  tickTimer();
  document.title = mine ? "Ваш ход — Дурак" : "Дурак — Жайлоо";
}

document.addEventListener("click", (ev) => {
  if (!game || game.game !== "durak") return;
  const el = ev.target.closest("[data-dk],[data-dkt],[data-da]");
  if (!el || el.disabled) return;
  const d = el.dataset, s = game, me = myIndex();
  if (d.da === "rules") { ui.dRules = !ui.dRules; return render(); }
  if (d.da === "take") { ui.dk = null; return act({ type: "take" }); }
  if (d.da === "pass") return act({ type: "pass" });
  if (d.da === "transfer" && ui.dk) { const card = ui.dk; ui.dk = null; return act({ type: "transfer", card }); }
  if (d.dkt !== undefined && ui.dk) { const card = ui.dk; ui.dk = null; return act({ type: "defend", card, on: +d.dkt }); }
  if (d.dk) {
    const c = d.dk, o = dkOptions(s, me, c);
    if (o.add) return act({ type: "attack", card: c });
    // Вариант один — ходим сразу; несколько — просим выбрать, что бить или перевести.
    if (o.hit.length === 1 && !o.move) return act({ type: "defend", card: c, on: o.hit[0] });
    if (!o.hit.length && o.move) return act({ type: "transfer", card: c });
    ui.dk = ui.dk === c ? null : c;
    return render();
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && game?.game === "durak" && (ui.dk || ui.dRules)) { ui.dk = null; ui.dRules = false; render(); }
});
