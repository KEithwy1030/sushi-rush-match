// Node 逻辑机器人：随机 / 贪心 / 认真 三打法各 200 局
const fs=require('fs');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
eval(html.split('/*LOGIC_START*/')[1].split('/*LOGIC_END*/')[0]);
const PRESET="04134201/20300213/33102020/04423440/01233001/20404020/03023440/01404302".split('/');

function evalMove(st,mv,mode){
  const sim=cloneState(st);
  const res=trySwap(sim,mulberry32(777),mv[0],mv[1],{bias:orderBias(st)});
  if(!res.ok)return -1e9;
  let created=0;
  const out=drainGen(res.gen,ev=>{if(ev.kind==='cleared'&&ev.created)created++});
  if(mode==='greedy'){
    let n=0;for(const t in out.collected)n+=out.collected[t];
    return n*10+out.score/200;
  }
  // serious: 订单权重 + 特殊 + 障碍 + 连锁 + 目标导向
  const want={};
  for(const cu of st.customers)for(const tp in cu.wants)
    if((cu.got[tp]||0)<cu.wants[tp])want[tp]=(want[tp]||0)+1;
  let s=out.score/50+out.maxChain*30+created*110+out.obstacles*26+(res.combo?180:0);
  for(const tp in out.collected)s+=out.collected[tp]*(want[tp]?15:3);
  if(st.def.goal==='clear')s+=out.obstacles*40;
  if(st.def.goal==='score')s+=out.score/40;
  // 保留特殊寿司价值：场上已有特殊时优先引爆/合成
  return s;
}
function playGame(level,seed,mode,route){
  const rng=mulberry32(seed);
  const st=newLevelState(level,rng,level===1?PRESET:null,route);
  let moves=0,chains=0,specials=0,coins=0;
  let guard=0;
  while(!st.over&&moves<80&&guard++<400){
    const movesList=possibleMoves(st);
    if(!movesList.length){shuffleBoard(st,rng);continue}
    let mv;
    if(mode==='random')mv=movesList[Math.floor(rng()*movesList.length)];
    else{
      let best=-1e18;
      for(const m of movesList){const s=evalMove(st,m,mode);if(s>best){best=s;mv=m}}
    }
    const res=trySwap(st,rng,mv[0],mv[1],{bias:orderBias(st)});
    if(!res.ok)continue;
    st.movesLeft--;moves++;
    const out=drainGen(res.gen,ev=>{if(ev.kind==='cleared'&&ev.created)specials++});
    st.score+=out.score;st.obstaclesCleared+=out.obstacles;
    chains=Math.max(chains,out.maxChain);
    for(const d of feedCustomers(st,out.collected,rng,st.def.coinMult))coins+=d.coins;
    if(st.def.conveyor.length){
      conveyorShift(st);
      if(findMatches(st).length){
        const o2=drainGen(resolveGen(st,rng,{bias:orderBias(st),noCreate:true}));
        st.score+=o2.score;st.obstaclesCleared+=o2.obstacles;
        for(const d of feedCustomers(st,o2.collected,rng,st.def.coinMult))coins+=d.coins;
      }
    }
    tickPatience(st,4.2,rng); // 每步约4.2秒思考+动画
    st.elapsed+=4.2;
    checkEnd(st);
  }
  let stars=0;
  if(st.won){const unused=st.board.flat().filter(tl=>tl&&tl.sp).length;
    st.score+=st.movesLeft*40+unused*200;
    stars=1+(st.score>=st.def.stars[1]?1:0)+(st.score>=st.def.stars[2]?1:0);
    coins+=Math.round((12+stars*10+st.movesLeft)*(st.def.coinMult||1));}
  return{won:st.won,moves,score:st.score,served:st.served,hearts:st.hearts,chains,specials,coins,stars,
    goal:goalProgress(st)};
}
const levels=[1,5,10,20,30,40,50,60];
const PER=+(process.env.PER||25); // 每档25局 x 8档 = 每打法200局
for(const mode of(process.argv[2]?[process.argv[2]]:['random','greedy','serious'])){
  let totalWins=0,total=0;
  const rows=[];
  for(const lv of levels){
    let wins=0,movesSum=0,scoreSum=0,spSum=0,coinSum=0,starSum=0,winN=0;const N=PER;
    for(let i=0;i<N;i++){
      const r=playGame(lv,10000+lv*1000+i,mode);
      if(r.won){wins++;starSum+=r.stars;winN++}movesSum+=r.moves;scoreSum+=r.score;spSum+=r.specials;coinSum+=r.coins;
    }
    rows.push(`L${lv}:${Math.round(wins/N*100)}%`);
    totalWins+=wins;total+=N;
    rows[rows.length-1]+= `(步${(movesSum/N).toFixed(0)}/分${Math.round(scoreSum/N)}/特${(spSum/N).toFixed(1)}/币${Math.round(coinSum/N)}/星${winN?(starSum/winN).toFixed(1):'-'})`;
  }
  console.log(mode.padEnd(8),rows.join(' '),'| 总胜率',Math.round(totalWins/total*100)+'%');
}

// 路线三选一：认真打法各路线胜率/金币（L10/30/50 各50局）
for(const route of['orders','score','calm']){
  const rows=[];
  for(const lv of[10,30,50]){let w=0,c=0,mv=0;const N=50;
    for(let i=0;i<N;i++){const r=playGame(lv,30000+lv*1000+i,'serious',route);if(r.won)w++;c+=r.coins;mv+=r.moves}
    rows.push(`L${lv}:${Math.round(w/N*100)}%(步${(mv/N).toFixed(0)}/币${Math.round(c/N)})`)}
  console.log(('route-'+route).padEnd(14),rows.join(' '));
}
