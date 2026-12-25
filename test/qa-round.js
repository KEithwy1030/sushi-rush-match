#!/usr/bin/env node
// 本轮验收：390x844 陌生人盲测真拖拽打到 Rush Hour；全按钮全弹窗中英各一遍；
// 存档刷新/重置/坏档/双页签；分享二次确认防刷；bonusProp 不刷；0 报错截图留证
'use strict';
const fs=require('fs'),path=require('path');
const{spawn}=require('child_process');
const ROOT=path.join(__dirname,'..');
const SHOTS=path.join(ROOT,'test','shots');fs.mkdirSync(SHOTS,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results={checks:[],consoleErrors:[],failedRequests:[]};
function check(name,ok,extra){const line=name+':'+(ok?'OK':'FAIL')+(extra?'('+extra+')':'');console.log(line);results.checks.push(line);if(!ok)results.failed=true}

class Page{
  constructor(ws){this.ws=ws;this.msgId=0;this.pending=new Map();
    ws.onmessage=ev=>{const m=JSON.parse(ev.data);
      if(m.id&&this.pending.has(m.id)){this.pending.get(m.id).resolve(m.result||{});this.pending.delete(m.id)}
      if(m.method==='Runtime.exceptionThrown')results.consoleErrors.push(JSON.stringify(m.params.exceptionDetails).slice(0,300));
      if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')
        results.consoleErrors.push(m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,200));
      if(m.method==='Network.loadingFailed')results.failedRequests.push(m.params.errorText);};
  }
  send(method,params={}){return new Promise((resolve,reject)=>{
    const id=++this.msgId;this.pending.set(id,{resolve,reject});
    this.ws.send(JSON.stringify({id,method,params}));
    setTimeout(()=>{if(this.pending.has(id)){this.pending.delete(id);reject(new Error('CDP timeout '+method))}},30000);})}
  async evalJs(expr){
    const r=await this.send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw new Error('JS: '+JSON.stringify(r.exceptionDetails).slice(0,400));
    return r.result.value;}
  async shot(name){const r=await this.send('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(SHOTS,name),Buffer.from(r.data,'base64'));}
  async state(){return JSON.parse(await this.evalJs('JSON.stringify(window.gameState())'))}
  async waitIdle(timeout=25000){const t0=Date.now();
    while(Date.now()-t0<timeout){const s=await this.state();if(!s.busy)return s;await sleep(220)}
    throw new Error('waitIdle timeout');}
  async tap(x,y){ /* 真触摸 */
    await this.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await sleep(60);
    await this.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await sleep(420);}
  async clickEl(sel){
    const rect=JSON.parse(await this.evalJs(`JSON.stringify(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`));
    await this.tap(rect.x+rect.width/2,rect.y+rect.height/2);}
  async dragSwap(a,b){ /* 真触摸拖拽 */
    const s=await this.state();const r=s.boardRect,cell=r.w/8;
    const x1=r.x+(a[1]+0.5)*cell,y1=r.y+(a[0]+0.5)*cell;
    const x2=r.x+(b[1]+0.5)*cell,y2=r.y+(b[0]+0.5)*cell;
    await this.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x1,y:y1,id:1}]});
    for(let i=1;i<=6;i++){await this.send('Input.dispatchTouchEvent',
      {type:'touchMove',touchPoints:[{x:x1+(x2-x1)*i/6,y:y1+(y2-y1)*i/6,id:1}]});await sleep(45)}
    await this.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  async navigate(url){await this.send('Page.navigate',{url});await sleep(1700)}
}

async function openPage(url){
  const res=await fetch('http://127.0.0.1:9334/json/new?'+encodeURIComponent(url),{method:'PUT'});
  const t=await res.json();
  const ws=new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res2,rej)=>{ws.onopen=res2;ws.onerror=rej});
  const p=new Page(ws);p.targetId=t.id;
  await p.send('Page.enable');await p.send('Runtime.enable');await p.send('Network.enable');
  await p.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await p.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await sleep(1700);
  return p;
}

async function playUntil(page,cond,maxMoves){
  let guard=0;
  while(guard++<maxMoves){
    let s=await page.state();
    if(cond(s))return s;
    if(s.panelOpen)return s;
    const mv=JSON.parse(await page.evalJs('JSON.stringify(window.__sushi.bestMove())'));
    if(!mv)return s;
    await page.dragSwap(mv[0],mv[1]);
    s=await page.waitIdle();
    if(s.rush)await page.shot('qa-rush.png');
    if(cond(s))return s;
  }
  return page.state();
}

async function main(){
  const profile='/tmp/chrome-sushi-qa-'+Date.now();
  const chrome=spawn('/home/hatch/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome',
    ['--headless=new','--no-sandbox','--disable-gpu','--no-first-run','--no-proxy-server',
     '--remote-debugging-port=9334','--window-size=420,900','--user-data-dir='+profile,'about:blank'],
    {stdio:'ignore'});
  try{
    for(let i=0;i<40;i++){await sleep(500);
      try{const r=await fetch('http://127.0.0.1:9334/json/list');if(r.ok)break}catch(e){}}
    const url='file://'+path.join(ROOT,'index.html')+'?test=1';
    const page=await openPage(url);
    let s=await page.state();
    results.blindStart={level:s.level,lang:s.lang,cellPx:Math.round(s.cellPx),customers:s.customers.map(c=>c.cid)};
    check('默认中文',s.lang==='zh');
    check('同屏顾客去重',new Set(s.customers.map(c=>c.cid)).size===s.customers.length);
    const btnSizes=JSON.parse(await page.evalJs(
      `JSON.stringify([...document.querySelectorAll('#topbar .iconBtn,#topbar .pill')].map(el=>{const r=el.getBoundingClientRect();return el.id+':'+Math.round(r.width)+'x'+Math.round(r.height)}))`));
    results.topButtons=btnSizes;
    check('顶部按钮>=44px',btnSizes.every(x=>{const[w,h]=x.split(':')[1].split('x').map(Number);return h>=44&&(x.startsWith('coin')||w>=44)}),btnSizes.join(','));
    await page.shot('qa-01-first-zh.png');

    /* 陌生人盲测：真拖拽打到 Rush Hour（L1 内或 L2 内必现） */
    const t0=Date.now();
    s=await playUntil(page,st=>st.rushCount>=1||st.panelOpen,30);
    let rushAt=null;
    if(s.rushCount>=1)rushAt={level:s.level,movesUsed:s.movesUsed,elapsed:s.elapsed,wallSec:Math.round((Date.now()-t0)/1000)};
    if(!rushAt&&s.panelOpen){
      await sleep(1800);
      if(await page.evalJs(`!!document.getElementById('winNext')`)){await page.clickEl('#winNext');await sleep(600);
        check('路线三选一出现',await page.evalJs(`document.querySelectorAll('.routeCard').length===3`));
        await page.shot('qa-route-zh.png');
        check('开局助推四选一',await page.evalJs(`document.querySelectorAll('.boostBtn').length===4`));
        await page.clickEl('.boostBtn[data-boost="bomb"]');
        await page.clickEl('.routeCard[data-route="orders"]');await sleep(700);
        check('炸弹助推生效',await page.evalJs(`window.gameState().specials.some(x=>x.sp==='bomb')`));}
      else if(await page.evalJs(`!!document.getElementById('loseRetry')`))await page.clickEl('#loseRetry');
      await sleep(800);
      s=await playUntil(page,st=>st.rushCount>=1||st.panelOpen,30);
      if(s.rushCount>=1)rushAt={level:s.level,movesUsed:s.movesUsed,elapsed:s.elapsed,wallSec:Math.round((Date.now()-t0)/1000)};
    }
    results.rushAt=rushAt;
    check('盲测真拖拽打到RushHour',!!rushAt,JSON.stringify(rushAt));
    check('Rush在通关前触发',!!rushAt&&!(await page.state()).won||!!rushAt&&rushAt.movesUsed<20,JSON.stringify(rushAt));
    check('favicon存在',await page.evalJs(`!!document.querySelector('link[rel="icon"]')`));
    /* 聚焦顾客真点 */
    await page.clickEl('.cust');await sleep(300);
    check('聚焦顾客', (await page.state()).focusCid!==null);
    await page.clickEl('.cust.focus');await sleep(300);
    await page.shot('qa-02-after-rush.png');

    /* 打完当前关 -> 结算；庆祝期金币先入账 */
    s=await playUntil(page,st=>st.panelOpen,40);
    const coinsAtPanelWait=(await page.state()).coins;
    await sleep(2200);s=await page.state();
    results.levelEnd={won:s.won,level:s.level,coins:s.coins,panelOpen:s.panelOpen,coinsBeforePanel:coinsAtPanelWait};
    await page.shot('qa-03-settlement.png');
    if(s.won&&await page.evalJs(`!!document.getElementById('winDouble')`)){
      /* 分享防刷：复制后取消不发奖；二次确认（3秒后）才发 */
      const coinsBefore=s.coins;
      await page.clickEl('#winDouble');await sleep(700);
      const confirmOpen=await page.evalJs(`document.getElementById('shareConfirm').classList.contains('open')`);
      const nativeShared=!confirmOpen&&(await page.state()).coins>coinsBefore;
      if(confirmOpen){
        const btnDisabled=await page.evalJs(`document.getElementById('shareConfirmBtn').disabled`);
        check('分享确认按钮延迟防刷',btnDisabled===true);
        await page.shot('qa-04-share-confirm.png');
        await page.clickEl('#shareCancelBtn');await sleep(400);
        check('分享取消不发奖',(await page.state()).coins===coinsBefore);
        await page.clickEl('#winDouble');await sleep(3600);
        await page.clickEl('#shareConfirmBtn');await sleep(500);
        check('分享二次确认后发奖',(await page.state()).coins>coinsBefore,
          coinsBefore+'->'+(await page.state()).coins);
      }else check('分享原生成功发奖',nativeShared);
      /* 自愿重开一局再走下一关路线 */
      await page.clickEl('#winReplay');await sleep(900);
      const replayState=await page.state();
      check('自愿重开',!replayState.panelOpen&&replayState.movesUsed===0,'lv='+replayState.level);
      s=await playUntil(page,st=>st.panelOpen,40);await sleep(2200);
      if(await page.evalJs(`!!document.getElementById('winNext')`)){await page.clickEl('#winNext');await sleep(600);
        await page.clickEl('.routeCard[data-route="score"]');await sleep(700);}
      else if(await page.evalJs(`!!document.getElementById('loseRetry')`)){await page.clickEl('#loseRetry');await sleep(700);}
    }else if(await page.evalJs(`!!document.getElementById('loseRetry')`)){
      await page.clickEl('#loseRetry');await sleep(900);
    }

    /* 全按钮全弹窗（中文） */
    const clickLog=[];
    for(const[sel,name]of[['#decorBtn','decor'],['#custBtn','guests'],['#dailyBtn','daily'],
        ['#levelPill','levels'],['#menuBtn','menu']]){
      await page.clickEl(sel);
      const open=await page.evalJs(`document.getElementById('overlay').classList.contains('open')`);
      clickLog.push('zh-'+name+':'+(open?'open':'FAIL'));
      if(name==='decor'){await page.shot('qa-05-decor-zh.png');
        /* 点一件买得起的装修 + 一件锁定 */
        const coinsB=(await page.state()).coins;
        await page.evalJs(`document.querySelector('.decorItem.next').click()`);await sleep(500);
        clickLog.push('decor-buy:'+((await page.state()).coins<coinsB?'paid':'nochange'));}
      if(name==='daily'){await page.shot('qa-06-daily-zh.png');
        const canClaim=await page.evalJs(`!document.getElementById('claimSignin').disabled`);
        if(canClaim){await page.clickEl('#claimSignin');clickLog.push('signin:claimed')}}
      if(name==='levels'){
        const lockedDisabled=await page.evalJs(`[...document.querySelectorAll('.lvBtn.locked')].every(b=>b.disabled)`);
        clickLog.push('levels-locked-disabled:'+lockedDisabled);
        check('星星宝箱条存在',await page.evalJs(`!!document.getElementById('chestBtn')`));}
      if(name==='menu'){
        await page.clickEl('#menuSound');clickLog.push('menu-sound:ok');
        await page.clickEl('#menuSound');
        /* Esc 关闭 */
        await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
        await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
        await sleep(350);
        clickLog.push('esc-close:'+!(await page.evalJs(`document.getElementById('overlay').classList.contains('open')`)));
        continue;
      }
      /* 点遮罩关闭（decor/daily 除外用 X，交替覆盖） */
      if(name==='guests'){await page.tap(20,60);}
      else await page.clickEl('.closeX');
      await sleep(300);
      clickLog.push(name+'-closed:'+!(await page.evalJs(`document.getElementById('overlay').classList.contains('open')`)));
    }
    /* 道具三件真点 */
    const propsBefore=(await page.state()).props;
    await page.clickEl('#propShuffle');await page.waitIdle();
    await page.clickEl('#propTime');
    await page.clickEl('#propHammer');
    s=await page.state();const r=s.boardRect,cell=r.w/8;
    await page.tap(r.x+3.5*cell,r.y+3.5*cell);
    s=await page.waitIdle();
    results.props={before:propsBefore,after:s.props};
    clickLog.push('props-used:'+(s.props.shuffle<propsBefore.shuffle&&s.props.time<propsBefore.time&&s.props.hammer<propsBefore.hammer));
    results.clickLogZh=clickLog;

    /* 切英文全按钮再走一遍 */
    await page.clickEl('#langBtn');await sleep(500);
    s=await page.state();check('切英文',s.lang==='en');
    const clickLogEn=[];
    for(const[sel,name]of[['#decorBtn','decor'],['#custBtn','guests'],['#dailyBtn','daily'],
        ['#levelPill','levels'],['#menuBtn','menu']]){
      await page.clickEl(sel);
      const open=await page.evalJs(`document.getElementById('overlay').classList.contains('open')`);
      const txt=await page.evalJs(`document.getElementById('panel').innerText.slice(0,60).replace(/\\n/g,'/')`);
      clickLogEn.push('en-'+name+':'+(open?'open':'FAIL')+'['+txt+']');
      if(name==='guests')await page.shot('qa-07-guests-en.png');
      if(name==='menu')await page.shot('qa-08-menu-en.png');
      await page.clickEl('.closeX');await sleep(300);
    }
    results.clickLogEn=clickLogEn;
    await page.evalJs('window.__sushi.openRoute(6)');await sleep(500);
    check('英文路线三选一',await page.evalJs(`document.querySelectorAll('.routeCard').length===3&&document.getElementById('panel').innerText.includes('Order Route')`));
    await page.shot('qa-route-en.png');
    check('英文开局助推四选一',await page.evalJs(`document.querySelectorAll('.boostBtn').length===4`));
    await page.clickEl('.boostBtn[data-boost="moves"]');
    await page.clickEl('.routeCard[data-route="calm"]');await sleep(700);
    check('英文路线选定进关',(await page.state()).route==='calm'&&!(await page.state()).panelOpen);
    await page.shot('qa-09-board-en.png');

    /* 存档刷新保留（语言/金币/解锁） */
    const beforeReload=await page.state();
    await page.navigate(url);
    s=await page.state();
    check('刷新存档保留',s.lang==='en'&&s.coins===beforeReload.coins&&s.unlocked===beforeReload.unlocked,
      `lang=${s.lang} coins=${beforeReload.coins}->${s.coins} unlocked=${s.unlocked}`);

    /* bonusProp：墙饰全套后重开不刷，首次通关+1，重玩通关不+1 */
    await page.evalJs(`(()=>{const k='sushi-rush-match-save-v1';const sv=JSON.parse(localStorage.getItem(k));
      sv.decor=['wall:0','wall:1','wall:2','wall:3','wall:4','wall:5'];sv.unlocked=35;sv.coins=500;
      localStorage.setItem(k,JSON.stringify(sv))})()`);
    await page.navigate(url);
    const propSum=st=>st.props.hammer+st.props.shuffle+st.props.time;
    s=await page.state();const propBase=propSum(s);
    for(let i=0;i<3;i++){await page.evalJs("window.__sushi.startLevel(5,'orders')");await sleep(350)}
    check('bonusProp重开不刷',propSum(await page.state())===propBase);
    await page.evalJs('window.__sushi.startLevel(1)');await sleep(600);
    s=await playUntil(page,st=>st.panelOpen,40);await sleep(2200);
    const afterWin1=propSum(await page.state());
    check('bonusProp首次通关+1',s.won&&afterWin1===propBase+1,propBase+'->'+afterWin1+' won='+s.won);
    if(await page.evalJs(`!!document.getElementById('winReplay')`)){
      await page.clickEl('#winReplay');await sleep(700);
      s=await playUntil(page,st=>st.panelOpen,40);await sleep(2200);
      check('bonusProp重玩通关不刷',propSum(await page.state())===afterWin1);
      if(await page.evalJs(`!!document.getElementById('winLevels')`)){await page.clickEl('#winLevels');await sleep(400);
        await page.clickEl('.closeX');}
    }

    /* 双开页签同步防回滚 */
    const page2=await openPage(url);
    const coinsTab1=(await page.state()).coins;
    await page2.evalJs(`(()=>{const k='sushi-rush-match-save-v1';const sv=JSON.parse(localStorage.getItem(k));
      sv.coins+=77;sv.unlocked=Math.max(sv.unlocked,9);sv.rev=(sv.rev||0)+5;sv.updatedAt=Date.now()+1000;
      localStorage.setItem(k,JSON.stringify(sv))})()`);
    await sleep(900);
    s=await page.state();
    check('双页签同步',s.coins===coinsTab1+77&&s.unlocked>=9,`coins ${coinsTab1}->${s.coins} unlocked=${s.unlocked}`);
    /* 旧档回滚攻击：写入旧 rev/旧时间/低解锁 */
    await page2.evalJs(`(()=>{const k='sushi-rush-match-save-v1';
      localStorage.setItem(k,JSON.stringify({coins:99999,unlocked:1,rev:1,updatedAt:1,props:{hammer:99,shuffle:99,time:99}}))})()`);
    await sleep(900);
    s=await page.state();
    const stored=JSON.parse(await page.evalJs(`localStorage.getItem('sushi-rush-match-save-v1')`));
    check('旧档回滚被挡',s.unlocked>=9&&s.coins!==99999&&stored.unlocked>=9,
      `unlocked=${s.unlocked} coins=${s.coins} storedUnlocked=${stored.unlocked}`);
    await fetch('http://127.0.0.1:9334/json/close/'+page2.targetId);page2.ws.close();await sleep(600);

    /* 坏存档深合并防崩 */
    for(const bad of['{{{not json','{"coins":"x","props":null,"daily":{"type":99},"decor":"no","stars":[1,2],"signin":42}',
                      '{"props":{"hammer":"a","shuffle":2},"unlocked":9999,"lang":"fr"}','null','42']){
      await page.evalJs(`localStorage.setItem('sushi-rush-match-save-v1',${JSON.stringify(bad)})`);
      await page.navigate(url);
      s=await page.state();
      check('坏档不崩:'+bad.slice(0,24),!!s&&s.level>=1&&typeof s.coins==='number'&&s.unlocked<=61,
        `coins=${s.coins} unlocked=${s.unlocked} lang=${s.lang}`);
    }
    await page.shot('qa-10-badsave-recovered.png');

    /* 重置：取消保留，确认清零 */
    await page.clickEl('#menuBtn');await page.clickEl('#menuReset');await sleep(400);
    const cancelBtn=await page.evalJs(`[...document.querySelectorAll('#panel .bigBtn')].findIndex(b=>b.textContent.includes('取消')||b.textContent.includes('Cancel'))`);
    await page.evalJs(`document.querySelectorAll('#panel .bigBtn')[${cancelBtn}].click()`);await sleep(400);
    await page.clickEl('#menuBtn');await page.clickEl('#menuReset');await sleep(400);
    await page.clickEl('#resetYes');await sleep(800);
    s=await page.state();
    check('重置存档',s.level===1&&s.unlocked===1&&s.coins===40,`level=${s.level} coins=${s.coins}`);

    /* 后期关卡画面 + 顾客去重抽样 */
    let dupFound=false;
    for(const lv of[1,6,15,30,35,45,60]){
      await page.evalJs(`window.__sushi.startLevel(${lv},'calm')`);await sleep(450);
      if(lv===35){await page.shot('qa-12-level35.png');
        const overflow=await page.evalJs(`(()=>{const sc=document.getElementById('sceneWrap').getBoundingClientRect();
          return [...document.querySelectorAll('.bubble')].map(b=>{const r=b.getBoundingClientRect();
            return Math.round(r.left-sc.left)+','+Math.round(sc.right-r.right)}).join(' ')})()`);
        results.bubbleMargins=overflow;
        check('L35三气泡不溢出',overflow.split(' ').every(p=>p.split(',').every(v=>+v>=-1)),overflow);}
      const st=await page.state();
      if(new Set(st.customers.map(c=>c.cid)).size!==st.customers.length)dupFound=true;
      if(lv===45)await page.shot('qa-11-level45.png');
    }
    check('各关同屏顾客去重',!dupFound);

    results.consoleErrors=[...new Set(results.consoleErrors)];
    results.failedRequests=[...new Set(results.failedRequests)];
    check('0控制台报错',results.consoleErrors.length===0,results.consoleErrors.join(' | ').slice(0,200));
    console.log(JSON.stringify(results,null,1));
    if(results.failed)process.exitCode=2;
  }finally{chrome.kill()}
}
main().catch(e=>{console.error('FAIL',e.message);console.log(JSON.stringify(results,null,1));process.exit(1)});
