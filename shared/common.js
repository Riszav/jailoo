// Общее для всех игр: лобби, пауза голосованием, «Отдать боту» / «Вернуть управление» и мелкие помощники.
// Правила каждой игры зовут lobby() и seat() из своего apply, передавая описание игры G:
//   {MAX_PLAYERS, BOT_NAMES, TURN_TIMES, MODS, newPlayer, levels, botName}
// levels — есть ли у ботов этой игры сложность; botName — как назвать в журнале бота, который занял место ушедшего.
// Модуль для сервера (require) и браузера (глобальный COMMON); грузится раньше правил игр.
(function (root) {
"use strict";
const LEVELS=["easy","medium","hard"];
const LEVEL_RU={easy:"лёгкий",medium:"средний",hard:"сложный"};
// Ни lobby(), ни seat() действие не узнали — его разбирают правила игры.
const PASS={};
const mod=(s,k)=>!!(s&&s.mods&&s.mods[k]);
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
const pick=a=>a[Math.floor(Math.random()*a.length)];
const plural=(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?b:c;
const need=(c,m)=>{if(!c)throw new Error(m);};
const botId=()=>"bot-"+Math.random().toString(36).slice(2,8);
const isAction=a=>!!a&&typeof a==="object"&&!Array.isArray(a)&&typeof a.type==="string";

// Действия в лобби. s — уже копия состояния. Возвращает новое состояние, null (комната закрыта) или PASS.
// После join/leave всё остальное — только для создателя, в том числе настройки, которые игра разбирает сама.
function lobby(G,s,actor,a){
  const pi=s.players.findIndex(p=>p.id===actor),t=a.type;
  if(t==="join"){need(pi<0,"Вы уже в игре");need(s.players.length<G.MAX_PLAYERS,"Мест нет");s.players.push(G.newPlayer(actor,false));return s;}
  if(t==="leave"){
    need(pi>=0,"Вы не в игре");s.players.splice(pi,1);
    if(s.host===actor){const h=s.players.find(p=>!p.bot);if(!h)return null;s.host=h.id;}
    return s;
  }
  need(s.host===actor,"Это может только создатель игры");
  if(t==="addBot"){
    need(s.players.length<G.MAX_PLAYERS,"Мест нет");
    const used=s.players.map(p=>p.name),b=G.newPlayer(botId(),true,G.BOT_NAMES.find(n=>!used.includes(n))||"Бот");
    if(G.levels)b.level=LEVELS.includes(a.level)?a.level:"medium";
    s.players.push(b);return s;
  }
  if(t==="setBotLevel"&&G.levels){const b=s.players[a.i];need(b&&b.bot,"Это не бот");need(LEVELS.includes(a.level),"Неизвестная сложность");b.level=a.level;return s;}
  if(t==="setTimer"){need(G.TURN_TIMES.includes(a.seconds),"Неизвестный таймер");s.turnTime=a.seconds;return s;}
  if(t==="setMod"){need(G.MODS&&Object.hasOwn(G.MODS,a.mod),"Неизвестное дополнение");s.mods={...s.mods,[a.mod]:!!a.on};return s;}
  if(t==="kick"){const k=s.players[a.i];need(k&&k.id!==actor,"Нельзя");s.players.splice(a.i,1);return s;}
  return PASS;
}

// Действия игрока за столом во время партии: вернуть место, пауза, отдать место боту. Остальное — PASS.
// Кто не сидит за столом, не может ничего, кроме reclaim.
function seat(G,s,actor,a,addLog){
  const pi=s.players.findIndex(p=>p.id===actor),t=a.type;
  if(t==="reclaim"){
    // Ушедший игрок забирает своё место у бота обратно — со всем, что бот успел накопить.
    const bi=s.players.findIndex(p=>p.bot&&p.was===actor);need(pi<0&&bi>=0,"Нет места, которое можно вернуть");
    const B=s.players[bi];Object.assign(B,{bot:false,id:actor,name:""});delete B.was;delete B.level;
    addLog(s,`@${bi} возвращается в игру`);return s;
  }
  need(pi>=0,"Вы зритель");
  if(t==="pause"){
    // Пауза ставится и снимается голосованием: нужно больше половины игроков-людей.
    const humans=s.players.filter(p=>!p.bot).length,needN=Math.floor(humans/2)+1;
    let v=s.pauseVote;
    if(!v){need(a.yes,"Голосования нет");v=s.pauseVote={to:!s.paused,by:pi,yes:[],no:[]};
      if(humans>1)addLog(s,`@${pi} предлагает ${v.to?"поставить паузу":"продолжить игру"}`);}
    need(!v.yes.includes(pi)&&!v.no.includes(pi),"Вы уже проголосовали");
    (a.yes?v.yes:v.no).push(pi);
    if(v.yes.length>=needN){s.paused=v.to;s.pauseVote=null;addLog(s,v.to?"Игра на паузе":"Игра продолжается");}
    else if(v.no.length>humans-needN){s.pauseVote=null;addLog(s,"Голосование за паузу не прошло");}
    return s;
  }
  if(t==="abandon"){
    // Место со всеми картами занимает бот (средней сложности, если у игры есть сложность); was — кто может забрать его обратно.
    const name=(s.names&&s.names[actor])||`Игрок ${pi+1}`;
    Object.assign(s.players[pi],{bot:true,name:`${name} (бот)`,id:botId(),was:actor},G.levels?{level:"medium"}:{});
    if(s.pauseVote){s.pauseVote.yes=s.pauseVote.yes.filter(i=>i!==pi);s.pauseVote.no=s.pauseVote.no.filter(i=>i!==pi);}
    addLog(s,`${name} выходит из игры, ${G.levels?"место занимает":"за него доиграет"} бот @${pi}`);
    // Партию удаляем, только если в ней не осталось ни людей, ни ушедших, которые могут вернуться.
    const human=s.players.find(p=>!p.bot);
    if(!human&&!s.players.some(p=>p.was))return null;
    if(human&&s.host===actor)s.host=human.id;
    return s;
  }
  return PASS;
}

const api={LEVELS,LEVEL_RU,PASS,mod,shuffle,pick,plural,need,botId,isAction,lobby,seat};
if(typeof module!=="undefined")module.exports=api;else root.COMMON=api;
})(this);
