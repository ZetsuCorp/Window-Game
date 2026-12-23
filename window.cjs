const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8'),code=fs.readFileSync('game.js','utf8');
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})});
async function test(prefix){
 const el={};for(let [,id] of html.matchAll(/id="([^"]+)"/g))el[id]={style:{},append(){},value:0,checked:true,getContext:()=>ctx,clientWidth:300,clientHeight:160};
 const read=name=>JSON.parse(fs.readFileSync(prefix+name));
 const data=prefix===null?null:{pools:read('pools'),trades:read('trades'),minute:read('minute')};
 const address=data?data.pools.data[0].relationships.base_token.data.id.slice(7):'';
 let now=data?Date.parse(data.trades.data[0].attributes.block_timestamp)+40000:Date.now();
 const box=vm.createContext({document:{getElementById:id=>el[id],createElement:()=>({})},window:{addEventListener(){}},devicePixelRatio:1,URLSearchParams,AbortSignal,location:{search:'?mint='+address},Date:class extends Date{static now(){return now}},setTimeout(){},setInterval(){},WebSocket:class{},fetch:async url=>{
  if(!data)return new Promise(()=>{});
  let file=url.split('/').at(-1).split('?')[0];
  assert(url.includes('/solana/'));return {ok:true,json:async()=>data[file]};
 }});
 const run=s=>vm.runInContext(s,box);run(code);await new Promise(r=>setImmediate(r));
 if(!data)run('synced=true;lastSuccess=Date.now();coverage=-Infinity;quote={time:feedNow(),p:50,id:1};price=50;opening=49;dateKey=dayKey(feedNow());tape=Array(490).fill({...quote,flow:0})');
 run('update()');
 if(data){
  const count=data.trades.data.filter(x=>{const t=Date.parse(x.attributes.block_timestamp);return t>now-360000&&t<=now-60000}).length;
  assert.equal(run('tape.length'),count);
  assert(run('opening>0&&!active&&price>0&&mint===document.getElementById("coin").value'));
  assert.equal(run('ready()'),prefix==='p');
  const total=run('seq');
  await run('nextPoll=0;poll()');assert.equal(run('seq'),total);
  if(prefix==='p'){
   el.play.onclick();assert(run('active'));
   for(let j=0;j<20;j++){now+=1000;run('update()');assert(run('active'))}
   assert(run('tape.some(q=>q.flow>0)&&tape.some(q=>q.flow<0)'));
   console.log(run("journal.map(x=>x.event).join(' ')"));
   run('stopForGap()');assert(run('paused'));
  }
  console.log(run('venue'),count,'swaps,',el.status.textContent,el.note.textContent);
  return
 }
 const count=490;
  assert.equal(run('tape.length'),count);
 assert(run('ready()&&!active&&!position&&cap===10&&units===0'));
 el.sell.onclick();el.play.onclick();
 assert(run('active&&dir===-1&&!units'));
 assert.equal(run('block.size'),Math.max(1,Math.round(count/20)));
 const swap=(p,flow)=>run('accept({p:'+p+',flow:'+flow+',time:feedNow(),id:quote.id+1})');
 // New lows are observations, not entries. A weak buy cannot offset sell pressure.
 swap(49.7,-100);swap(49.4,-100);swap(49.41,1);
 assert(run("capturing&&!units&&low===49.4&&dir===-1"));
 swap(49.2,-50);swap(49.8,500);
 assert(run("units>0&&entry===49.8&&rows.length===0&&switches===1"));
 swap(50.2,100);swap(51,100);swap(52,100);
 assert(run("riding&&high===52&&units>0&&!rows.length"));
 swap(51.99,-1);assert(run("riding&&units>0"));
 swap(51.5,-2000);
 assert(run("rows.length===1&&Math.abs(cap-10*51.5/49.8)<1e-9&&dir===-1&&!units"));
 assert(run("journal.find(e=>e.event==='SELL').fill_usd===51.5&&reportCSV().includes('velocity_change')"));
 swap(52,100);assert(run("!units&&!capturing"));
 // A late reversal below the threshold must report the loss.
 run('reset();manual(1);$("play").onclick()');swap(53,3000);swap(51,-7000);
 assert(run("rows[0].net<0&&dir===-1&&journal.find(e=>e.event==='SELL').above_target_usd===0"));
 // Small dip, rebound and downturn all remain below the 0.25% movement goal.
 run('reset();tape=Array(490).fill({...quote,flow:0});$("play").onclick()');
 const base=run('price');
 now+=6000;swap(base*.999,-10);
 assert(run('capturing&&!units&&elapsed===0&&waiting===6'));
 now+=1000;swap(base*.9995,100);
 assert(run('riding&&elapsed===0&&waiting===7&&units>0'));
 now+=2000;swap(base,100);
 now+=3000;swap(base*.9992,-500);
 assert(run('rows.length===1&&rows[0].net<0&&rows[0].t===5&&total===12&&!units'));
 assert(run("journal.find(e=>e.event==='SELL').peak_to_sale_s===3"));
 assert(run("journal.find(e=>e.event==='SELL').peak_net_usd>0"));
 run('reset();manual(1);$("play").onclick();elapsed=299');swap(base,200);
 assert(run("dir===1"));run('elapsed=300');swap(base*1.001,5000);
 assert(run("dir===1&&reviewAt===600&&elapsed===300"));
 swap(base*.99,-10000);assert(run("rows.length===1&&!units&&rows[0].t===300"));
 // Missing pressure cannot confirm a turn.
 run('reset();tape=Array(490).fill({...quote,flow:0});manual(-1);$("play").onclick()');
 swap(48,0);swap(49,0);assert(run('capturing&&!units'));
 run('block.n=block.size;watch()');assert.equal(run('block.size'),24);
 run('price=quote.p');
 run('reset();$("watch").checked=false;$("play").onclick()');
 for(let j=0;j<20;j++){
  el.buy.onclick();assert(run('units>0&&riding'));
  swap(run('entry*1.0025'),100);
  assert(run('units>0'));el.sell.onclick();
 }
 assert(run('rows.length===20&&over&&!active&&!units&&Math.abs(cap-10*1.0025**20)<1e-8'));
 assert.equal(run("journal.filter(e=>e.event==='SELL').length"),20);
 assert(run("reportHTML().includes('20 / 20 closed') && reportCSV().includes('interval_size')"));
 assert(run('over&&rows.length===20&&Math.abs(cap-10*1.0025**20)<1e-8'));
 run('reset();$("watch").checked=true;$("fee").value=0.1;manual(1);$("play").onclick();manual(-1)');
 assert(run('units===0&&Math.abs(cap+fees-10)<1e-8&&fees>0'));
 assert(run("journal.length===3 && Math.abs(journal[1].sale_net+fees)<1e-8"));
 assert(run("reportCSV().includes('Snapshot') && active && rows.length===1"));
 now+=31000;run('update()');assert(run('paused&&!active'));
 console.log('Window mechanics passed');
}
(async()=>{await test(null);if(process.env.WG_DATA){await test('p');await test('r');await test('')}})()
