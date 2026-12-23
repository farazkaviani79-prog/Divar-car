import fs from 'fs';
import * as P from './lib/pricing_x.js';
const ads = JSON.parse(fs.readFileSync('ads.json','utf8')).filter(a=>!a.excluded);
const BASE = [...P.COLS];
const byW = {};
for (const a of ads) (byW[a.watch_id] ||= []).push(a);
const ENG = [['tu5',/tu\s?5/i],['tu3',/tu\s?3/i],['esp',/\besp\b|ای ?اس ?پی/i],['turbo',/توربو|turbo/i],['full',/فول/]];
function variants(name, rows){
  const cols=[...BASE];
  if(name==='paint') cols.push({name:'paint',dummy:true,get:(s)=>s._paint?1:0});
  if(name==='trim'||name==='all'){
    const cnt={}; for(const r of rows) if(r.spec.trim) cnt[r.spec.trim]=(cnt[r.spec.trim]||0)+1;
    const tops=Object.entries(cnt).filter(([,n])=>n>=15).map(([k])=>k);
    for(const t of tops) cols.push({name:'trim_'+t,dummy:true,get:(s)=>s.trim===t?1:0});
  }
  if(name==='eng'||name==='all'){
    for(const [k,re] of ENG) cols.push({name:'eng_'+k,dummy:true,get:(s)=>re.test(s.t)?1:0});
  }
  if(name==='all') cols.push({name:'paint',dummy:true,get:(s)=>s._paint?1:0});
  return cols;
}
const names=['base','paint','trim','eng','all'];
const res={}; for(const n of names) res[n]={e:[],byW:{}};
for(const [w,list] of Object.entries(byW)){
  const watch={}; 
  const {list:rows}=P.preparePool(list,watch,{now:new Date('2026-12-22')});
  for(const r of rows) r.spec._paint = r.ad.body_state==='paint';
  const fit=rows.filter(r=>r.fitOk);
  const sample = fit.filter((_,i)=>i%2===0); // half for speed
  for(const n of names){
    P.COLS.length=0; P.COLS.push(...variants(n,rows));
    const es=[];
    for(const t of sample){
      const est=P.estimateReference(t,rows.filter(r=>r.fitOk));
      if(est.ref && est.method==='huber') es.push([t.token,Math.log(t.price/est.ref)]);
    }
    res[n].byW[w]=es;
  }
}
// common set
const common=new Set(); 
for(const w of Object.keys(byW)){ const sets=names.map(n=>new Set(res[n].byW[w].map(x=>x[0]))); for(const tk of sets[0]) if(sets.every(s=>s.has(tk))) common.add(tk);}
const med=a=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};
for(const n of names){
  const all=[]; for(const w of Object.keys(byW)) for(const [tk,e] of res[n].byW[w]) if(common.has(tk)) all.push(Math.abs(e));
  const mad=med(all), mean=all.reduce((s,x)=>s+x,0)/all.length;
  const p90=[...all].sort((a,b)=>a-b)[Math.floor(all.length*0.9)];
  console.log(n.padEnd(6),'n=',all.length,'medAbs=',mad.toFixed(4),'meanAbs=',mean.toFixed(4),'p90=',p90.toFixed(4));
}
