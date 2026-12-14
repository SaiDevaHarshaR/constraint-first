/* Reviewed monthly, per-model, USD tariff contracts. No automatic interpretation of provider terms. */
const lines=new Set(['realtime input','cached input read','cached input write','realtime output','batch input','batch output','listed request fees']);
const finite=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function tariffErrors(t){
 if(t==null)return [];
 if(!obj(t))return ['Volume tariff must be a JSON object.'];
 const errs=[];
 if(t.schema!=='constraint-volume-tariff/v1'||t.currency!=='USD'||t.billing_scope!=='model_month')errs.push('Tariff must declare schema constraint-volume-tariff/v1, currency USD and model_month billing scope.');
 if(!text(t.provider,120)||!text(t.region,120)||!text(t.source_url,1000)||!/^https:\/\/[^\s]+$/i.test(t.source_url||'')||!text(t.observed_at,80)||!Number.isFinite(Date.parse(t.observed_at)))errs.push('Tariff requires provider, region, HTTPS source URL and observation date.');
 if(!text(t.contract_version,120)||!text(t.conditions,2000))errs.push('Tariff requires a contract version and reviewed conditions.');
 if(!obj(t.lines)||!Object.keys(t.lines).length||Object.keys(t.lines).length>lines.size)return [...errs,'Tariff must contain supported billing lines.'];
 for(const [line,v]of Object.entries(t.lines)){
  if(!lines.has(line)||!obj(v)||!['marginal','all_units'].includes(v.mode)||!Array.isArray(v.brackets)||!v.brackets.length||v.brackets.length>30){errs.push('Invalid tariff line: '+line);continue;}
  let last=-1;
  for(const b of v.brackets){if(!obj(b)||!finite(b.from)||!finite(b.price)||b.from<=last){errs.push('Brackets must have increasing nonnegative thresholds and prices: '+line);break;}last=b.from;}
  if(v.brackets[0]?.from!==0)errs.push('First tariff bracket must start at zero: '+line);
 }
 return errs;
}
export function canonicalTariff(t){
 const errors=tariffErrors(t);if(errors.length)throw Error(errors.join(' '));if(t==null)return null;
 return {schema:t.schema,currency:t.currency,billing_scope:t.billing_scope,provider:t.provider,region:t.region,source_url:t.source_url,observed_at:t.observed_at,contract_version:t.contract_version,conditions:t.conditions,lines:Object.fromEntries(Object.entries(t.lines).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,{mode:v.mode,brackets:v.brackets.map(b=>({from:b.from,price:b.price}))}]))};
}
export function priceLine(line,units){
 if(!finite(units))return null;
 const brackets=line.brackets;
 if(line.mode==='all_units')return units*[...brackets].reverse().find(b=>units>=b.from).price;
 return brackets.reduce((sum,b,i)=>sum+Math.max(0,Math.min(units,brackets[i+1]?.from??units)-b.from)*b.price,0);
}
/* A tariff only applies when it is explicitly attached to the exact reviewed card.
   Request lines use individual requests; token lines use millions of billed tokens.
   No shared-account aggregation, retroactive credit or undocumented tier inference. */
export function tariffMismatch(model,t){
 if(t==null)return null;
 if(tariffErrors(t).length)return 'invalid volume tariff';
 if(t.provider!==model.provider||t.region!==(model.pricing_region||'unspecified'))return 'volume tariff provider/region mismatch';
 return null;
}
