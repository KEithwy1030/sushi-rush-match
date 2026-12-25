// tuning harness: PER env, optional candidate levelDef via /tmp/candidate.js
const fs=require('fs');const html=fs.readFileSync(__dirname+'/../index.html','utf8');
eval(html.split('/*LOGIC_START*/')[1].split('/*LOGIC_END*/')[0]);
if(fs.existsSync('/tmp/candidate.js'))eval(fs.readFileSync('/tmp/candidate.js','utf8'));
const PRESET="04134201/20300213/33102020/04423440/01233001/20404020/03023440/01404302".split('/');
function evalMove(st,mv,mode){const sim=cloneState(st);const res=trySwap(sim,mulberry32(777),mv[0],mv[1],{bias:orderBias(st)});if(!res.ok)return -1e9;let created=0;const out=drainGen(res.gen,ev=>{if(ev.kind==='cleared'&&ev.created)created++});
 if(mode==='greedy'){let n=0;for(const t in out.collected)n+=out.collected[t];return n*10+out.score/200}
 const want={};for(const cu of st.customers)for(const tp in cu.wants)if((cu.got[tp]||0)<cu.wants[tp])want[tp]=(want[tp]||0)+1;
 let s=out.score/50+out.maxChain*30+created*110+out.obstacles*26+(res.combo?180:0);
 for(const tp in out.collected)s+=out.collected[tp]*(want[tp]?15:3);
 if(st.def.goal==='clear')s+=out.obstacles*40;if(st.def.goal==='score')s+=out.score/40;return s}
function playGame(level,seed,mode){const rng=mulberry32(seed);const st=newLevelState(level,rng,level===1?PRESET:null);let moves=0,guard=0;
 while(!st.over&&moves<80&&guard++<400){const ml=possibleMoves(st);if(!ml.length){shuffleBoard(st,rng);continue}let mv;
  if(mode==='random')mv=ml[Math.floor(rng()*ml.length)];else{let best=-1e18;for(const m of ml){const s=evalMove(st,m,mode);if(s>best){best=s;mv=m}}}
  const res=trySwap(st,rng,mv[0],mv[1],{bias:orderBias(st)});if(!res.ok)continue;st.movesLeft--;moves++;
  const out=drainGen(res.gen);st.score+=out.score;st.obstaclesCleared+=out.obstacles;feedCustomers(st,out.collected,rng,1);
  if(st.def.conveyor.length){conveyorShift(st);if(findMatches(st).length){const o2=drainGen(resolveGen(st,rng,{bias:orderBias(st)}));st.score+=o2.score;st.obstaclesCleared+=o2.obstacles;feedCustomers(st,o2.collected,rng,1)}}
  tickPatience(st,4.2,rng);st.elapsed+=4.2;checkEnd(st)}
 return{won:st.won,moves,score:st.score,served:st.served,hearts:st.hearts}}
const levels=(process.env.LEVELS||'1,5,10,20,30,40,50,60').split(',').map(Number);
const PER=+(process.env.PER||50);
for(const mode of(process.env.MODES||'random,serious').split(',')){let tw=0,tt=0;const rows=[];
 for(const lv of levels){let w=0,ms=0;for(let i=0;i<PER;i++){const r=playGame(lv,10000+lv*1000+i,mode);if(r.won)w++;ms+=r.moves}
  rows.push(`L${lv}:${Math.round(w/PER*100)}%(${(ms/PER).toFixed(0)}步)`);tw+=w;tt+=PER}
 console.log(mode.padEnd(8),rows.join(' '),'| 总',Math.round(tw/tt*100)+'%')}
