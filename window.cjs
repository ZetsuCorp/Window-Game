const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8'),code=fs.readFileSync('game.js','utf8');
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})});
async function test(prefix){
 const el={};for(let [,id] of html.matchAll(/id="([^"]+)"/g))el[id]={style:{},append(){},value:0,checked:true,getContext:()=>ctx,clientWidth:300,clientHeight:160};
 const read=name=>JSON.parse(fs.readFileSync(prefix+name));
 const data=prefix===null||prefix==='collector'?null:{pools:read('pools'),trades:read('trades'),minute:read('minute')};
 const address=data?data.pools.data[0].relationships.base_token.data.id.slice(7):'';
 let now=data?Date.parse(data.trades.data[0].attributes.block_timestamp)+40000:Date.now();
 const box=vm.createContext({document:{getElementById:id=>el[id],createElement:()=>({})},window:{addEventListener(){}},devicePixelRatio:1,URLSearchParams,AbortSignal,location:{search:'?mint='+address},Date:class extends Date{static now(){return now}},setTimeout(){},setInterval(){},WebSocket:class{},fetch:async url=>{
  if(!data)return new Promise(()=>{});
  let file=url.split('/').at(-1).split('?')[0];
  assert(url.includes('/solana/'));return {ok:true,json:async()=>data[file]};
 }});
 const run=s=>vm.runInContext(s,box);run(code);await new Promise(r=>setImmediate(r));
 if(prefix==='collector'){
  now=Date.parse('2026-12-23T17:30:00Z');
  const origin=now-60000;
  const row=(id,t)=>({id:String(id),attributes:{block_timestamp:new Date(origin+t).toISOString(),from_token_address:'',price_from_in_usd:1,volume_in_usd:1}});
  function send(data){box.batch=data;run('ingest(batch)')}
  const page=(i)=>Array.from({length:300},(_,j)=>row(i*300+j,i*10000-j*10));
  run('opening=1;dateKey=dayKey(feedNow());update()');
  send(page(0));
  const start=run('coverage');
  assert.equal(run('tape.length'),300);
  send(page(0));assert.equal(run('seq'),300);
  // Tail 0 is missing, but other IDs still overlap.
  send([row('next',100),...page(0).slice(1)]);
  assert(run('coverage===quote.time-2990&&!partialHistory()'));
  now+=10000;send(page(1));
  assert(run('partialHistory()&&tape.length===601'));
  const seq=run('seq');
  send([page(1).at(-1),row('late',4000),row('next',100)]);
  assert(run('!partialHistory()&&tape.length===602&&quote.key==="300"'));
  assert.equal(run('seq'),seq);
  for(let i=2;i<=30;i++){
   now+=10000;send(page(i));run('update()');
   assert.equal(run('coverage'),start);
   if(i<30)assert(!run('ready()'))
  }
  assert(run('ready()&&partialHistory()&&tape.length===9002&&!active'));
  assert.equal(el.play.disabled,false);
  el.play.onclick();assert(run('active'));
  now+=10000;send(page(31));run('update()');
  assert(run('active&&roundSwaps===300&&tape.length===9000'));
  send(page(30));assert(run('roundSwaps===300&&tape.length===9000'));
  assert(run('segments.reduce((sum,x)=>sum+x.ids.size,0)===9000'));
  console.log('Collector passed: 31 disjoint pages, deduplication, late backfill, Play and active round');
  return
 }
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
 // Check every answer vector independently of market inputs.
 let resets=0;
 for(let mask=0;mask<32;mask++){
  const answers=[1,2,4,8,16].map(bit=>!!(mask&bit));
  const result=run('scoreVotes(...'+JSON.stringify(answers)+')');
  const votes=Number(answers[0])+Number(answers[1])+Number(answers[2])+Number(!answers[3])+Number(!answers[4]);
  assert.equal(result.score,votes*20);
  assert.equal(result.action,votes>=3?'RESET':'RIDE');
  assert.deepEqual(Array.from(result.points),answers.map((x,i)=>x===(i<3)?20:0));
  if(result.action==='RESET')resets++;
 }
 assert.equal(resets,16);console.log('32 combinations passed');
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
 // Two negative completion votes plus the goal trigger exactly one reset.
 swap(49.81,100);
 assert(run("riding&&lastVote.score===40&&rows.length===0"));
 swap(50.2,100);
 assert(run("rows.length===1&&Math.abs(cap-10*50.2/49.8)<1e-9&&dir===-1&&!units"));
 assert(run("journal.find(e=>e.event==='SELL').score_pct===60&&reportCSV().includes('velocity_complete_pct')"));
 assert(run("reportHTML().includes('Watcher votes')&&reportHTML().includes('RESET')"));
 el.buy.onclick();assert(run('stake===cap&&cap>10'));
 // Distance contributes the third vote even if there is no volume signal.
 swap(49.9,0);assert(run("rows.length===2&&journal.at(-2).distance_pct===20&&!units"));
 // Twenty observed swaps must never substitute for twenty completed rounds.
 run('reset();tape=Array(490).fill({...quote,flow:0});manual(1);$("play").onclick()');
 for(let i=0;i<25;i++)swap(49.9,0);
 assert(run('rideTrades===25&&lastVote.score===40&&rows.length===0'));
 swap(50.5,100);assert(run('rows.length===1&&!units'));
 for(let i=1;i<20;i++){
  el.buy.onclick();swap(run('entry*1.003'),100);
 }
 assert(run('over&&!active&&!units&&rows.length===20'));
 assert(run('journal.at(-1).completed_rounds===19&&journal.at(-1).score_pct===60'));
 assert(run("journal.at(-1).time_complete_answer==='NO'&&journal.at(-1).velocity_complete_pct===20"));
 assert(run("journal.filter(e=>e.event==='SELL').length===20"));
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
 // A feed pause must survive stale data, auto-resume, and evaluate the first
 // eligible swap, even if it immediately closes the open position.
 run('reset();$("watch").checked=true;$("play").onclick()');
 for(let i=0;i<14;i++){
  el.buy.onclick();swap(run('entry*1.003'),100)
 }
 el.buy.onclick();
 const buyPrice=run('entry'),balance=run('cap');
 assert(run('rows.length===14&&units>0'));
 now+=31000;run('update()');
 assert(run('recovering&&paused&&!active'));
 swap(buyPrice*.95,-100);assert(run('recovering&&rows.length===14'));
 run('lastSuccess=Date.now();update()');
 assert(run("rows.length===15&&active&&!paused&&!recovering&&units===0&&journal.at(-3).reason==='Automatic feed recovery'"));
 assert(Math.abs(run('cap')-balance*.95)<1e-8);
 run('update();update()');assert(run('rows.length===15&&roundSwaps===0'));
 // A gap detected on the arriving swap itself must not skip it.
 el.buy.onclick();now+=31000;run('lastSuccess=Date.now()');
 swap(run('entry*1.01'),100);assert(run('active&&rows.length===16'));
 // No phantom resume on duplicate quotes or manual pauses.
 now+=31000;run('update();lastSuccess=Date.now();update()');
 assert(run('recovering&&!active'));
 el.play.onclick();swap(run('price'),0);
 assert(run('!recovering&&paused&&!active'));
 el.play.onclick();assert(run('active'));
 for(let i=16;i<20;i++){
  el.buy.onclick();now+=31000;run('lastSuccess=Date.now()');swap(run('entry*1.003'),100)
 }
 assert(run('rows.length===20&&over&&!active&&!recovering'));
 now+=31000;run('update();lastSuccess=Date.now()');swap(run('price'),0);
 assert(run('over&&!active&&rows.length===20&&!position'));
 run('reset();$("play").onclick();stopForGap();reset()');swap(run('price'),0);
 assert(run('!active&&!recovering&&!position&&rows.length===0'));
 console.log('Feed recovery passed: round 15, fresh price, manual pause, reset and round 20');
 const input=el.startingAmount;
 assert.equal(input.value,'10');
 for(const bad of ['', '0','-1','0.00001','invalid']){
  input.value=bad;input.oninput();el.play.onclick();
  assert(el.play.disabled&&run('!active&&!position&&cap===10'));
 }
 input.value='25.50';input.oninput();
 assert.equal(el.balance.textContent,'$25.5000');
 assert.equal(el.earned.textContent,'$0.0000');
 assert.equal(el.goalDelta.textContent,'$0.5000 to goal');
 el.buy.onclick();el.play.onclick();
 assert(input.disabled&&run('stake===25.5&&cap===25.5'));
 el.play.onclick();assert(input.disabled);el.play.onclick();
 swap(run('entry*1.01'),100);run('render()');
 assert.equal(el.balance.textContent,'$25.7550');
 assert.equal(el.earned.textContent,'+$0.2550');
 assert.equal(el.goalDelta.textContent,'$0.2450 to goal');
 assert(run("reportHTML().includes('Starting balance $25.5000')"));
 assert(run("reportCSV().includes('starting_balance_usd')&&reportCSV().includes('25.5')"));
 el.buy.onclick();assert(run('Math.abs(stake-25.755)<1e-8'));
 run('reset()');assert(!input.disabled&&run('cap===25.5'));
 input.value='10';input.oninput();
 console.log('Custom starting amount, purchases, compounding, earnings, reports and reset passed');
 run('reset();$("watch").checked=true;$("fee").value=0.1;manual(1);$("play").onclick();manual(-1)');
 assert(run('units===0&&Math.abs(cap+fees-10)<1e-8&&fees>0'));
 assert(run("journal.length===3 && Math.abs(journal[1].sale_net+fees)<1e-8"));
 assert(run("reportCSV().includes('Snapshot') && active && rows.length===1"));
 now+=31000;run('update()');assert(run('paused&&!active'));
 run('reset();lastSuccess=Date.now();dateKey=dayKey(feedNow());$("fee").value=0');
 swap(run("price"),0);
 const roundsInput=el.roundLimit;
 assert.equal(roundsInput.value,'20');
 for(const bad of ['','0','2.5','-2','Infinity']){
  roundsInput.value=bad;roundsInput.oninput();el.play.onclick();
  assert(el.play.disabled&&run('!active&&!position'))
 }
 roundsInput.value='30';roundsInput.oninput();el.play.onclick();
 assert(roundsInput.disabled&&run('active&&roundLimit===30'));
 assert.equal(el.timeGoal.textContent,'150-minute goal');
 assert(run('block.size===Math.max(1,Math.round(tape.length/20))'));
 for(let i=0;i<50;i++){
  el.buy.onclick();
  if(i===19){
   const before=run('JSON.stringify([cap,entry,units,rows,journal,block,total])');
   el.extend.onclick();
   assert.equal(before,run('JSON.stringify([cap,entry,units,rows,journal,block,total])'));
   assert(run('roundLimit===50&&active'));
  }
  if(i===20){
   el.play.onclick();el.play.onclick();assert(run('active&&rows.length===20'));
   now+=31000;run('update();lastSuccess=Date.now()');assert(run('recovering'))
  }
  swap(run('entry*1.003'),100);run('render()');
  assert.equal(run('rows.length'),i+1);
  if(i<49)assert(run('active&&!over'))
 }
 assert(run('over&&!active&&Math.abs(cap-10*1.003**50)<1e-7'));
 assert.equal(el.rounds.textContent,'50 / 50');
 assert.equal(el.timeGoal.textContent,'250-minute goal');
 assert(run("reportHTML().includes('50 / 50 closed')&&reportCSV().includes('total_rounds')"));
 assert(run("journal.filter(e=>e.event==='SELL'&&e.score_pct===60).length===50"));
 assert(el.extend.disabled);
 run('reset()');assert(!roundsInput.disabled&&roundsInput.value==='50');
 console.log('Custom rounds passed: 30 extended to 50, resume, compounding, scoring, reports and exact stop');
 console.log('Window mechanics passed');
}
(async()=>{await test(null);await test("collector");if(process.env.WG_DATA){await test('p');await test('r');await test('')}})()
