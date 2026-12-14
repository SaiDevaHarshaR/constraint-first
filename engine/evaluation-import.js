/** Offline evaluation artifact importer. No network calls or prompt uploads. */
const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function parseCSV(text){
 if(typeof text!=='string'||text.length>4_000_000)throw Error('CSV must be text smaller than 4 MB.');
 const rows=[],row=[];let val='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){val+='"';i++;}else if(c==='"')quoted=false;else val+=c;}
  else if(c==='"'){if(val!=='')throw Error('Unexpected quote in CSV.');quoted=true;}
  else if(c===','){row.push(val);val='';}
  else if(c==='\n'||c==='\r'&&text[i+1]!=='\n'){row.push(val);val='';if(row.some(x=>x.trim()))rows.push(row.splice(0));else row.length=0;}
  else if(c==='\r')continue;
  else val+=c;
 }
 if(quoted)throw Error('Unterminated quoted field.');row.push(val);if(row.some(x=>x.trim()))rows.push(row);
 if(rows.length<2)throw Error('CSV needs a header and at least one record.');
 const h=rows.shift().map(x=>x.trim().toLowerCase());if(new Set(h).size!==h.length)throw Error('Duplicate CSV headers.');
 return rows.map((r,i)=>{if(r.length!==h.length)throw Error(`CSV row ${i+2} has ${r.length} fields; expected ${h.length}.`);return Object.fromEntries(h.map((key,j)=>[key,r[j].trim()]));});
}
export function wilsonInterval(passed,total){if(!Number.isInteger(total)||total<=0||!Number.isInteger(passed)||passed<0||passed>total)throw Error('Invalid pass counts');const z=1.959963984540054,p=passed/total,den=1+z*z/total,c=(p+z*z/(2*total))/den,r=z*Math.sqrt(p*(1-p)/total+z*z/(4*total*total))/den;return {low:Math.max(0,(c-r)*100),high:Math.min(100,(c+r)*100),method:'Wilson score interval',confidence:0.95,assumptions:'One binary grading outcome per unique, independently sampled case; no claim of cross-task generalization.'};}
function nearestRank(sorted,p){return sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];}
/** Required columns: case_id,passed,latency_ms; one cohort per import. */
export function analyzeEvaluationCSV(text,{modelId,scale,sourceUrl,observedAt,runId}={}){
 if(!modelId||typeof modelId!=='string'||modelId.length>200)throw Error('Choose a model identity.');
 if(!scale||typeof scale!=='string'||scale.length>120)throw Error('Name the versioned dataset and quality scale.');
 try{if(new URL(sourceUrl).protocol!=='https:')throw Error();}catch{throw Error('Use an HTTPS benchmark or run source URL.');}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(observedAt||'')||Number.isNaN(Date.parse(observedAt))||Date.parse(observedAt)>Date.now())throw Error('Provide the actual measurement date (YYYY-MM-DD).');
 if(!runId||String(runId).length>120)throw Error('Provide a run ID.');
 const rows=parseCSV(text);if(rows.length>10000)throw Error('Limit to 10,000 cases per import.');
 const seen=new Set(),latencies=[];let passes=0;
 for(const [i,r] of rows.entries()){
  if(!r.case_id||seen.has(r.case_id))throw Error(`Duplicate or missing case_id in row ${i+2}.`);seen.add(r.case_id);
  if(r.passed!=='0'&&r.passed!=='1')throw Error(`Row ${i+2}: passed must be 0 or 1.`);
  passes+=Number(r.passed);
  if(r.latency_ms){const n=Number(r.latency_ms);if(!finite(n)||n<0||n>3_600_000)throw Error(`Row ${i+2}: invalid latency_ms.`);latencies.push(n/1000);}
 }
 if(rows.length<30)throw Error('At least 30 independently graded cases are required for the quality evidence import.');
 latencies.sort((a,b)=>a-b);
 const interval=wilsonInterval(passes,rows.length),time=latencies.length>=100?{p50_seconds:nearestRank(latencies,.5),p95_seconds:nearestRank(latencies,.95),n:latencies.length,method:'Empirical nearest-rank, successful or failed graded cases included if timings supplied'}:null;
 return {schema:'constraint-local-evaluation/v1',model_id:modelId,run_id:String(runId),dataset_scale:scale,source_url:sourceUrl,observed_at:observedAt,total_cases:rows.length,passed_cases:passes,quality_score:100*passes/rows.length,interval,latency_distribution:time,latency_note:time?'Cohort descriptive percentiles, not endpoint SLA; workload/load strata must be attached separately before ranking.':`Only ${latencies.length} timed samples; 100 required for descriptive P95.`,limitations:['CSV comes from the user; its truth and representativeness are not independently verified.','Source URL is a provenance reference, not an automatic verification.','Binary case outcomes require a declared rubric; correlated cases may invalidate Wilson coverage.','Latency distribution is not added to model ranking without matching workload, endpoint and load conditions.']};
}
