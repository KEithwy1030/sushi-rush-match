const fs=require('fs');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const logic=html.split('/*LOGIC_START*/')[1].split('/*LOGIC_END*/')[0];
eval(logic);

function boardStr(st){return st.board.map(r=>r.map(t=>t.t).join('')).join('/')}
function tryBoard(seed){
  const rng=mulberry32(seed);
  const def=levelDef(1);
  // bias salmon-rich board, no initial matches
  let parts;
  for(let attempt=0;attempt<200;attempt++){
    parts=genBoard(rng,def,{t:0,p:0.14});
    const st={def,board:parts.board,ice:parts.ice,stain:parts.stain};
    if(findMatches(st).length)continue;
    const moves=possibleMoves(st);
    for(const mv of moves){
      const sim=cloneState(st);
      const r2=mulberry32(seed*7+1);
      const res=trySwap(sim,r2,mv[0],mv[1],{bias:{t:0,p:0.16}});
      if(!res.ok)continue;
      const out=drainGen(res.gen);
      const salmon=out.collected[0]||0;
      if(out.maxChain>=2&&salmon>=5){
        // after: a 4-match move exists?
        const moves2=possibleMoves(sim);
        let four=null;
        for(const mv2 of moves2){
          const sim2=cloneState(sim);
          const rr=trySwap(sim2,mulberry32(99),mv2[0],mv2[1],{});
          if(!rr.ok)continue;
          let created=null;
          drainGen(rr.gen,ev=>{if(ev.kind==='cleared'&&ev.created)created=ev.created});
          if(created){four={mv:mv2,kind:created.kind};break}
        }
        if(four)return{seed,board:boardStr(st),firstMove:mv,chain:out.maxChain,salmon,four};
      }
    }
  }
  return null;
}
for(let seed=1;seed<4000;seed++){
  const r=tryBoard(seed);
  if(r){console.log(JSON.stringify(r,null,1));break}
}
