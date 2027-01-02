const assert=require('assert');require('../srs.js');const S=globalThis.SRS;
const now=new Date(2027,0,5,10,0).getTime();
// learning path
let c=S.answer(null,2,now,1);assert.equal(c.s,1);assert.equal(c.d-now,600000);
c=S.answer(c,2,c.d,1);assert.equal(c.s,2);assert.equal(c.v,1);
assert.deepEqual([0,1,2,3].map(g=>S.label(null,g,now,1)).slice(0,3),['1m','6m','10m']);
// good path grows
let d=c,t=now,iv=[];for(let k=0;k<8;k++){t=(d.d-S.dayOf(now))*864e5+now;d=S.answer(d,2,t,1);iv.push(d.v)}
console.log('good intervals',iv);for(let i=1;i<iv.length;i++)assert(iv[i]>iv[i-1]);
// lapse
let L=S.answer(d,0,t,1);assert.equal(L.s,3);assert.equal(L.l,1);assert.equal(L.v,1);assert.equal(L.e,2.3);
L=S.answer(L,2,t+6e5,1);assert.equal(L.s,2);assert.equal(L.v,1);
// ordering hard<good<easy always, label equals outcome, purity
for(let n=0;n<20000;n++){const x={s:2,d:S.dayOf(now)-Math.floor(Math.random()*40),v:1+Math.floor(Math.random()**3*900),e:1.3+Math.random()*1.7,r:n%50,l:0,p:0,f:1,t:0};
 const b=JSON.stringify(x);const r=[1,2,3].map(g=>S.answer(x,g,now,n).v);assert(r[0]<r[1]&&r[1]<r[2]&&r[0]>x.v,JSON.stringify([x,r]));assert.equal(JSON.stringify(x),b)}
// the day turns over at local midnight
assert.equal(S.dayOf(new Date(2027,0,5,23,59,59).getTime()),S.dayOf(now));assert.equal(S.dayOf(new Date(2027,0,6,0,0,1).getTime()),S.dayOf(now)+1);
assert.equal(S.dayKey(S.dayOf(now)),'2027-01-05');assert.equal(S.keyDay('2027-01-05'),S.dayOf(now));
// 2-year simulation: 7 new per day, 90% recall
const N=2500,cards=Array(N).fill(null);let day0=new Date(2027,0,1,9).getTime(),peak=0,tot=0,hist=[];
for(let q=0;q<400;q++){let T=new Date(2027,0,1+q,9).getTime(),nl=7,rl=200,since=0,last=-1,seen=0,guard=0;
 for(;;){const o={newLeft:nl,revLeft:rl,now:T,last,sinceNew:since};const r=S.next(cards,o);if(r.i<0)break;assert(++guard<2000);
  const was=cards[r.i];const st=was?was.s:0;const g=Math.random()<.9?(Math.random()<.1?1:2):0;cards[r.i]=S.answer(was,g,T,r.i);
  if(st===0){nl--;since=0}else if(st===2){rl--;since++}last=r.i;seen++;T+=9000}
 // everything due was shown
 const left=S.queues(cards,{newLeft:0,revLeft:9999,now:T});assert.equal(left.rev.length,0);
 peak=Math.max(peak,seen);hist.push(seen)}
const intro=cards.filter(Boolean).length;console.log('introduced after 400 days',intro,'avg answers/day last 30',hist.slice(-30).reduce((a,b)=>a+b)/30,'peak',peak,'mature',cards.filter(c=>c&&c.s==2&&c.v>=21).length);
// taught strictly in order
assert.equal(intro,2500);let firsts=cards.map(c=>c.f);for(let i=1;i<N;i++)assert(firsts[i]>=firsts[i-1]);
console.log('ok');
