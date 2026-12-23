const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8'),code=fs.readFileSync('game.js','utf8');
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})});
async function test(coin){
 const el={};for(let [,id] of html.matchAll(/id="([^"]+)"/g))el[id]={style:{},append(){},value:0,checked:true,getContext:()=>ctx,clientWidth:300,clientHeight:160};
 let now=Date.now(),data;
 if(process.env.WG_DATA){
  const read=name=>JSON.parse(fs.readFileSync(process.env.WG_DATA+'/'+name));
  data={products:read('wgp'),trades:read(coin+'-USD-trades'),candles:read(coin+'-USD-candles')};
  now=Date.parse(data.trades[0].time)+500;
 }
 const box=vm.createContext({document:{getElementById:id=>el[id],createElement:()=>({})},window:{addEventListener(){}},devicePixelRatio:1,URLSearchParams,AbortSignal,location:{search:'?coin='+coin},Date:class extends Date{static now(){return now}},setTimeout(){},setInterval(){},WebSocket:class{},fetch:async url=>{
  if(!data)return new Promise(()=>{});
  let file=url.split('/').at(-1).split('?')[0];
  assert(file==='products'||url.includes('/'+coin+'-USD/'));return {ok:true,json:async()=>data[file]};
 }});
 const run=s=>vm.runInContext(s,box);run(code);await new Promise(r=>setImmediate(r));
 if(!data)run('synced=true;quote={time:Date.now(),p:50,id:1};price=50;opening=49;dateKey=dayKey(Date.now());tape=Array(490).fill(quote)');
 run('update()');
 const count=data?data.trades.filter(t=>Date.parse(t.time)>now-300000).length:490;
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
 run('reset();manual(1);$("play").onclick();$("watch").checked=false;for(let j=0;j<20;j++){if(dir<0)manual(1);price=entry*1.0025;watch()}render()');
 assert(run('rows.length===20&&over&&!active&&!units&&Math.abs(cap-10.5)<1e-8'));
 run('reset();$("watch").checked=true;$("fee").value=0.1;manual(1);$("play").onclick();manual(-1)');
 assert(run('units===0&&Math.abs(cap+fees-10)<1e-8&&fees>0'));
 now+=31000;run('update()');assert(run('paused&&!active'));
 console.log(coin,count,'trades: checks passed');
}
(async()=>{for(let coin of ['SOL','DOGE'])await test(coin)})()
