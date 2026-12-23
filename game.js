'use strict';
const $=id=>document.getElementById(id),put=(id,s,c)=>{let e=$(id);e.textContent=s;if(c!==undefined)e.className=c},col=n=>n>0?'g':n<0?'r':'y',money=n=>(n<0?'−':n>0?'+':'')+'$'+Math.abs(n).toFixed(4),pct=n=>(n>0?'+':'')+n.toFixed(3)+'%',side=d=>d===1?'BUY':'SELL',clock=t=>Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');
const products='https://api.exchange.coinbase.com/products';
const symbol=(new URLSearchParams(location.search).get('coin')||'SOL').trim().toUpperCase();
const coin=/^[A-Z0-9]{1,25}$/.test(symbol)?symbol:'SOL', pair=coin+'-USD';
const api=products+'/'+pair+'/',zone='America/Detroit',dayKey=t=>new Date(t).toLocaleDateString('en-US',{timeZone:zone});
let quote=null,opening=0,dateKey='',series=[],daily=[],moves=[],price=0,delta=0,source='',ws,fetching=false,historyBusy=false,historyStamp=0;
let units=0,paid=0;
let cap,rows,active,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,paused;
function reset(){
 units=paid=0;cap=10;rows=[];active=over=position=paused=false;elapsed=total=fees=switches=realized=entry=stake=dir=pick=0;carry=0;block=null;decision="";
 why='';note='Waiting for a live quote and today’s opening price.';render()
}
let tape=[],pending=new Map(),synced=false,expected=0,carry=0,block=null,decision='',lastContact=0,lastPoll=0,gameId=0;
function prune(now){
 let i=0;while(i<tape.length&&tape[i].time<=now-300000)i++;
 if(i)tape.splice(0,i)
}
const live=()=>synced&&quote&&Date.now()-quote.time<30000&&quote.time<=Date.now()+5000;
const ready=()=>live()&&tape.length>0&&opening>0&&dateKey===dayKey(Date.now());
function normalize(r){
 const id=Number(r.trade_id),time=Date.parse(r.time),p=Number(r.price);
 return Number.isSafeInteger(id)&&id>0&&Number.isFinite(time)&&time<=Date.now()+5000&&p>0&&Number.isFinite(p)?{id,time,p}:null
}
function setBlock(){
 prune(Date.now());
 const raw=tape.length+carry,size=Math.max(1,Math.round(raw/20));
 block={start:price,size,up:0,down:0,flat:0,n:0,remainder:raw<20?0:raw-size*20}
}
function stopForGap(){
 if(active){active=false;paused=true;note='Feed interrupted. Resume when the trade count is complete.'}
}
function receive(q,s){
 if(!q||q.id<=(quote?.id||0))return;
 if(!synced||q.id!==quote.id+1){
  pending.set(q.id,q);expected=Math.max(expected,q.id);poll();return
 }
 accept(q,s)
}
function accept(q,s){
 if(active&&(q.time-quote.time>=30000||Date.now()-wall>15000||!opening||dateKey!==dayKey(q.time)))stopForGap();
 const m=Math.sign(q.p-quote.p);
 delta=(q.p/quote.p-1)*100;
 tape.push(q);prune(q.time);quote=q;price=q.p;source=s;
 moves.push(m);moves=moves.slice(-12);series.push(price);series=series.slice(-85);
 if(active&&position&&q.id>gameId){
  gameId=q.id;
  if(!live()){stopForGap();return}
  block.n++;block[m>0?'up':m<0?'down':'flat']++;
  watch()
 }
}
async function request(path){
 const r=await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error(r.status);return r.json()
}
async function poll(){
 if(fetching||Date.now()-lastPoll<1200)return;
 fetching=true;lastPoll=Date.now();
 try{
  let list=[],cursor=0;
  const until=Date.now()-300000;
  do{
   const batch=(await request('trades?limit=1000'+(cursor?'&after='+cursor:''))).map(normalize).filter(Boolean);
   if(!batch.length)throw Error('No trades');
   const oldest=batch.at(-1);
   if(cursor&&oldest.id>=cursor)throw Error('History gap');
   list.push(...batch);cursor=oldest.id;
   if((synced&&cursor<=quote.id+1)||oldest.time<=until)break;
  }while(true);
  const records=new Map(list.map(q=>[q.id,q]));
  for(const [id,q] of pending)records.set(id,q);
  let all=Array.from(records.values()).sort((a,b)=>a.id-b.id);
  if(!all.length||all.at(-1).time<Date.now()-30000&&(!quote||quote.time<Date.now()-30000))throw Error('Stale history');
  if(!synced||all[0].id>quote.id+1){
   stopForGap();
   if(all[0].time>until||all.some((q,i)=>i&&q.id!==all[i-1].id+1))throw Error('History gap');
   tape=all;quote=all.at(-1);price=quote.p;source='REST';synced=true;
   moves=all.slice(-13).slice(1).map((q,i)=>Math.sign(q.p-all.slice(-13)[i].p));
   series=all.slice(-85).map(q=>q.p);prune(Date.now())
  }else{
   for(const q of all){
    if(q.id<=quote.id)continue;
    if(q.id!==quote.id+1)throw Error('Missing trade');
    accept(q,'REST')
   }
  }
  for(const id of pending.keys())if(id<=quote.id)pending.delete(id)
 }catch{if(synced&&expected>quote.id)stopForGap()}
 finally{fetching=false}
}
function connect(){
 try{
 ws=new WebSocket('wss://ws-feed.exchange.coinbase.com');
 ws.onopen=()=>ws.send(JSON.stringify({type:'subscribe',product_ids:[pair],channels:['matches','heartbeat']}));
 ws.onmessage=e=>{
  const m=JSON.parse(e.data);if(m.product_id!==pair)return;
  lastContact=Date.now();
  if(m.type==='heartbeat'){expected=Math.max(expected,Number(m.last_trade_id)||0);return}
  if(m.type==='match'||m.type==='last_match')receive(normalize(m),'WebSocket')
 };
 ws.onclose=()=>setTimeout(connect,6000)
 }catch{setTimeout(connect,12000)}
}
async function historyData(){
 if(historyBusy)return;
 historyBusy=true;
 try{
 let now=Date.now(),key=dayKey(now),a=(await request('candles?granularity=300')).filter(r=>r[0]*1000<=Date.now()&&r[3]>0&&r[4]>0).sort((a,b)=>a[0]-b[0]);
 let today=a.filter(r=>dayKey(r[0]*1000)===key);
 if(!today.length||dayKey(a[0][0]*1000-1)===key||Date.now()-today.at(-1)[0]*1000>610000)throw Error('Incomplete day');
 opening=+today[0][3];dateKey=key;historyStamp=Date.now();daily=[opening,...today.map(r=>+r[4])];
 if(!series.length)series=a.slice(-55).map(r=>+r[4]);
 }catch{}finally{historyBusy=false}
}
function call(){return price>=opening?-1:1}
function fmt(n){return n.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:7,minimumSignificantDigits:5})}
function feeRate(){return Math.min(1,Math.max(0,+$('fee').value||0))/100}
// cap is free USD plus the cost basis (including the purchase fee) of any held coin.
function buy(){
 if(units>0)throw Error('Already holding coin');
 stake=Math.min(10,cap);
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
 elapsed=0;switches=realized=0;position=true;entry=price;dir=first=pick||call();if(dir===1)buy();
 why=dir===1?'Holding '+coin+' for the 0.25% target.':'Holding USD. Waiting to buy '+coin+'.';
 setBlock();pick=0;note='Round '+(rows.length+1)+' opened '+(dir===1?'BUY at $':'in USD at $')+fmt(entry)
}
function flip(d,reason){
 if(!active||!position||d===dir||!ready())return;
 let value=units?sell(price):0;realized+=value;
 if(cap<=0){stopGame();return}
 dir=d;entry=price;if(d===1)buy();switches++;why=reason;
 setBlock();note='Switch '+switches+' → '+side(dir)+(d<0?' · Realized '+money(value):' · Holding '+coin)+' · Clock continues.'
}
function stopGame(){
 active=position=false;over=true;note=(rows.length===20?'Window complete':'Paper balance exhausted')+' · '+rows.filter(r=>r.net>0).length+' profitable rounds · '+rows.reduce((a,r)=>a+r.sw,0)+' switches · '+clock(total)+' · '+money(cap-10)
}
function watch(){
 let move=dir*(price-entry)/entry;
 if(move>=.0025-1e-12){
 if(dir<0){
   if($('watch').checked){flip(1,'Reentry reached. Bought '+coin+' with available cash.');return}
  }else{
  let net=realized+sell(entry*1.0025);
 rows.push({first,dir,sw:switches,t:elapsed,net});position=false;
 if(rows.length===20||cap<=0){stopGame();return}
 let msg='Round '+rows.length+' reached 0.25% in '+clock(elapsed)+' · '+money(net);
 begin();note=msg+' · Next '+(dir>0?'BUY':'wait in USD');return
  }
 }
 if(block.n<block.size)return;
 const change=dir*(price-block.start)/entry*100;
 carry=block.remainder;
 const reverse=$('watch').checked&&change<0;
 decision='Last interval · '+block.up+' ↑ '+block.down+' ↓ '+block.flat+' flat · '+pct(change)+' toward goal · '+(reverse?'Switch':'Hold');
 if(reverse)flip(-dir,'The completed interval moved away from the goal.');
 else setBlock()
}
function manual(d){
 if(!ready()||over)return;
 if(!position){pick=d;note='Opening choice saved. Press Play.'}
 else if(active){price=quote.p;flip(d,'Manual switch.')}
 render()
}
$('buy').onclick=()=>manual(1);$('sell').onclick=()=>manual(-1);
$('play').onclick=()=>{
 if(active){active=false;paused=true;note='Paused. Your paper entry is held.'}
 else if(ready()&&!over){
 price=quote.p;wall=Date.now();gameId=quote.id;active=true;paused=false;
 if(!position)begin();else{setBlock();note='Resumed at the latest quote.';watch()}
 }
 render()
};
$('reset').onclick=()=>{if(!position||confirm('Reset this paper window and clear its results?'))reset()};
function graph(id,a,mini){
 const c=$(id),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,k=devicePixelRatio||1;
 c.width=w*k;c.height=h*k;g.scale(k,k);g.font='11px system-ui';
 if(a.length<2){g.fillStyle='#af9cc8';g.fillText('Waiting for Coinbase history…',8,h/2);return}
 let aim=entry*(1+dir*.0025),v=[...a];if(!mini&&position)v.push(entry,aim);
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
 const ok=ready(),n=rows.length,d=position?dir:pick||(ok?call():0),p=position?dir*(price-entry)/entry:0,f=units?units*price-stake:0,e=cap+f-10;
 put('status',live()?'● Coinbase · '+source+' live':quote?'Feed stale · scoring stopped':'Connecting to Coinbase…','tag '+(live()?'g':'y'));
 put('balance','$'+(cap+f).toFixed(4));put('earned',money(e),'big '+col(e));put('rounds',n+' / 20');put('wins',rows.filter(r=>r.net>0).length+' profitable');put('total',clock(total));
 put('price',price?'$'+fmt(price):quote?'$'+fmt(quote.p):'—');put('change',price?pct(delta):'—','big '+col(delta));
 put('stamp',quote?'Latest trade #'+quote.id+' · '+new Date(quote.time).toLocaleTimeString('en-US',{timeZone:zone})+' ET':'Waiting for a timestamped trade');
 put('open',opening?'Detroit open $'+fmt(opening):'Waiting for Detroit day open');
 put('dayMove',price&&opening?pct((price/opening-1)*100):'—',col(price-opening));put('target',position?(dir===1?'Goal $':'Reentry $')+fmt(entry*(1+dir*.0025)):'—');
 put('round',over?'FINISHED':'ROUND '+String(n+1).padStart(2,'0'));
 put('side',over?'COMPLETE':d?(d===1?'↑ BUY':'↓ SELL'):'—','big '+col(d));
 put('reason',over?'Window closed':position?(dir<0?'Holding USD · waiting for reentry.':why):pick?'Manual opening choice':ok?'Based on today’s opening price':'Waiting for today’s snapshot');
 put('clock',(elapsed>300?'+':'')+clock(Math.abs(300-elapsed)),'big '+(elapsed>300?'r':'y'));
 put('progress',position?pct(p*100):'—',col(p));
 $('bar').style.cssText='width:'+Math.min(100,Math.abs(p)*40000)+'%;background:'+(p<0?'#ff8099':'#63efba');
 put('percent',position?Math.round(Math.abs(p)*40000)+'% '+(p<0?'away':'complete'):'');
 put('stake',units?fmt(units)+' '+coin:'0 '+coin);
 put('cash','$'+Math.max(0,cap-stake).toFixed(4));
 put('goalLabel',dir<0&&position?'Movement toward reentry':'Movement toward goal');
 put('banked',money(cap-10),col(cap-10));put('float',money(f),col(f));put('realized',money(realized),col(realized));
 let net=over&&rows.length===20?rows.at(-1).net:realized+f;put('net',money(net),col(net));
 $('play').disabled=!ok||over;$('buy').disabled=$('sell').disabled=!ok||over||paused;
 put('play',active?'Ⅱ Pause':paused?'▶ Resume':'▶ Play');
 put('mode',!ok?'Scoring locked until the quote and day open are available.':'Individual '+coin+'/USD trades · Paper positions only.');
 $('moves').innerHTML=Array.from({length:12},(_,i)=>{let m=moves[i];return '<span class="tile '+(m?col(m):'')+'">'+(m?m>0?'↑':'↓':m===0?'–':'·')+'</span>'}).join('');
 const b=block||{up:0,down:0,flat:0,n:0,size:0};
 put('rolling',synced?tape.length.toLocaleString():'—');
 put('ratio',synced?(tape.length/20).toFixed(2):'—');
 put('interval',block?b.n+' / '+b.size:'—');
 put('counts',b.up+' ↑   '+b.down+' ↓   '+b.flat+' flat');
 put('against',block&&!over?'Interval toward goal '+pct(dir*(price-b.start)/entry*100):'Waiting for an interval');
 put('decision',decision||'Each trade counts, including unchanged prices.');
 $('intervalbar').style.width=(b.size?100*b.n/b.size:0)+'%';
 put('switches',switches+' switches this round');
 $('slots').innerHTML=Array.from({length:20},(_,i)=>{let r=rows[i];return '<div class="tile '+(r?col(r.net):i===n?'v':'')+'">'+(r?r.net>0?'✓':'×':i+1)+'</div>'}).join('');
 put('complete',n+' / 20 complete');put('fast',rows.filter(r=>r.t<=300).length+' within five minutes');
 $('earnbar').style.width=Math.min(100,Math.max(0,e*200))+'%';put('fees','Fees $'+fees.toFixed(4));
 put('note',over?note:!ok?'Waiting for fresh Coinbase data. Scoring is stopped. Retrying automatically.':!position&&!pick?'Ready. Press Play to start the watcher or choose your opening move.':note);
 $('hist').innerHTML=rows.slice().reverse().map((r,i)=>'<tr><td>'+(n-i)+'</td><td>'+(r.first<0?'USD':side(r.first))+'</td><td>'+'SELL'+'</td><td>'+r.sw+'</td><td>'+clock(r.t)+'</td><td class="'+col(r.net)+'">'+money(r.net)+'</td></tr>').join('')||'<tr><td colspan="6">No completed rounds yet</td></tr>';
 graph('chart',series,false);graph('day',price?[...daily,price]:daily,true)
}
let wall=Date.now();
function update(){
 let now=Date.now();prune(now);
 if(!synced||expected>quote.id||now-lastContact>4500&&now-lastPoll>3000||!live())poll();
 let ok=!!ready();
 if(active&&(!ok||now-wall>15000)){active=false;paused=true;note='Feed interrupted. Press Resume to continue from your entry.'}
 if(active){let seconds=Math.max(0,(now-wall)/1000);elapsed+=seconds;total+=seconds}
 wall=now;
 if(!historyBusy&&(now-historyStamp>300000||dateKey!==dayKey(now))&&now-lastHistoryTry>12000){lastHistoryTry=now;historyData()}
 render()
}
let lastHistoryTry=Date.now();
function marketSetup(){
 document.title='The Window Game · '+pair;
 put('market','Coinbase · '+coin+' / USD');put('pairName',pair);put('footPair',coin+' · USD');
 $('tradesLink').href=api+'trades?limit=1000';
 $('coin').value=coin;
 $('selectCoin').onsubmit=e=>{
  e.preventDefault();
  const code=$('coin').value.trim().toUpperCase().replace(/[-/]USD$/,'');
  if(!/^[A-Z0-9]{1,25}$/.test(code)){put('selection','Enter a USD market symbol.');return}
  if(code===coin){$('coin').value=coin;return}
  if((position||rows.length)&&!confirm('Load '+code+' and reset this paper window?')){$('coin').value=coin;return}
  location.search='?coin='+encodeURIComponent(code)
 };
 fetch(products,{signal:AbortSignal.timeout(12000)}).then(r=>r.json()).then(list=>{
  const names=list.filter(x=>x.quote_currency==='USD'&&x.status==='online'&&!x.trading_disabled&&!x.cancel_only).map(x=>x.base_currency).sort();
  for(const name of names){let option=document.createElement('option');option.value=name;$('coins').append(option)}
  put('selection',names.includes(coin)?names.length+' live USD markets · load a coin, then press Play.':'This symbol is missing from Coinbase’s active USD list. Choose another coin.')
 }).catch(()=>put('selection','Enter a Coinbase symbol directly.'))
}
marketSetup();reset();connect();poll();historyData();setInterval(update,1000);window.addEventListener('resize',render);
