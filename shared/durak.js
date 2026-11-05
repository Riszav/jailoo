// Правила «Дурака»: подкидной, по желанию переводной. Кто остался с картами последним, тот и дурак.
// Подкидывать может любой, кроме отбивающегося, поэтому на одно состояние могут отвечать сразу несколько игроков.
// Общий модуль для сервера (require) и браузера (глобальный DURAK).
(function (root) {
"use strict";
const COLORS=["#d8402f","#2f6fd6","#2f9a4c","#e9b31c","#8e44ad","#e0609d"];
const BOT_NAMES=["Бот Айбек","Бот Нургуль","Бот Талант","Бот Жылдыз","Бот Бакыт"];
const MIN_PLAYERS=2,MAX_PLAYERS=6;
const LEVELS=["easy","medium","hard"];
const TURN_TIMES=[0,15,30,60];
const TIMER={bonus:0};
const HAND=6,FIRST_MAX=5,BOUT_MAX=6;
// Сколько длится пауза на столе после «Бито» или «Беру», чтобы все успели увидеть последнюю карту.
const CLOSE_MS=1300,BOT_MS=700;
const MODS={
  perevod:{name:"Переводной",text:"Пока ни одна карта не отбита, отбивающийся может положить карту того же достоинства и перевести атаку на следующего."},
  deck52:{name:"Колода на 52 карты",text:"С двойками, тройками, четвёрками и пятёрками. Партия длиннее, зато хватает на добор и при шести игроках."},
};
const SUITS=["s","c","d","h"];
const SUIT_SIGN={s:"♠",c:"♣",d:"♦",h:"♥"};
const RANK_RU={11:"В",12:"Д",13:"К",14:"Т"};
const rankOf=c=>parseInt(c,10);
const suitOf=c=>c[c.length-1];
const rankRu=r=>RANK_RU[r]||String(r);
const cardRu=c=>`${rankRu(rankOf(c))}${SUIT_SIGN[suitOf(c)]}`;
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
const pick=a=>a[Math.floor(Math.random()*a.length)];
const plural=(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?b:c;
const mod=(s,k)=>!!(s.mods&&s.mods[k]);
function addLog(s,t){s.log.push(t);if(s.log.length>120)s.log.splice(0,s.log.length-120);}
function newDeck(big){const d=[];for(const x of SUITS)for(let r=big?2:6;r<=14;r++)d.push(r+x);return shuffle(d);}
const beats=(a,d,trump)=>suitOf(d)===suitOf(a)?rankOf(d)>rankOf(a):suitOf(d)===trump;
const active=s=>s.players.map((p,i)=>i).filter(i=>!s.players[i].out);
function nextActive(s,i){const n=s.players.length;for(let k=1;k<=n;k++){const j=(i+k)%n;if(!s.players[j].out)return j;}return i;}
const open=s=>s.table.filter(x=>!x.d).length;
const maxPairs=s=>s.first?FIRST_MAX:BOUT_MAX;
const tableRanks=s=>new Set(s.table.flatMap(x=>x.d?[rankOf(x.a),rankOf(x.d)]:[rankOf(x.a)]));
// В браузере чужая рука скрыта и видно только число карт, поэтому считаем через handCount.
const cardsOf=p=>p.handCount??p.hand.length;
const hasRoom=s=>s.table.length<maxPairs(s)&&open(s)<cardsOf(s.players[s.def]);
// Какие карты игрок может положить сейчас как атакующий или подкидывающий.
function addable(s,i){
  const P=s.players[i];
  if(s.status!=="play"||s.closing||i===s.def||P.out||!hasRoom(s))return [];
  if(!s.table.length)return i===s.attacker?[...P.hand]:[];
  const R=tableRanks(s);return P.hand.filter(c=>R.has(rankOf(c)));
}
// Куда переводить: на следующего за отбивающимся, если карт на столе ему хватит.
function canTransfer(s,i,c){
  if(!mod(s,"perevod")||s.closing||s.taking||i!==s.def||!s.table.length||s.table.some(x=>x.d))return false;
  if(c&&rankOf(c)!==rankOf(s.table[0].a))return false;
  const to=nextActive(s,i);
  return to!==i&&s.table.length<maxPairs(s)&&cardsOf(s.players[to])>=s.table.length+1;
}
// Индексы неотбитых карт, которые бьёт эта карта.
function targets(s,c){return s.table.map((x,k)=>k).filter(k=>!s.table[k].d&&beats(s.table[k].a,c,s.trump));}
// Кто должен ответить: с пустым столом — атакующий, на неотбитые — отбивающийся, иначе решают подкидывающие.
function sync(s){
  if(s.status!=="play"){s.cur=-1;return;}
  if(!s.closing&&s.table.length&&(s.taking||!open(s))&&active(s).every(i=>i===s.def||s.passed[i]||!addable(s,i).length))s.closing=s.taking?"take":"bito";
  s.cur=s.closing?-1:!s.table.length?s.attacker:open(s)&&!s.taking?s.def:-1;
}
function draw(s){
  const order=[];let i=s.attacker;
  do{if(i!==s.def&&!s.players[i].out)order.push(i);i=(i+1)%s.players.length;}while(i!==s.attacker);
  order.push(s.def);
  for(const k of order){const P=s.players[k];while(P.hand.length<HAND&&s.deck.length)P.hand.push(s.deck.pop());}
}
function finish(s,last){
  s.status="over";s.closing=null;s.cur=-1;s.endedAt=Date.now();
  s.durak=last.length===1?last[0]:null;
  s.winners=s.players.map((p,i)=>i).filter(i=>i!==s.durak);
  s.winner=s.finished[0]??s.winners[0];
  addLog(s,s.durak!=null?`Дурак — @${s.durak}!`:"Карты кончились у всех разом — ничья, дурака нет");
}
// Конец кона: отбой или забор карт, добор, кто вышел, кто ходит дальше.
function endBout(s){
  const took=s.closing==="take",cards=s.table.flatMap(x=>x.d?[x.a,x.d]:[x.a]),D=s.players[s.def];
  if(took){D.hand.push(...cards);D.st.took++;addLog(s,`@${s.def} забирает ${cards.length} ${plural(cards.length,"карту","карты","карт")}`);}
  else{s.discard+=cards.length;s.first=false;addLog(s,"Бито");}
  s.table=[];s.taking=false;s.closing=null;s.passed={};
  draw(s);
  // Вышедшие за один кон получают места по порядку добора. Если карты кончились у всех разом, они делят место.
  const gone=active(s).filter(i=>!s.deck.length&&!s.players[i].hand.length),place=s.finished.length+1,tie=gone.length===active(s).length;
  gone.forEach((i,k)=>{const P=s.players[i];P.out=true;P.place=tie?place:place+k;s.finished.push(i);addLog(s,`@${i} выходит из игры`);});
  const live=active(s);
  if(live.length<=1){
    if(live.length){s.players[live[0]].place=s.players.length;}
    return finish(s,live);
  }
  const was=s.def;
  s.attacker=took?nextActive(s,was):s.players[was].out?nextActive(s,was):was;
  s.def=nextActive(s,s.attacker);
  s.turnNo++;
  addLog(s,`Ходит @${s.attacker} на @${s.def}`);
  sync(s);
}

function newPlayer(id,bot,name){return {id,bot,name:name||"",color:"",hand:[],out:false,place:null,st:{beaten:0,thrown:0,took:0,moved:0}};}
function newGame(code,hostId){return {code,game:"durak",status:"lobby",host:hostId,createdAt:Date.now(),players:[newPlayer(hostId,false)],seq:0,log:[],turnTime:30,mods:{}};}

function start(s){
  const shift=Math.floor(Math.random()*s.players.length);
  s.players=s.players.slice(shift).concat(s.players.slice(0,shift));
  const deck=newDeck(mod(s,"deck52")),trumpCard=deck[0];
  s.players.forEach((p,i)=>{Object.assign(p,{color:COLORS[i],hand:deck.splice(-HAND),out:false,place:null,st:{beaten:0,thrown:0,took:0,moved:0}});});
  Object.assign(s,{status:"play",deck,trumpCard,trump:suitOf(trumpCard),table:[],discard:0,first:true,taking:false,closing:null,passed:{},finished:[],turnNo:1,winner:null,winners:null,durak:null,startedAt:Date.now()});
  // Первым ходит тот, у кого младший козырь; козырей ни у кого нет — случайный игрок.
  let low=null;
  s.players.forEach((p,i)=>{for(const c of p.hand)if(suitOf(c)===s.trump&&(!low||rankOf(c)<rankOf(low.c)))low={i,c};});
  s.attacker=low?low.i:Math.floor(Math.random()*s.players.length);
  s.def=nextActive(s,s.attacker);
  s.log=[];
  addLog(s,`Козырь — ${cardRu(trumpCard)}. ${low?`Младший козырь ${cardRu(low.c)} у @${low.i}, он ходит первым`:`Козырей на руках нет, первым ходит @${s.attacker}`}`);
  sync(s);
}

function results(s){
  const n=s.players.length;
  return s.players.map((p,i)=>({i,place:p.place??n,vp:i===s.durak?0:1,durak:i===s.durak,st:p.st,left:p.hand.length})).sort((a,b)=>a.place-b.place);
}

// Что видит игрок: свою руку, у остальных только число карт. Колода скрыта, кроме козыря.
function view(s,viewerId){
  const v=structuredClone(s);
  v.players.forEach(p=>{p.handCount=p.hand.length;});
  if(v.status!=="play")return v;
  v.players.forEach(p=>{if(p.id!==viewerId&&p.was!==viewerId)p.hand=[];});
  v.deckCount=v.deck.length;v.deck=[];
  return v;
}

function apply(s0,actor,a){
  const s=structuredClone(s0);
  const pi=s.players.findIndex(p=>p.id===actor);
  const need=(c,m)=>{if(!c)throw new Error(m);};
  const t=a.type;
  if(s.status==="lobby"){
    if(t==="join"){need(pi<0,"Вы уже в игре");need(s.players.length<MAX_PLAYERS,"Мест нет");s.players.push(newPlayer(actor,false));return s;}
    if(t==="leave"){need(pi>=0,"Вы не в игре");s.players.splice(pi,1);
      if(s.host===actor){const h=s.players.find(p=>!p.bot);if(!h)return null;s.host=h.id;}return s;}
    need(s.host===actor,"Это может только создатель игры");
    if(t==="addBot"){need(s.players.length<MAX_PLAYERS,"Мест нет");const used=s.players.map(p=>p.name);
      const b=newPlayer("bot-"+Math.random().toString(36).slice(2,8),true,BOT_NAMES.find(n=>!used.includes(n))||"Бот");
      b.level=LEVELS.includes(a.level)?a.level:"medium";s.players.push(b);return s;}
    if(t==="setBotLevel"){const b=s.players[a.i];need(b&&b.bot,"Это не бот");need(LEVELS.includes(a.level),"Неизвестная сложность");b.level=a.level;return s;}
    if(t==="setTimer"){need(TURN_TIMES.includes(a.seconds),"Неизвестный таймер");s.turnTime=a.seconds;return s;}
    if(t==="setMod"){need(MODS[a.mod],"Неизвестное дополнение");s.mods={...s.mods,[a.mod]:!!a.on};return s;}
    if(t==="kick"){const k=s.players[a.i];need(k&&k.id!==actor,"Нельзя");s.players.splice(a.i,1);return s;}
    if(t==="start"){need(s.players.length>=MIN_PLAYERS,"Нужно минимум 2 игрока");start(s);return s;}
    throw new Error("Игра ещё не началась");
  }
  need(s.status==="play","Игра окончена");
  if(t==="reclaim"){
    const bi=s.players.findIndex(p=>p.bot&&p.was===actor);need(pi<0&&bi>=0,"Нет места, которое можно вернуть");
    const B=s.players[bi];Object.assign(B,{bot:false,id:actor,name:""});delete B.was;delete B.level;
    addLog(s,`@${bi} возвращается в игру`);return s;
  }
  need(pi>=0,"Вы зритель");
  if(t==="pause"){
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
    const name=(s.names&&s.names[actor])||`Игрок ${pi+1}`;
    Object.assign(s.players[pi],{bot:true,level:"medium",name:`${name} (бот)`,id:"bot-"+Math.random().toString(36).slice(2,8),was:actor});
    if(s.pauseVote){s.pauseVote.yes=s.pauseVote.yes.filter(i=>i!==pi);s.pauseVote.no=s.pauseVote.no.filter(i=>i!==pi);}
    addLog(s,`${name} выходит из игры, место занимает бот @${pi}`);
    const human=s.players.find(p=>!p.bot);
    if(!human&&!s.players.some(p=>p.was))return null;
    if(human&&s.host===actor)s.host=human.id;
    return s;
  }
  need(!s.paused,"Игра на паузе");
  need(!s.closing,"Кон уже закрывается");
  const P=s.players[pi];
  need(!P.out,"Вы уже вышли из игры");
  const c=a.card,inHand=typeof c==="string"&&P.hand.includes(c);
  const drop=()=>P.hand.splice(P.hand.indexOf(c),1);
  switch(t){
    case "attack":{
      need(inHand,"Этой карты у вас нет");
      need(pi!==s.def,"Вы отбиваетесь");
      need(s.table.length||pi===s.attacker,"Первым ходит другой игрок");
      need(hasRoom(s),"На столе уже хватает карт");
      need(addable(s,pi).includes(c),"Подкидывать можно только карты того же достоинства, что уже на столе");
      if(s.table.length){P.st.thrown++;addLog(s,`@${pi} подкидывает ${cardRu(c)}`);}else addLog(s,`@${pi} ходит ${cardRu(c)}`);
      drop();s.table.push({a:c,d:null});s.passed={};break;
    }
    case "defend":{
      need(pi===s.def,"Отбивается другой игрок");need(!s.taking,"Вы уже берёте карты");need(inHand,"Этой карты у вас нет");
      const X=s.table[a.on];need(X&&!X.d,"Эта карта уже отбита");
      need(beats(X.a,c,s.trump),`${cardRu(c)} не бьёт ${cardRu(X.a)}`);
      drop();X.d=c;P.st.beaten++;s.passed={};addLog(s,`@${pi} бьёт ${cardRu(X.a)} картой ${cardRu(c)}`);break;
    }
    case "transfer":{
      need(inHand,"Этой карты у вас нет");need(canTransfer(s,pi,c),"Сейчас перевести нельзя");
      const to=nextActive(s,pi);
      drop();s.table.push({a:c,d:null});s.attacker=pi;s.def=to;s.passed={};P.st.moved++;s.turnNo++;
      addLog(s,`@${pi} переводит картой ${cardRu(c)} на @${to}`);break;
    }
    case "take":{
      need(pi===s.def,"Берёт только отбивающийся");need(!s.taking,"Вы уже берёте карты");need(open(s)>0,"Отбивать больше нечего");
      s.taking=true;s.passed={};addLog(s,`@${pi} берёт`);break;
    }
    case "pass":{
      need(pi!==s.def,"Вы отбиваетесь");need(s.table.length,"Сначала нужно походить");
      need(s.taking||!open(s),"Ждём, пока отобьются");
      s.passed[pi]=true;break;
    }
    default:throw new Error("Неизвестное действие");
  }
  sync(s);
  return s;
}

// --- боты ---
// Боты видят только свою руку и стол. Лёгкий ходит почти наугад и берёт без причины, средний бережёт козыри,
// сложный ещё ходит парами, подкидывает всё некозырное, чтобы избавиться от карт, а под конец давит крупными.
const lvl=(s,b)=>s.players[b].level||"medium";
const worth=(s,c)=>rankOf(c)+(suitOf(c)===s.trump?20:0);
const cheapest=(s,cards)=>[...cards].sort((x,y)=>worth(s,x)-worth(s,y))[0];
function botAttack(s,b){
  const H=s.players[b].hand,L=lvl(s,b);
  if(L==="easy"&&Math.random()<.4)return pick(H);
  if(L!=="hard")return cheapest(s,H);
  const n={};for(const c of H)n[rankOf(c)]=(n[rankOf(c)]||0)+1;
  // Колода кончилась, а у соперника мало карт: сначала крупные некозырные, пока он не вышел.
  if(!s.deck.length&&s.players[s.def].hand.length<=2){const big=H.filter(c=>suitOf(c)!==s.trump);if(big.length)return big.sort((x,y)=>rankOf(y)-rankOf(x))[0];}
  return [...H].sort((x,y)=>worth(s,x)-(n[rankOf(x)]>1?1.5:0)-(worth(s,y)-(n[rankOf(y)]>1?1.5:0)))[0];
}
function botThrow(s,b){
  const opts=addable(s,b),L=lvl(s,b);
  if(!opts.length)return null;
  if(L==="easy")return Math.random()<.5?pick(opts):null;
  const c=cheapest(s,opts),trump=suitOf(c)===s.trump,left=s.deck.length;
  if(!left)return c;
  if(trump)return null;
  if(L==="hard")return rankOf(c)<=(s.taking?12:14)?c:null;
  return rankOf(c)<=11?c:null;
}
function botDefend(s,b){
  const P=s.players[b],L=lvl(s,b);
  if(L==="easy"&&Math.random()<.15)return {type:"take"};
  if(canTransfer(s,b)&&!(L==="easy"&&Math.random()<.5)){
    const same=P.hand.filter(c=>canTransfer(s,b,c)&&(suitOf(c)!==s.trump||!s.deck.length));
    if(same.length)return {type:"transfer",card:cheapest(s,same)};
  }
  const left=P.hand.slice();let first=null;
  // Сначала проверяем, что отбиться можно от всех: самой младшей подходящей картой на каждую.
  for(let k=0;k<s.table.length;k++){
    const X=s.table[k];if(X.d)continue;
    const opts=left.filter(c=>beats(X.a,c,s.trump));
    if(!opts.length)return {type:"take"};
    const c=cheapest(s,opts);left.splice(left.indexOf(c),1);
    // Жалко тратить старший козырь на мелочь, пока в колоде много карт.
    if(L!=="easy"&&suitOf(c)===s.trump&&suitOf(X.a)!==s.trump&&rankOf(c)>=12&&s.deck.length>4&&s.table.length<=2)return {type:"take"};
    if(!first)first={type:"defend",card:c,on:k};
  }
  return first;
}
// Кто из ботов действует. Закрытие кона тоже идёт через этот путь: пауза на столе — botWait, а потом botStep.
function botPending(s){
  if(!s||s.status!=="play"||s.paused)return -1;
  if(s.closing)return s.def;
  if(!s.table.length)return s.players[s.attacker].bot?s.attacker:-1;
  if(open(s)&&!s.taking&&s.players[s.def].bot)return s.def;
  // Подкидывать можно и пока отбиваются, но боты ждут, чтобы не заваливать стол раньше времени.
  if(open(s)&&!s.taking)return -1;
  for(const i of active(s))if(i!==s.def&&s.players[i].bot&&!s.passed[i]&&addable(s,i).length)return i;
  return -1;
}
const botWait=s=>s.closing?CLOSE_MS:BOT_MS;
function botAct(s,b){
  if(!s.table.length)return {type:"attack",card:botAttack(s,b)};
  if(b===s.def)return botDefend(s,b);
  const c=botThrow(s,b);return c?{type:"attack",card:c}:{type:"pass"};
}
function botStep(s){
  const b=botPending(s);if(b<0)return null;
  if(s.closing){const t=structuredClone(s);endBout(t);return t;}
  const id=s.players[b].id;
  try{return apply(s,id,botAct(s,b));}
  catch{return apply(s,id,!s.table.length?{type:"attack",card:s.players[b].hand[0]}:b===s.def?{type:"take"}:{type:"pass"});}
}
const turnKey=s=>[s.turnNo,s.attacker,s.def,s.table.length,open(s),s.taking?1:0].join(":");
const phaseTime=s=>s.closing?0:s.turnTime||0;
// Время вышло: атакующий ходит младшей картой, отбивающийся берёт, подкидывающие пасуют.
function timeoutStep(s){
  if(s.closing)return null;
  if(!s.table.length)return apply(s,s.players[s.attacker].id,{type:"attack",card:cheapest(s,s.players[s.attacker].hand)});
  if(open(s)&&!s.taking)return apply(s,s.players[s.def].id,{type:"take"});
  const t=structuredClone(s);
  for(const i of active(t))if(i!==t.def)t.passed[i]=true;
  sync(t);
  return t;
}

const api={COLORS,MIN_PLAYERS,MAX_PLAYERS,LEVELS,TURN_TIMES,TIMER,MODS,HAND,SUIT_SIGN,rankOf,suitOf,rankRu,cardRu,beats,open,active,addable,canTransfer,targets,
  newPlayer,newGame,apply,view,results,botPending,botWait,botStep,turnKey,phaseTime,timeoutStep};
if(typeof module!=="undefined")module.exports=api;else root.DURAK=api;
})(this);
