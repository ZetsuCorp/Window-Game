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
 if(!data)run('synced=true;lastSuccess=Date.now();coverage=-Infinity;quote={time:feedNow(),p:50,id:1};price=50;opening=49;dateKey=dayKey(feedNow());tape=Array(490).fill(quote)');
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
   now+=2000;run('update()');assert(run('active'));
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
 run('elapsed=80;price=entry*.9975;watch();render()');
 assert(run('cap===10&&rows.length===0&&units>0&&elapsed===80'));
 run('price=entry*.999;block.n=block.size-1;watch()');assert.equal(run('dir'),1);
 run('block.n++;watch()');assert(run('dir===-1&&!units&&Math.abs(cap-9.99)<1e-8&&elapsed===80'));
 if(!data)assert.equal(run('block.size'),24);
 run('price=entry*.999;watch();render()');assert.equal(el.float.textContent,'$0.0000');
 // A 3% swap sells at the observed price and the next buy uses all proceeds.
 run('reset();manual(1);$("play").onclick();price=entry*1.03;watch()');
 assert(run("Math.abs(cap-10.3)<1e-9 && journal[1].fill_usd===price && Math.abs(journal[1].above_target_usd-.275)<1e-9"));
 run('if(dir<0)manual(1)');
 assert(run('stake===cap&&stake>10'));
 // A partial interval waits until five minutes. The switch preserves clock and losses.
 run('reset();manual(1);$("play").onclick();elapsed=299;price=entry*.98;block.n=2;watch()');
 assert(run('dir===1&&block.size===25'));
 run('elapsed=300;watch()');
 assert(run('dir===-1&&elapsed===300&&reviewAt===600&&Math.abs(cap-9.8)<1e-9&&switches===1'));
 assert(run('Math.abs(journal.at(-1).goal_remaining-.7)<1e-9'));
 run('price=entry*.996;watch();price=entry*1.01;watch()');
 assert(run('Math.abs(rows[0].net+.102)<1e-9 && Math.abs(cap-9.898)<1e-9'));
 run('reset();manual(1);$("play").onclick();elapsed=300;price=entry*1.001;block.n=1;watch()');
 assert(run('dir===1&&switches===0&&reviewAt===600&&block.n===0'));
 run('reset();manual(1);$("play").onclick();$("watch").checked=false;for(let j=0;j<20;j++){if(dir<0)manual(1);price=entry*1.0025;watch()}render()');
 assert(run('rows.length===20&&over&&!active&&!units&&Math.abs(cap-10*1.0025**20)<1e-8'));
 assert.equal(run("journal.filter(e=>e.event==='Target').length"),20);
 assert(run("reportHTML().includes('20 / 20 closed') && reportCSV().includes('interval_size')"));
 assert(run('over&&rows.length===20&&Math.abs(cap-10*1.0025**20)<1e-8'));
 run('reset();$("watch").checked=true;$("fee").value=0.1;manual(1);$("play").onclick();manual(-1)');
 assert(run('units===0&&Math.abs(cap+fees-10)<1e-8&&fees>0'));
 assert(run("journal.length===2 && Math.abs(journal[1].sale_net+fees)<1e-8"));
 assert(run("reportCSV().includes('Snapshot') && active && rows.length===0"));
 now+=31000;run('update()');assert(run('paused&&!active'));
 console.log('Window mechanics passed');
}
(async()=>{await test(null);if(process.env.WG_DATA){await test('p');await test('r');await test('')}})()
