import * as P2 from '../../lib/pricing.js';
import * as V from '../../lib/pricing_v21.js';
export const CUR=1405, DAY=864e5, T0=Date.parse('2026-11-20T00:00:00Z');
export const W={year_min:1395,year_max:1404,discount_pct:10,condition_mode:'lenient',created_at:new Date(T0-DAY).toISOString()};
export const SC={
 stable:()=>1, stableNoisy:()=>1, compShift:()=>1,
 up10step:d=>d<24?1:1.10, up25shock:d=>d<27?1:1.25, upramp:d=>1+0.12*Math.max(0,Math.min(1,(d-20)/10)),
 down10step:d=>d<24?1:0.90, down20shock:d=>d<27?1:0.80, downramp:d=>1-0.12*Math.max(0,Math.min(1,(d-20)/10)),
};
export const SHOCK={up10step:24,up25shock:27,down10step:24,down20shock:27};
export function rng(seed){let s=seed;const r=()=>((s=(s*1664525+1013904223)%4294967296)/4294967296);const g=()=>Math.sqrt(-2*Math.log(r()+1e-12))*Math.cos(2*Math.PI*r());return{r,g}}
const cf=c=>c==='damaged'?.85:c==='unknown'?.97:1;
export function gen(seed,L,{perDay=10,sd=0.05,comp=false,from=0,to=30,flowStart=0}={}){
 const {r,g}=rng(seed);const ads=[];let i=0;
 for(let d=from;d<to;d+=1/perDay){
  let u0=r();const year=comp&&d>23?1398+Math.floor(Math.sqrt(u0)*7):1398+Math.floor(u0*7);
  const km=Math.round((8+r()*120+(CUR-year)*6)*1000);const c=r();const cond=c<.4?'healthy':c<.85?'unknown':'damaged';
  const base=1.7e9*Math.exp(-0.06*(CUR-year-4)-0.3*(km/1e5-0.6));const lvl=L(d);
  let p=base*lvl*Math.exp(sd*g())*cf(cond);let kind='normal';const u=r();
  if(cond==='healthy'&&u<.10){p=base*lvl*(0.74+r()*.14);kind='bargain'} else if(u>.97){p=base*lvl*(.45+r()*.2);kind='fake'}
  ads.push({token:'s'+(i++),title:'کوییک '+i,price:Math.round(p/1e6)*1e6,km,year,condition:cond,created_at:new Date(T0+d*DAY).toISOString(),_day:d,_kind:kind,_cond:cond,_truth:base*lvl*cf(cond)});}
 return ads}
export const isEng=s=>s==='strong'||s==='review';
// ارزیابی فقط روی هدف‌ها
export function evalV2(ads,now,targets){const pool=P2.preparePool(ads,W,{cur:CUR,now});const rows=pool.list.filter(x=>x.fitOk);const m=new Map();for(const it of pool.list)if(targets.has(it.token))m.set(it.token,P2.evaluateOne(it,rows,W));return m}
export function evalV21(ads,now,targets,extraCtx={}){const pool=V.preparePool(ads,W,{cur:CUR,now,watchCreatedAt:W.created_at,...extraCtx});const rows=pool.list.filter(x=>x.fitOk);const trend=V.marketTrend(pool.list,pool.historyDays);const m=new Map();for(const it of pool.list)if(targets.has(it.token))m.set(it.token,V.evaluateOne(it,rows,W,{trend}));return {m,trend}}
export function classify(a,x,dealStatus){ // a: آگهی، x: خروجی
 const cfac=a._cond==='unknown'?.97:1;
 const trueDeal=a._kind!=='fake'&&a._cond!=='damaged'&&a.price<=0.90*a._truth/cf(a._cond)*cfac;
 const falseDeal=a._kind!=='fake'&&a.price>0.93*a._truth/cf(a._cond)*cfac;
 return {trueDeal,falseDeal};}
