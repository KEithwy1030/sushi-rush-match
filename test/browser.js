#!/usr/bin/env node
// 真浏览器真人路径：390x844 真拖拽交换 -> 订单完成 -> 特殊寿司 -> 结算；全按钮真点；0 报错
'use strict';
const fs=require('fs'),path=require('path');
const{spawn}=require('child_process');
const ROOT=path.join(__dirname,'..');
const SHOTS=path.join(ROOT,'test','shots');fs.mkdirSync(SHOTS,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ws,msgId=0;const pending=new Map(),consoleErrors=[],failedRequests=[];
function send(method,params={}){return new Promise((resolve,reject)=>{
  const id=++msgId;pending.set(id,{resolve,reject});
  ws.send(JSON.stringify({id,method,params}));
  setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error('CDP timeout '+method))}},30000);})}
async function evalJs(expr){
  const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw new Error('JS: '+JSON.stringify(r.exceptionDetails).slice(0,400));
  return r.result.value;}
async function shot(name){const r=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(SHOTS,name),Buffer.from(r.data,'base64'));}
async function state(){return JSON.parse(await evalJs('JSON.stringify(window.gameState())'))}
async function waitIdle(timeout=20000){
  const t0=Date.now();
  while(Date.now()-t0<timeout){const s=await state();if(!s.busy)return s;await sleep(250)}
  throw new Error('waitIdle timeout');}
async function dragSwap(a,b){
  const s=await state();const r=s.boardRect,cell=r.w/8;
  const x1=r.x+(a[1]+0.5)*cell,y1=r.y+(a[0]+0.5)*cell;
  const x2=r.x+(b[1]+0.5)*cell,y2=r.y+(b[0]+0.5)*cell;
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:x1,y:y1,button:'left',clickCount:1});
  for(let i=1;i<=5;i++)await send('Input.dispatchMouseEvent',
    {type:'mouseMoved',x:x1+(x2-x1)*i/5,y:y1+(y2-y1)*i/5,button:'left'});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x2,y:y2,button:'left',clickCount:1});
}
async function clickEl(sel){
  const rect=JSON.parse(await evalJs(`JSON.stringify(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`));
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
  await sleep(450);
}
async function main(){
  const chrome=spawn('/home/hatch/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome',['--headless=new','--no-sandbox','--disable-gpu',
    '--no-first-run','--no-proxy-server','--remote-debugging-port=9333','--window-size=420,900',
    '--user-data-dir=/tmp/chrome-sushi-test','about:blank'],{stdio:'ignore'});
  const results={};
  try{
    let targets=null;
    for(let i=0;i<40;i++){await sleep(500);
      try{const res=await fetch('http://127.0.0.1:9333/json/list');targets=await res.json();break}catch(e){}}
    if(!targets)throw new Error('chrome not up');
    const page=targets.find(t=>t.type==='page');
    ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
    ws.onmessage=ev=>{const m=JSON.parse(ev.data);
      if(m.id&&pending.has(m.id)){pending.get(m.id).resolve(m.result||{});pending.delete(m.id)}
      if(m.method==='Runtime.exceptionThrown')consoleErrors.push(JSON.stringify(m.params.exceptionDetails).slice(0,300));
      if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')
        consoleErrors.push(m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,200));
      if(m.method==='Network.loadingFailed')failedRequests.push(m.params.errorText);};
    await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const url='file://'+path.join(ROOT,'index.html')+'?seed=42&test=1';
    await send('Page.navigate',{url});
    await sleep(1800);
    let s=await state();
    results.initial={level:s.level,cellPx:Math.round(s.cellPx),customers:s.customers.length,moves:s.movesLeft};
    await shot('01-mobile-first.png');
    // 第一消：预置提示局面真拖拽
    await dragSwap([5,4],[6,4]);
    s=await waitIdle();
    results.firstMove={score:s.score,served:s.served,movesUsed:s.movesUsed,specials:s.specials.length};
    await shot('02-after-first-swap.png');
    // 继续用最优步真拖拽，直到特殊寿司出现且打完本关
    let guard=0,specialAtMove=null;
    while(guard++<40){
      s=await state();
      if(s.over||s.panelOpen)break;
      if(s.specialsMade>0&&specialAtMove===null)specialAtMove=s.movesUsed;
      const mv=JSON.parse(await evalJs('JSON.stringify(window.__sushi.bestMove())'));
      if(!mv)break;
      await dragSwap(mv[0],mv[1]);
      s=await waitIdle();
      if(guard===3)await shot('03-midgame.png');
    }
    await sleep(2200);
    s=await state();
    results.levelEnd={over:s.over,won:s.won,score:s.score,served:s.served,movesUsed:s.movesUsed,
      specialsMade:s.specialsMade,specialAtMove,panelOpen:s.panelOpen,coins:s.coins};
    await shot('04-settlement.png');
    // 结算面板按钮：下一关或重玩
    const hasNext=await evalJs(`!!document.getElementById('winNext')`);
    if(hasNext){await clickEl('#winNext');}
    else if(await evalJs(`!!document.getElementById('loseRetry')`)){await clickEl('#loseRetry');}
    await sleep(900);s=await state();
    results.afterSettlement={level:s.level,panelOpen:s.panelOpen};
    // 全按钮真点：装修/图鉴/每日/关卡/菜单/道具
    const clicks=[];
    for(const[sel,name]of[['#decorBtn','decor'],['#custBtn','guests'],['#dailyBtn','daily'],
        ['#levelPill','levels'],['#menuBtn','menu']]){
      await clickEl(sel);
      const open=await evalJs(`document.getElementById('overlay').classList.contains('open')`);
      clicks.push(name+':'+(open?'open':'FAIL'));
      if(name==='decor')await shot('05-decor.png');
      if(name==='guests')await shot('06-guests.png');
      if(name==='daily')await shot('07-daily.png');
      await clickEl('.closeX');
    }
    // 道具：洗牌 + 加时 + 锤子武装后点棋盘
    const propsBefore=(await state()).props;
    await clickEl('#propShuffle');await waitIdle();
    await clickEl('#propTime');
    await clickEl('#propHammer');
    s=await state();const r=s.boardRect,cell=r.w/8;
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:r.x+3.5*cell,y:r.y+3.5*cell,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:r.x+3.5*cell,y:r.y+3.5*cell,button:'left',clickCount:1});
    s=await waitIdle();
    results.props={before:propsBefore,after:s.props};
    clicks.push('props:done');
    // 语言切换 + 存档保留
    const coinsBefore=s.coins;
    await clickEl('#langBtn');await sleep(400);
    s=await state();
    results.langSwitch={lang:s.lang,coinsKept:s.coins===coinsBefore,level:s.level};
    await shot('08-english.png');
    await clickEl('#langBtn');
    // 静音切换
    await clickEl('#soundBtn');await clickEl('#soundBtn');
    results.buttonClicks=clicks;
    // 桌面横屏
    await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:'file://'+path.join(ROOT,'index.html')+'?lang=en&test=1'});
    await sleep(1600);
    s=await state();
    results.desktopEn={lang:s.lang,cellPx:Math.round(s.cellPx),level:s.level};
    await shot('09-desktop-en.png');
    // 后期关卡画面（冰冻/污渍/传送带/姜块）
    await evalJs('window.__sushi.startLevel(45)');
    await sleep(1200);
    await shot('10-level45.png');
    results.level45=await state().then(x=>({level:x.level,goal:x.goal}));
    results.consoleErrors=consoleErrors;
    results.failedRequests=failedRequests;
    console.log(JSON.stringify(results,null,1));
  }finally{chrome.kill()}
}
main().catch(e=>{console.error('FAIL',e.message);console.log('consoleErrors',consoleErrors);process.exit(1)});
