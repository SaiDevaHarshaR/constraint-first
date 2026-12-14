/* Reproducible research estimators. Inputs must be reviewed paired measurements,
   not fabricated independent error bars or dissimilar benchmark scores. */
const valid=(n,min=0,max=Infinity)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=1000;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
function ensure(ok,message){if(!ok)throw Error(message);}
function rng(seed){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
function quantile(a,p){const b=[...a].sort((x,y)=>x-y);return b[Math.max(0,Math.ceil(p*b.length)-1)];}
const average=a=>a.reduce((x,y)=>x+y,0)/a.length;
function interval(a){return {low:quantile(a,.025),high:quantile(a,.975)};}
function provenance(input){for(const k of ['source','dataset_id','dataset_version','protocol','dimension','scale','observed_at'])ensure(text(input?.[k]),'Explicit '+k+' is required.');ensure(Number.isFinite(Date.parse(input.observed_at)),'Observation date is invalid.');}
function options(o={}){const {seed=1729,draws=1000}=o;ensure(int(seed,0,4294967295)&&int(draws,100,5000),'Use 100–5000 draws and an unsigned integer seed.');return {seed,draws};}
export function jointBootstrap(input, constraints, weights, opts={}){
 provenance(input);ensure(input.schema==='constraint-joint-blocks/v1'&&input.latency_statistic==='p95','Use paired block schema with measured within-block P95 latency.');
 ensure(input.exchangeable_blocks===true,'Confirm blocks are exchangeable for the bootstrap.');
 const blocks=input.blocks;ensure(Array.isArray(blocks)&&blocks.length>=10&&blocks.length<=200,'Provide 10–200 independent paired blocks.');
 const ids=Object.keys(blocks[0]?.models||{}).sort();ensure(ids.length>=2&&ids.length<=20,'Provide 2–20 identical model identities in every block.');
 const seen=new Set();for(const b of blocks){ensure(text(b.id)&&!seen.has(b.id),'Block IDs must be unique.');seen.add(b.id);ensure(JSON.stringify(Object.keys(b.models||{}).sort())===JSON.stringify(ids),'Each block must contain the same model IDs.');for(const id of ids){const m=b.models[id];ensure(valid(m.quality,0,100)&&valid(m.cost)&&valid(m.p95,0.000001)&&int(m.n,100,1000000),'Each block needs quality /100, monthly-equivalent cost, measured P95 and at least 100 timed observations per model.');}}
 ensure(valid(constraints?.budget,.000001)&&valid(constraints?.minQuality,0,100)&&valid(constraints?.maxLatency,.000001),'Explicit positive budget/latency limits and quality minimum are required.');
 ensure(constraints.qualityDimension===input.dimension&&constraints.qualityScale===input.scale,'Selected dimension and scale must match the paired cohort.');
 ensure(['quality','cost','latency'].every(k=>valid(weights?.[k],0,1))&&Math.abs(weights.quality+weights.cost+weights.latency-1)<1e-6,'Invalid normalized weights.');
 const {seed,draws}=options(opts),random=rng(seed),stats=ids.map(id=>({id,feasibleBlocks:0,wins:0,quality:[],cost:[],p95:[]}));let noFeasible=0;
 // The modeled quantity is the mean of block-level P95s, not the pooled request P95.
 // Sample complete blocks, sharing indices across models and metrics.
 for(let d=0;d<draws;d++){
  const sampled=Array.from({length:blocks.length},()=>blocks[Math.floor(random()*blocks.length)]);let winner=null,best=-Infinity;
  for(const s of stats){const rows=sampled.map(b=>b.models[s.id]),q=average(rows.map(m=>m.quality)),c=average(rows.map(m=>m.cost)),l=average(rows.map(m=>m.p95));s.quality.push(q);s.cost.push(c);s.p95.push(l);
   if(q<constraints.minQuality||c>constraints.budget||l>constraints.maxLatency)continue;
   s.feasibleBlocks++;const score=weights.quality*q/100+weights.cost*(1-c/constraints.budget)+weights.latency*(1-l/constraints.maxLatency);if(score>best){best=score;winner=s;}}
  if(winner)winner.wins++;else noFeasible++;
 }
 return {schema:'constraint-joint-bootstrap/v1',seed,draws,blocks:blocks.length,method:'Paired block bootstrap of mean block-level measurements with linear headroom ranking',noFeasibleShare:noFeasible/draws,results:stats.map(s=>({id:s.id,feasibleShare:s.feasibleBlocks/draws,winShare:s.wins/draws,meanQuality:average(s.quality),qualityInterval:interval(s.quality),meanMonthlyCost:average(s.cost),costInterval:interval(s.cost),meanBlockP95:average(s.p95),meanBlockP95Interval:interval(s.p95)})),note:'Bootstrap shares are conditional resampling frequencies, not probabilities of SLA compliance. The mean of block P95s is not pooled P95. Context, licensing, evidence and other constraints are outside this diagnostic; it does not authorize a deployment.'};
}
// Lanczos log-gamma, used to evaluate the beta-binomial likelihood.
function lg(z){const p=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-lg(1-z);z--;let x=.99999999999980993;for(let i=0;i<p.length;i++)x+=p[i]/(z+i+1);const t=z+p.length-.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x);}
const lb=(a,b)=>lg(a)+lg(b)-lg(a+b);
function normal(random){return Math.sqrt(-2*Math.log(Math.max(Number.MIN_VALUE,random())))*Math.cos(2*Math.PI*random());}
function gamma(a,random){if(a<1)return gamma(a+1,random)*Math.pow(Math.max(Number.MIN_VALUE,random()),1/a);const d=a-1/3,c=1/Math.sqrt(9*d);for(let i=0;i<10000;i++){const x=normal(random),v=(1+c*x)**3;if(v<=0)continue;const u=random();if(u<1-.0331*x**4||Math.log(Math.max(Number.MIN_VALUE,u))<.5*x*x+d*(1-v+Math.log(v)))return d*v;}throw Error('Posterior sampler did not converge.');}
function beta(a,b,r){const x=gamma(a,r),y=gamma(b,r);return x/(x+y);}
export function hierarchicalBetaBinomial(input,opts={}){
 provenance(input);ensure(input.schema==='constraint-hierarchical-counts/v1'&&input.exchangeable_strata===true&&input.disjoint_cases===true,'Confirm disjoint, exchangeable strata of one exact endpoint, dataset and protocol.');ensure(text(input.model_id)&&text(input.endpoint_version),'Exact model and pinned endpoint version are required.');
 const groups=input.groups;ensure(Array.isArray(groups)&&groups.length>=3&&groups.length<=50,'Provide 3–50 reviewed strata.');const seen=new Set();for(const g of groups){ensure(text(g.id)&&!seen.has(g.id)&&int(g.n,1,100000)&&int(g.passed,0,g.n),'Invalid/duplicate stratum or binomial counts.');seen.add(g.id);}
 const {seed,draws}=options(opts),r=rng(seed),grid=[];
 // Discrete hyperprior: uniform mean over 0.01..0.99, uniform over log concentration grid.
 // Joint posterior grid (beta-binomial marginalized likelihood); conditional Beta draws per stratum.
 for(let i=1;i<100;i++)for(let j=0;j<17;j++){
  const mu=i/100,k=2*Math.pow(2,j/2),a=mu*k,b=(1-mu)*k;
  let log=0;for(const g of groups)log+=lb(a+g.passed,b+g.n-g.passed)-lb(a,b);grid.push({mu,k,a,b,log});
 }
 const max=Math.max(...grid.map(g=>g.log));let cumulative=0;for(const g of grid){cumulative+=Math.exp(g.log-max);g.cum=cumulative;}
 const means=[],concentrations=[],samples=groups.map(()=>[]),predictive=[];for(let d=0;d<draws;d++){
  const u=r()*cumulative;let lo=0,hi=grid.length-1;while(lo<hi){const m=(lo+hi)>>1;if(grid[m].cum>=u)hi=m;else lo=m+1;}const g=grid[lo];means.push(g.mu);concentrations.push(g.k);predictive.push(beta(g.a,g.b,r));groups.forEach((x,i)=>samples[i].push(beta(g.a+x.passed,g.b+x.n-x.passed,r)));
 }
 return {schema:'constraint-hierarchical-beta/v1',seed,draws,gridPoints:grid.length,hyperprior:'Uniform discrete mean grid 0.01–0.99; log-spaced concentration 2–512',populationMean:average(means),populationMeanInterval:interval(means),concentrationMean:average(concentrations),newStratumPredictiveInterval:interval(predictive),groups:groups.map((g,i)=>({id:g.id,n:g.n,passed:g.passed,observed:g.passed/g.n,posteriorMean:average(samples[i]),credibleInterval:interval(samples[i])})),note:'Approximate grid posterior for one endpoint and grading protocol. Exchangeability, disjoint cases and representative sampling are user assertions. No automatic overwrite of measured quality or pooling across benchmarks.'};
}
