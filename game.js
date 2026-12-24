'use strict';
const $=id=>document.getElementById(id),put=(id,s,c)=>{let e=$(id);e.textContent=s;if(c!==undefined)e.className=c},col=n=>n>0?'g':n<0?'r':'y',money=n=>(n<0?'−':n>0?'+':'')+'$'+Math.abs(n).toFixed(4),pct=n=>(n>0?'+':'')+n.toFixed(3)+'%',side=d=>d===1?'BUY':'SELL',clock=t=>Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');
const api='https://api.geckoterminal.com/api/v2/networks/solana/',zone='America/Detroit',dayKey=t=>new Date(t).toLocaleDateString('en-US',{timeZone:zone});
const mint=(new URLSearchParams(location.search).get('mint')||'').trim();
let coin='Token',pool='',leg='',venue='',feedNote='Paste a Solana mint address and press Load.',historyNote='',historyRetry=0;
let quote=null,opening=0,dateKey='',series=[],daily=[],moves=[],price=0,delta=0,fetching=false,historyBusy=false,historyStamp=0;
// Pace cached swap batches by their original timestamps. The round timer still uses wall time.
const feedDelay=60000,feedNow=()=>Date.now()-feedDelay;
let queue=[],tail=null,coverage=Infinity,seq=0,nextPoll=0,lastSuccess=0;
function validMint(s){
 if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s))return false;
 let n=0n;
 for(const c of s)n=n*58n+BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c));
 return s.match(/^1*/)[0].length+(n?Math.ceil(n.toString(16).length/2):0)===32
}
async function request(path){
 const r=await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error(r.status===429?'Solana feed rate limited':'Solana data unavailable');
 return r.json()
}
function normalize(row){
 const a=row.attributes,time=Date.parse(a.block_timestamp);
 const p=Number(a.from_token_address===mint?a.price_from_in_usd:a.to_token_address===mint?a.price_to_in_usd:0);
 if(!row.id||!Number.isFinite(time)||time>Date.now()+5000||!Number.isFinite(p)||p<=0)throw Error('Incomplete trade record');
 const usd=Number(a.volume_in_usd);
 const flow=Number.isFinite(usd)&&usd>0?(a.to_token_address===mint?usd:-usd):0;
 return {key:row.id,time,p,flow}
}
// A response can omit the last ID or arrive out of order. Join batches by
// any shared swap, retaining disconnected batches until they overlap or age out.
let segments=[];
function linkBatch(batch,cutoff){
 const ids=new Set(batch.map(q=>q.key)),keep=[];
 let first=batch[0].time,last=batch.at(-1).time;
 for(const part of segments){
  if(part.last<=cutoff)continue;
  if(!batch.some(q=>part.ids.has(q.key))){keep.push(part);continue}
  first=Math.min(first,part.first);last=Math.max(last,part.last);
  for(const id of part.ids)ids.add(id)
 }
 segments=[...keep,{ids,first,last}].sort((a,b)=>a.first-b.first)
}
function partialHistory(){
 const now=feedNow();
 return segments.filter(s=>s.last>now-300000&&s.first<=now).length>1
}
function ingest(data){
 if(!data.length)throw Error('No recent swaps');
 const seen=new Set(),now=feedNow(),cutoff=now-300000;
 const batch=data.map(normalize).reverse().sort((a,b)=>a.time-b.time).filter(q=>!seen.has(q.key)&&seen.add(q.key));
 const newest=batch.at(-1);
 // The startup clock can only advance. A later page never resets its origin.
 if(!tail)coverage=data.length<300?-Infinity:batch[0].time;
 else coverage=Math.min(coverage,batch[0].time);
 if(!tail||newest.time>=tail.time){
  tail=newest;lastSuccess=Date.now();feedNote=''
 }
 const inRange=batch.filter(q=>q.time>cutoff);
 if(inRange.length){
  linkBatch(inRange,cutoff);
  const known=new Set([...tape,...queue].map(q=>q.key));
  let recovered=false,queued=false;
  for(const q of inRange){
   if(known.has(q.key))continue;
   // Backfill statistics only. Never replay a late swap as a fresh decision.
   if(quote&&q.time<=quote.time){
    tape.push(q);recovered=true
   }else{queue.push(q);queued=true}
  }
  if(recovered){
   tape.sort((a,b)=>a.time-b.time||(a===quote?1:b===quote?-1:0));
   series=tape.slice(-85).map(q=>q.p);
   moves=tape.slice(-13).slice(1).map((q,i)=>Math.sign(q.p-tape.slice(-13)[i].p))
  }
  if(queued)queue.sort((a,b)=>a.time-b.time)
 }
 drain();
 // Bound ID retention to the rolling five minutes plus the delayed queue.
 const retained=new Set([...tape,...queue].map(q=>q.key));
 for(const part of segments)for(const key of part.ids)if(!retained.has(key))part.ids.delete(key);
 segments=segments.filter(part=>part.ids.size)
}
function drain(){
 const now=feedNow();
 while(queue.length&&queue[0].time<=now){
  const q=queue.shift();
  q.id=++seq;
  if(quote)accept(q);
  else {quote=q;price=q.p;series=[price];tape.push(q)}
 }
 prune(now);
 synced=!!quote&&coverage<=now-300000;
 if(recovering)recoverFeed();
}
async function poll(){
 if(!pool||fetching||Date.now()<nextPoll)return;
 fetching=true;nextPoll=Date.now()+10000;
 try{ingest((await request('pools/'+pool+'/trades')).data)}
 catch(e){feedNote=e.message+' · Retrying automatically.';nextPoll=Date.now()+(e.message.includes('limited')?30000:10000)}
 finally{fetching=false}
}
async function historyData(){
 if(!pool||historyBusy||Date.now()<historyRetry)return;
 historyBusy=true;historyRetry=Date.now()+30000;
 try{
  const suffix=leg==='quote'?'&token=quote':'';
  const r=await request('pools/'+pool+'/ohlcv/minute?aggregate=5&limit=300'+suffix);
  const now=feedNow(),key=dayKey(now);
  const a=r.data.attributes.ohlcv_list.filter(x=>x[0]*1000<=now&&dayKey(x[0]*1000)===key&&+x[1]>0&&+x[4]>0).sort((a,b)=>a[0]-b[0]);
  if(!a.length)throw Error('No trades today');
  opening=+a[0][1];daily=[opening,...a.filter(x=>(x[0]+300)*1000<=now).map(x=>+x[4])];
  dateKey=key;historyStamp=Date.now();historyNote=''
 }catch(e){historyNote=e.message+' · Retrying day snapshot.'}finally{historyBusy=false}
}
function feedStatus(){
 if(!pool||feedNote)return feedNote;
 if(!tail)return 'Fetching individual swaps…';
 if(!quote&&(coverage===-Infinity||coverage>feedNow()))return 'Buffering the first swaps…';
 if(!synced)return 'Collecting five minutes of swaps · '+Math.max(1,Math.ceil((coverage+300000-feedNow())/1000))+'s remaining';
 if(!live())return 'Waiting for fresh swaps. Scoring paused.';
 return historyNote||'Loading today’s opening price…'
}
async function resolveMint(){
 try{
  const r=await request('tokens/'+mint+'/pools?include=base_token,quote_token');
  const id='solana_'+mint,sideOf=x=>['base','quote'].find(k=>x.relationships[k+'_token'].data.id===id);
  const x=r.data.find(x=>sideOf(x)&&validMint(x.attributes.address));
  if(!x){feedNote='No indexed Solana pool for this mint. Check the address.';return}
  const t=r.included?.find(x=>x.id===id)?.attributes||{},a=x.attributes;
  coin=t.symbol||mint.slice(0,6);venue=x.relationships.dex.data.id;leg=sideOf(x);pool=a.address;
  document.title='The Window Game · '+coin;
  put('market',coin+' / USD');put('pairName',a.name);put('footPair',coin+' · Solana');
  put('selection',[t.name||coin,a.name,venue,'Solana'].join(' · '));
  const liquidity=Number(a.reserve_in_usd),usd=Number(a[leg+'_token_price_usd']);
  put('poolInfo',[usd>0?'Pool quote $'+fmt(usd):'',liquidity>0?'Liquidity $'+Math.round(liquidity).toLocaleString('en-US'):''].filter(Boolean).join(' · '));
  $('tradesLink').href='https://www.geckoterminal.com/solana/pools/'+pool;
  if(/^https:\/\//i.test(t.image_url)){const img=$('logo');img.onload=()=>img.hidden=false;img.src=t.image_url}
  feedNote='';poll();historyData()
 }catch{feedNote='Unable to look up this mint. Retrying automatically.';setTimeout(resolveMint,30000)}
}
function marketSetup(){
 $('coin').value=mint;
 $('selectCoin').onsubmit=e=>{
  e.preventDefault();const code=$('coin').value.trim();
  if(!validMint(code)){put('inputError','Enter a valid Solana mint address.');return}
  put('inputError','');
  if(code===mint&&pool)return;
  if((position||rows.length)&&!confirm('Load another token and reset this paper window?')){$('coin').value=mint;return}
  location.search='?mint='+encodeURIComponent(code)
 };
 if(validMint(mint)){feedNote='Looking up this Solana mint…';resolveMint()}
 else if(mint)feedNote='Invalid Solana mint address.'
}
const roundInput=$('roundLimit'),roundKey='window-game.total-rounds';
let roundLimit=20;
function validRounds(value){
 const n=Number(value);
 return /^\d+$/.test(String(value))&&Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(n*5)
}
try{
 const saved=sessionStorage.getItem(roundKey);
 if(validRounds(saved))roundLimit=Number(saved)
}catch{}
function saveRounds(n){
 roundLimit=n;
 try{sessionStorage.setItem(roundKey,String(n))}catch{}
}
function editRounds(){
 if(position||over||rows.length)return;
 const valid=validRounds(roundInput.value);
 put('roundError',valid?'':'Enter a positive whole number.');
 if(valid)saveRounds(Number(roundInput.value));
 render()
}
roundInput.oninput=editRounds;
roundInput.onchange=editRounds;
$('extend').onclick=()=>{
 if(over||!validRounds(roundLimit+20))return;
 saveRounds(roundLimit+20);
 roundInput.value=String(roundLimit);put('roundError','');
 render()
};
const amountInput=$('startingAmount');
const amountKey='window-game.starting-usd';
function parseAmount(value){
 const n=Number(value);
 return /^([0-9]+([.][0-9]{0,4})?|[.][0-9]{1,4})$/.test(String(value))&&n>0&&Number.isSafeInteger(Math.round(n*10000))?n:null
}
let startingAmount=10;
try{startingAmount=parseAmount(sessionStorage.getItem(amountKey))??10}catch{}
function editAmount(){
 if(position||over||rows.length)return;
 const n=parseAmount(amountInput.value);
 put('amountError',n===null?'Enter a positive USD amount with up to 4 decimals.':'');
 if(n!==null){
  startingAmount=cap=n;
  try{sessionStorage.setItem(amountKey,String(n))}catch{}
 }
 render()
}
amountInput.oninput=editAmount;
amountInput.onchange=editAmount;
let units=0,paid=0;
let cap,rows,active,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,paused;
// Observations only. No report action changes play or the swap queue.
const goalText=net=>net>=.50?'Goal reached · '+money(net-.50)+' above goal':'$'+(.50-net).toFixed(4)+' to goal';
let reviewAt=300,waiting=0,peakAt=0;
const voteKeys=['goal','distance','downturn','time_complete','velocity_complete'];
function scoreVotes(goal,far,down,timeComplete,velocityComplete){
 const answers=[goal,far,down,timeComplete,velocityComplete];
 const points=answers.map((yes,i)=>(i<3?yes:!yes)?20:0);
 const score=points.reduce((sum,x)=>sum+x,0);
 return {answers,points,score,action:score>50?'RESET':'RIDE'}
}
function voteFields(v){
 const fields={};
 voteKeys.forEach((key,i)=>{
  fields[key+'_answer']=v?(v.answers[i]?'YES':'NO'):'';
  fields[key+'_pct']=v?v.points[i]:''
 });
 return {...fields,score_pct:v?.score??'',decision:v?.action??''}
}
function voteTable(events,table){
 const evaluations=events.filter(e=>e.decision);
 if(!evaluations.length)return '';
 return '<h2>Watcher votes</h2><p>Time and velocity each contribute 20% until '+roundLimit+' game rounds have closed. A score above 50% resets the position.</p><section>'+
  table(['Round','Swap UTC','Goal','Distance','Downturn','Time','Velocity','Total','Decision'],
   evaluations.map(e=>[e.round,e.swap_utc.slice(11,19),...voteKeys.map(k=>e[k+'_answer']+' '+e[k+'_pct']+'%'),e.score_pct+'%',e.decision]))+'</section>'
}

let rideTrades=0,lastVote=null;
function evaluateRide(){
 // The final sale completes the selected round count, so both inverted completion votes
 // contribute during every active ride, including the final one.
 const complete=rows.length>=roundLimit;
 const reached=price>=entry*(1+.0025-1e-12);
 const far=(high-price)/entry>=.0025-1e-12;
 return scoreVotes(reached,far,!!evidence?.turned,complete,complete)
}
let journal=[],roundSwaps=0,startedAt='',blockVolume=0;
function record(event,reason,extra={}){
 const b=block||{},mark=units?units*price-stake:0;
 return {round:rows.length+1,event,reason,ride_swaps:rideTrades,completed_rounds:rows.length,
 ...voteFields(null),recorded_utc:new Date(Date.now()).toISOString(),
 swap_utc:quote?new Date(quote.time).toISOString():'',swap_id:quote?.key||'',round_clock_s:elapsed,wait_s:waiting,peak_at_s:peakAt,peak_net_usd:"",giveback_usd:"",peak_to_sale_s:"",
 window_clock_s:total,round_swaps:roundSwaps,switches,watcher:$('watch').checked,
 phase:phase(),capture_low_usd:'',capture_high_usd:'',high_usd:high,low_usd:low,sample_swaps:evidence?.n??0,
 buy_volume_usd:evidence?.buy??'',sell_volume_usd:evidence?.sell??'',
 velocity_pct_s:evidence?.speed??'',velocity_change:evidence?.acceleration??'',
 reversal_distance_usd:evidence?.back??'',mean_step_usd:evidence?.step??'',
 direction:dir===1?'BUY':'USD',day_open:opening,quote_usd:price,entry_usd:entry,
 partial_history:partialHistory(),five_min_at_interval_start:blockVolume,interval_size:b.size,interval_count:b.n,
 up:b.up,down:b.down,flat:b.flat,interval_start:b.start,fee_pct:feeRate()*100,
 fees_total:fees,units,cash:cap-stake,open_pnl:mark,balance:cap+mark,
 move_pct:entry?dir*(price-entry)/entry*100:0,above_target_usd:0,
 remaining_s:Math.max(0,300-elapsed),review_at_s:reviewAt,cumulative_net:cap+mark-startingAmount,
 goal_remaining:Math.max(0,startingAmount+.50-cap-mark),round_net:realized+mark,fill_usd:'',sale_net:'',fee_paid:0,...extra}
}
function observe(...args){journal.push(record(...args))}
function reportStats(){
 let wins=0,losses=0,gain=0,loss=0,sw=0;
 for(const r of rows){sw+=r.sw;if(r.net>0){gain+=r.net;wins++}else if(r.net<0){loss+=r.net;losses++}}
 return {wins,losses,gain,loss,sw,net:gain+loss}
}
function summaryLine(){
 const s=reportStats();
 return s.wins+(s.wins===1?' win ':' wins ')+money(s.gain)+' · '+s.losses+(s.losses===1?' loss ':' losses ')+money(s.loss)+' · Closed '+money(s.net)
}
function snapshot(){
 const events=journal.slice(),stamp=new Date(Date.now()).toISOString();
 if(position)events.push(record('Snapshot',recovering?'Waiting for feed':paused?'Paused':'In progress'));
 return {events,stamp}
}
function csvCell(x){
 let s=String(x??'');
 if(typeof x==='string'&&/^\s*[=+@-]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"'
}
function reportCSV(){
 const {events,stamp}=snapshot();
 if(!events.length)return '';
 const metadata={mint,pool,venue,starting_balance_usd:startingAmount,total_rounds:roundLimit,symbol:coin,started_utc:startedAt,exported_utc:stamp};
 const lines=[Object.keys(metadata).concat(Object.keys(events[0])).join(',')];
 for(const e of events)lines.push(Object.values(metadata).concat(Object.values(e)).map(csvCell).join(','));
 return lines.join('\r\n')
}
function reportHTML(){
 const {events,stamp}=snapshot(),s=reportStats();
 const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const table=(headers,data)=>'<table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const detail=events.filter(e=>e.event!=='Vote'&&(e.event!=='Hold'||e.reason.startsWith('5 min')));
 const closed=rows.map((r,i)=>{
  const end=detail.find(e=>e.round===i+1&&e.event==='SELL');
  return [i+1,r.first===1?'BUY':'USD',clock(end.wait_s),clock(r.t),end.round_swaps,r.sw,pct(end.move_pct),money(end.above_target_usd),money(end.peak_net_usd),money(end.giveback_usd),end.peak_to_sale_s.toFixed(2)+'s',money(r.net),'$'+end.balance.toFixed(4)]
 });
 const mark=units?units*price-stake:0;
 return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Window report · '+esc(coin)+'</title>'+
 '<style>body{font:14px/1.45 system-ui;color:#211733;margin:4%;max-width:1100px;overflow-wrap:anywhere}h1,h2{margin-bottom:4px;color:#542a8d}button{float:right;background:#542a8d;color:white;border:0;border-radius:8px;padding:12px;cursor:pointer}table{border-collapse:collapse;font:12px/1.4 system-ui;font-variant-numeric:tabular-nums;width:100%}td,th{border-bottom:1px solid #e1dbea;text-align:right;padding:6px}th{color:#542a8d}tr{break-inside:avoid}h2{break-after:avoid}small{display:block}section{overflow:auto} @media print{button{display:none}body{margin:0;font-size:10pt}section{overflow:visible}table{font-size:8pt}td,th{padding:4px} @page{size:landscape;margin:12mm}}</style>'+
 '<button onclick="window.print()">Print / Save PDF</button><b>THE WINDOW GAME · PAPER TRADING</b><h1>'+esc(coin)+' · Window report</h1>'+
 '<small>'+esc(venue)+' · Solana · 60s feed delay · '+stamp+'<br>Mint '+esc(mint)+'<br>Pool '+esc(pool)+'</small>'+
 '<h2>'+rows.length+' / '+roundLimit+' closed · '+clock(total)+' in play</h2>'+summaryLine()+
 '<p>Starting balance $'+startingAmount.toFixed(4)+' · Current $'+(cap+mark).toFixed(4)+' · Fees $'+fees.toFixed(4)+' · '+s.sw+' switches in closed rounds · '+goalText(cap+mark-startingAmount)+'</p>'+
 (position?'<p>Round '+(rows.length+1)+' open · '+(dir===1?'BUY':'USD')+' · '+switches+' switches · Realized '+money(realized)+' · Open '+money(mark)+'</p>':'')+
 '<section>'+table(['Round','Start','Wait','Ride','Swaps','Switches','Move','Above target','Peak net','Giveback','Peak to sale','Net','Balance'],closed)+'</section>'+
 voteTable(events,table)+
 '<h2>Trade decisions</h2><p>Swap times are UTC. Multiple swaps can share a clock tick. Ride starts at BUY. Peak net estimates the result at the highest observed price using the exit fee. Giveback is the difference between peak net and actual paper sale net. Above target is the extra sale proceeds beyond +0.25%, after the sale fee, already included in net. Peak to sale measures active time since the first observation of that high.</p>'+
 '<section>'+table(['Round','Swap time','Action','Reason','Buy / sell USD','Speed %/s','Up / down / flat','Count / size','Swap USD','Fill USD','Sale net'],detail.map(e=>[e.round,e.swap_utc.slice(11,19),e.event,e.reason,e.sample_swaps?e.buy_volume_usd.toFixed(2)+' / '+e.sell_volume_usd.toFixed(2):'—',e.sample_swaps?e.velocity_pct_s.toFixed(3):'—',[e.up,e.down,e.flat].join(' / '),e.interval_count+' / '+e.interval_size,fmt(e.quote_usd),e.fill_usd?fmt(e.fill_usd):'—',e.sale_net===''?'—':money(e.sale_net)]))+'</section>'
}
function exportReport(csv){
 const url=URL.createObjectURL(new Blob([csv?reportCSV():reportHTML()],{type:csv?'text/csv;charset=utf-8':'text/html;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;
 if(csv)a.download='Window-'+mint.slice(0,8)+'-'+Date.now()+'.csv';
 else{a.target='_blank';a.rel='noopener'}
 a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
$('report').onclick=()=>exportReport(false);
$('csv').onclick=()=>exportReport(true);
function reset(){
 recovering=false;
 dir=0;startLeg();
 waiting=peakAt=0;reviewAt=300;journal=[];roundSwaps=0;startedAt='';blockVolume=0;
 units=paid=0;cap=startingAmount;roundInput.value=String(roundLimit);put('roundError','');amountInput.value=String(startingAmount);put('amountError','');rows=[];active=over=position=paused=false;elapsed=total=fees=switches=realized=entry=stake=dir=pick=0;carry=0;block=null;decision="";
 why='';note='Waiting for a live quote and today’s opening price.';render()
}
let recovering=false;
let tape=[],synced=false,carry=0,block=null,decision='',gameId=0;
function prune(now){
 let i=0;while(i<tape.length&&tape[i].time<=now-300000)i++;
 if(i)tape.splice(0,i)
}
const live=()=>synced&&quote&&Date.now()-lastSuccess<30000&&feedNow()-quote.time<30000&&quote.time<=feedNow();
const ready=()=>live()&&tape.length>0&&opening>0&&dateKey===dayKey(feedNow());
function setBlock(){
 prune(feedNow());
 blockVolume=tape.length;
 const raw=tape.length+carry,size=Math.max(1,Math.round(raw/20));
 block={start:price,size,up:0,down:0,flat:0,n:0,remainder:raw<20?0:raw-size*20}
}
function stopForGap(){
 if(!active||!position||over||rows.length>=roundLimit)return;
 active=false;paused=recovering=true;
 observe('Pause','Feed gap');
 note='Feed interrupted. Waiting for a fresh swap to continue automatically.'
}
function recoverFeed(){
 // Only an unfinished job interrupted by the feed can restart itself.
 if(!recovering||over||rows.length>=roundLimit||!position||!ready()||quote.id<=gameId)return;
 recovering=paused=false;active=true;wall=Date.now();
 setBlock();
 note='Feed restored. Continuing round '+(rows.length+1)+'.';
 observe('Resume','Automatic feed recovery');
 // Score the recovery swap exactly once, including a drop during the gap.
 processSwap(quote,Math.sign(delta))
}
function accept(q){
 if(active&&(q.time-quote.time>=30000||Date.now()-wall>15000||!opening||dateKey!==dayKey(q.time)))stopForGap();
 const m=Math.sign(q.p-quote.p);
 delta=(q.p/quote.p-1)*100;
 tape.push(q);prune(q.time);quote=q;price=q.p;
 moves.push(m);moves=moves.slice(-12);series.push(price);series=series.slice(-85);
 if(recovering)recoverFeed();
 else if(active&&position&&q.id>gameId){
  if(!ready()){stopForGap();return}
  processSwap(q,m)
 }
}
function processSwap(q,m){
 gameId=q.id;
 advanceClock(Math.min(Date.now(),q.time+feedDelay));
 roundSwaps++;if(riding)rideTrades++;block.n++;block[m>0?'up':m<0?'down':'flat']++;
 watch()
}
function call(){return -1}
function fmt(n){return n.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:7,minimumSignificantDigits:5})}
function feeRate(){return Math.min(1,Math.max(0,+$('fee').value||0))/100}
// cap is free USD plus the cost basis (including the purchase fee) of any held coin.
function buy(){
 if(units>0)throw Error('Already holding coin');
 stake=cap;
 paid=stake/(1+feeRate());
 units=paid/price;
 fees+=stake-paid;
}
function sell(x){
 if(!units)return 0;
 const proceeds=units*x,commission=proceeds*feeRate(),net=proceeds-commission-stake;
 cap+=net;fees+=commission;
 units=stake=paid=0;
 return net
}
function begin(){
 roundSwaps=0;if(!startedAt)startedAt=new Date(Date.now()).toISOString();
 const beforeFee=fees;
 waiting=peakAt=0;reviewAt=300;elapsed=0;switches=realized=0;position=true;entry=price;dir=first=pick||call();startLeg();decision='';
 if(dir===1)buy();
 else if(watching()&&!pick&&!rows.length&&price<opening){
  high=Math.max(price,...tape.slice(-Math.max(1,Math.round(tape.length/20))).map(q=>q.p));
  capturing=price<high
 }
 why=dir===1?'Riding '+coin+' from purchase.':'Holding USD. Waiting to buy '+coin+'.';
 setBlock();
 observe(dir===1?'BUY':'USD',pick?'Manual open':'Wait for dip',{fill_usd:dir===1?price:'',fee_paid:fees-beforeFee});
 pick=0;note='Round '+(rows.length+1)+' opened '+(dir===1?'BUY at $':'in USD at $')+fmt(entry)
}
function enterRide(reason){
 if(!active||!position||units||!ready())return;
 const before=fees,signal=evidence,dipLow=low,dipHigh=high;
 dir=1;entry=price;elapsed=peakAt=0;reviewAt=300;
 buy();switches++;startLeg();why='Riding '+coin+' from purchase.';
 evidence=signal;
 observe('BUY',reason,{fill_usd:price,fee_paid:fees-before,capture_low_usd:dipLow,capture_high_usd:dipHigh});
 evidence=null;decision=reason;setBlock();note='BUY at $'+fmt(price)+' · RIDE'
}
function stopGame(){
 recovering=false;
 active=position=false;over=true;note=(rows.length===roundLimit?'Window complete':'Paper balance exhausted')+' · '+rows.filter(r=>r.net>0).length+' profitable rounds · '+rows.reduce((a,r)=>a+r.sw,0)+' switches · '+clock(total)+' · '+money(cap-startingAmount)+' · '+goalText(cap-startingAmount)
}
// Only the paced tape is visible here. The provider queue contains later swaps.
let high=0,low=0,capturing=false,riding=false,evidence=null;
const watching=()=>$('watch').checked;
const phase=()=>dir>0?'RIDE':(capturing?'CAPTURE':'WAIT');
function startLeg(){
 rideTrades=0;lastVote=null;
 high=low=price;capturing=false;riding=dir===1;evidence=null
}
function estimate(){
 const last=tape.length-1,n=Math.min(block.size,Math.floor(last/2));
 if(n<1)return null;
 function sample(end){
  const a=tape[end-n],b=tape[end];
  let buy=0,sell=0,travel=0;
  for(let i=end-n+1;i<=end;i++){
   const q=tape[i];
   buy+=Math.max(0,q.flow||0);sell+=Math.max(0,-q.flow||0);
   travel+=Math.abs(q.p-tape[i-1].p)
  }
  return {buy,sell,travel,speed:100*(b.p/a.p-1)/Math.max(1,(b.time-a.time)/1000)}
 }
 const recent=sample(last),prior=sample(last-n);
 const acceleration=recent.speed-sample(last-1).speed,step=(recent.travel+prior.travel)/(2*n);
 const edge=dir<0?low:high,back=(price-edge)*-dir;
 const sign=-dir,pressure=recent.buy-recent.sell;
 const turned=sign*(price-tape[last-1].p)>0&&back>=step&&sign*pressure>0&&sign*tape[last].flow>0&&
   (sign*recent.speed>0||sign*acceleration>0);
 return {n,turned,step,back,buy:recent.buy,sell:recent.sell,speed:recent.speed,acceleration}
}
function watch(){
 const auto=watching(),review=riding&&elapsed>=reviewAt&&block.n>0,full=block.n>=block.size;
 if(review)reviewAt=300*(Math.floor(elapsed/300)+1);
 if(full)carry=block.remainder;
 if(price>high){high=price;if(riding)peakAt=elapsed}
 if((dir<0&&!capturing)||price<low)low=price;
 evidence=estimate();
 if(auto&&dir<0&&!capturing&&price<high){
  capturing=true;low=price;observe('Capture','Price fell from high')
 }
 if(auto&&block.n>0){
  if(dir<0&&capturing&&evidence?.turned){enterRide('Rebound confirmed');return}
  if(riding){
   lastVote=evaluateRide();
   if(lastVote.action==='RESET'){
    finishSale('RESET '+lastVote.score+'%',lastVote);return
   }
   observe('Vote','RIDE '+lastVote.score+'%',voteFields(lastVote))
  }
 }
 if(!full&&!review)return;
 decision=(review?'5 min review · ':'Interval · ')+phase();
 observe('Hold',(review?'5 min · ':'')+(auto?phase()+' · waiting':'Watcher off'));setBlock()
}
function finishSale(reason,vote=null){
 const move=(price-entry)/entry,beforeFee=fees,held=units;
 const peakNet=held*high*(1-feeRate())-stake;
 const sale=sell(price),net=realized+sale;
 const extraUSD=held*Math.max(0,price-entry*1.0025)*(1-feeRate());
 observe('SELL',reason+' · '+pct(move*100),{...voteFields(vote),peak_net_usd:peakNet,giveback_usd:Math.max(0,peakNet-sale),peak_to_sale_s:elapsed-peakAt,round_net:net,sale_net:sale,fill_usd:price,fee_paid:fees-beforeFee,above_target_usd:extraUSD});
 rows.push({first,dir,sw:switches,t:elapsed,net});position=false;riding=false;
 if(rows.length===roundLimit||cap<=0){stopGame();return}
 const msg='Round '+rows.length+' · '+reason+' · sold at '+pct(move*100)+' in '+clock(elapsed)+' · '+money(net);
 begin();note=msg+' · Next '+(dir>0?'BUY':'wait in USD')
}
function manual(d){
 if(!ready()||over)return;
 if(!position){pick=d;note='Opening choice saved. Press Play.'}
 else if(active&&dir!==d){advanceClock(Date.now());price=quote.p;if(d<0)finishSale('Manual');else enterRide('Manual')}
 render()
}
$('buy').onclick=()=>manual(1);$('sell').onclick=()=>manual(-1);
$('play').onclick=()=>{
 if(active||recovering){advanceClock(Date.now());active=recovering=false;paused=true;observe('Pause','Manual pause');note='Paused. Your paper entry is held.'}
 else if(ready()&&!over&&rows.length<roundLimit){
 if(!position){editRounds();if(!validRounds(roundInput.value))return;editAmount();if(parseAmount(amountInput.value)===null)return}
 price=quote.p;wall=Date.now();gameId=quote.id;active=true;paused=false;
 if(!position)begin();else{setBlock();observe('Resume','Fresh interval');note='Resumed at the latest quote.';watch()}
 }
 render()
};
$('reset').onclick=()=>{if(!position||confirm('Reset this paper window and clear its results?'))reset()};
function graph(id,a,mini){
 const c=$(id),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,k=devicePixelRatio||1;
 c.width=w*k;c.height=h*k;g.scale(k,k);g.font='11px system-ui';
 if(a.length<2){g.fillStyle='#af9cc8';g.fillText('Waiting for pool history…',8,h/2);return}
 let aim=dir<0?high:entry*1.0025,v=[...a];if(!mini&&position)v.push(entry,aim);
 let lo=Math.min(...v),hi=Math.max(...v),pad=Math.max(hi*.00001,(hi-lo)*.1);lo-=pad;hi+=pad;
 let right=w-(mini?6:Math.min(w*.38,93)),X=i=>5+(right-5)*i/(a.length-1),Y=p=>6+(h-14)*(hi-p)/(hi-lo);
 function line(p,s,dashed){g.strokeStyle=s;g.lineWidth=1;g.setLineDash(dashed?[4,4]:[]);g.beginPath();g.moveTo(4,Y(p));g.lineTo(right,Y(p));g.stroke();g.setLineDash([])}
 if(!mini){
 for(let i=0;i<5;i++){let p=lo+(hi-lo)*i/4;line(p,'#332943');g.fillStyle='#a999bd';g.fillText(fmt(p),right+6,Y(p)+4)}
 if(position){line(entry,'#f4cb83',true);line(aim,'#63efba',true)}
 }else line(opening,'#74608e',true);
 let color=mini?(a.at(-1)>=opening?'#63efba':'#ff8099'):'#bb96ff';
 g.lineWidth=1.9;g.strokeStyle=color;g.beginPath();a.forEach((p,i)=>i?g.lineTo(X(i),Y(p)):g.moveTo(X(i),Y(p)));g.stroke();
 let grad=g.createLinearGradient(0,0,0,h);grad.addColorStop(0,color+'44');grad.addColorStop(1,color+'00');g.fillStyle=grad;g.lineTo(right,h);g.lineTo(5,h);g.fill();
 g.fillStyle=color;g.beginPath();g.arc(right,Y(a.at(-1)),3.5,0,Math.PI*2);g.fill()
}
function render(){
 amountInput.disabled=!!(position||over||rows.length);
 roundInput.disabled=amountInput.disabled;
 $('extend').disabled=over||!validRounds(roundLimit+20);
 const invalidRounds=!roundInput.disabled&&!validRounds(roundInput.value);
 put('timeGoal',invalidRounds?'—':(roundLimit*5).toLocaleString('en-US')+'-minute goal');
 const invalidAmount=!amountInput.disabled&&parseAmount(amountInput.value)===null;
 $('report').disabled=$('csv').disabled=!journal.length;
 put('closedStats',journal.length?summaryLine():'Reports are available after Play. Export before resetting or refreshing.');
 const ok=ready(),n=rows.length,d=position?dir:pick||(ok?call():0),ref=dir<0?high:entry,p=position?dir*(price-ref)/ref:0,f=units?units*price-stake:0,e=cap+f-startingAmount;
 put('status',live()?'● Solana · 60s delay':!mint?'Solana':pool?'Solana · Waiting':'Solana · Mint lookup','tag '+(live()?'g':'y'));
 put('balance',invalidAmount?'—':'$'+(cap+f).toFixed(4));put('goalDelta',goalText(e));put('earned',money(e),'big '+col(e));put('rounds',n+' / '+(invalidRounds?'—':roundLimit));put('wins',rows.filter(r=>r.net>0).length+' profitable');put('total',clock(total));
 put('price',price?'$'+fmt(price):quote?'$'+fmt(quote.p):'—');put('change',price?pct(delta):'—','big '+col(delta));
 put('stamp',quote?'Latest swap · '+new Date(quote.time).toLocaleTimeString('en-US',{timeZone:zone})+' ET':'Waiting for a timestamped trade');
 put('open',opening?'Detroit open $'+fmt(opening):'Waiting for Detroit day open');
 put('dayMove',price&&opening?pct((price/opening-1)*100):'—',col(price-opening));put('target',position?(dir===1?'Goal $'+fmt(entry*1.0025):'High $'+fmt(high)):'—');
 put('round',over?'FINISHED':'ROUND '+String(n+1).padStart(2,'0'));
 put('side',over?'COMPLETE':recovering?'FEED GAP':paused?'PAUSED':watching()&&!pick&&ok?(position?phase():'WAIT'):d?(d===1?'↑ BUY':'↓ SELL'):'—','big '+col(d));

 put('reason',over?'Window closed':recovering?note:paused?'Manually paused':position&&watching()?
  (dir<0?(capturing?'CAPTURE · Low $'+fmt(low)+' · Waiting for rebound':'WAIT · Tracking high $'+fmt(high)):
  'RIDE · Peak $'+fmt(high)+' · Watching all five signals'):
  position?why:pick?'Manual opening choice':ok?(watching()?'Wait for a dip after Play':'Choose BUY manually'):'Waiting for today’s snapshot');
 put('clockLabel',position&&dir<0?'Window clock · starts at BUY':'Window clock');
 put('clock',(elapsed>300?'+':'')+clock(Math.abs(300-elapsed)),'big '+(elapsed>300?'r':'y'));
 put('progress',position?pct(p*100):'—',col(p));
 $('bar').style.cssText='width:'+Math.min(100,Math.abs(p)*(dir<0?100:40000))+'%;background:'+(p<0?'#ff8099':'#63efba');
 put('percent',position&&dir>0?Math.round(Math.abs(p)*40000)+'% '+(p<0?'away':'complete'):'');
 put('stake',units?fmt(units)+' '+coin:'0 '+coin);
 put('cash','$'+Math.max(0,cap-stake).toFixed(4));
 put('scale',position&&dir<0?'From high':'0.25%');
 put('goalLabel',dir<0&&position?'Dip from high':'Movement toward goal');
 put('banked',money(cap-startingAmount),col(cap-startingAmount));put('float',money(f),col(f));put('realized',money(realized),col(realized));
 let net=over&&rows.length===roundLimit?rows.at(-1).net:realized+f;put('net',money(net),col(net));
 $('play').disabled=invalidRounds||invalidAmount||over||(!ok&&!recovering);$('buy').disabled=$('sell').disabled=invalidRounds||invalidAmount||!ok||over||paused;
 put('play',active||recovering?'Ⅱ Pause':paused?'▶ Resume':'▶ Play');
 put('mode',!ok?feedStatus():'Individual '+coin+'/USD trades · Paper positions only.');
 $('moves').innerHTML=Array.from({length:12},(_,i)=>{let m=moves[i];return '<span class="tile '+(m?col(m):'')+'">'+(m?m>0?'↑':'↓':m===0?'–':'·')+'</span>'}).join('');
 const b=block||{up:0,down:0,flat:0,n:0,size:0};
 put('rolling',tail||synced?tape.length.toLocaleString():'—');
 put('historyWarning',partialHistory()?'Feed gap · Only received swaps count toward the interval.':'');
 put('ratio',synced?(tape.length/20).toFixed(2):'—');
 put('interval',block?b.n+' / '+b.size:'—');
 put('counts',b.up+' ↑   '+b.down+' ↓   '+b.flat+' flat');
 put('against',block&&!over?'Interval toward goal '+pct(dir*(price-b.start)/entry*100):'Waiting for an interval');
 put('decision',position&&watching()&&riding&&lastVote?
  lastVote.action+' '+lastVote.score+'% · '+rows.length+'/'+roundLimit+' closed · '+lastVote.points.map(x=>x+'%').join(' + '):
  position&&watching()&&evidence?
  'Last '+evidence.n+' swaps · Buy $'+evidence.buy.toFixed(2)+' · Sell $'+evidence.sell.toFixed(2)+' · '+pct(evidence.speed)+'/s':
  decision||'Each trade counts, including unchanged prices.');
 $('intervalbar').style.width=(b.size?100*b.n/b.size:0)+'%';
 put('switches',switches+' switches this round');
 // Keep the progress grid bounded even for very long sessions.
 const firstSlot=Math.max(0,Math.min(n-10,roundLimit-20));
 $('slots').innerHTML=Array.from({length:Math.min(20,roundLimit)},(_,offset)=>{const i=firstSlot+offset;let r=rows[i];return '<div class="tile '+(r?col(r.net):i===n?'v':'')+'">'+(r?r.net>0?'✓':'×':i+1)+'</div>'}).join('');
 put('complete',n+' / '+roundLimit+' complete');put('fast',rows.filter(r=>r.t<=300).length+' rides within five minutes');
 $('earnbar').style.width=Math.min(100,Math.max(0,e*200))+'%';put('fees','Fees $'+fees.toFixed(4));
 put('note',over||recovering?note:!ok?feedStatus():!position&&!pick?'Ready. Press Play to start the watcher or choose your opening move.':note);
 $('hist').innerHTML=rows.slice().reverse().map((r,i)=>'<tr><td>'+(n-i)+'</td><td>'+(r.first<0?'USD':side(r.first))+'</td><td>'+'SELL'+'</td><td>'+r.sw+'</td><td>'+clock(r.t)+'</td><td class="'+col(r.net)+'">'+money(r.net)+'</td></tr>').join('')||'<tr><td colspan="6">No completed rounds yet</td></tr>';
 graph('chart',series,false);graph('day',price?[...daily,price]:daily,true)
}
let wall=Date.now();
function advanceClock(at){
 if(!active||at<=wall)return;
 const seconds=(at-wall)/1000;
 if(units>0)elapsed+=seconds;else waiting+=seconds;
 total+=seconds;wall=at
}
function update(){
 let now=Date.now();drain();poll();
 let ok=!!ready();
 if(active&&(!ok||now-wall>15000))stopForGap();
 advanceClock(now);
 if(!historyBusy&&(now-historyStamp>300000||dateKey!==dayKey(feedNow()))&&now-lastHistoryTry>12000){lastHistoryTry=now;historyData()}
 render()
}
let lastHistoryTry=Date.now();
marketSetup();reset();setInterval(update,1000);window.addEventListener('resize',render);
