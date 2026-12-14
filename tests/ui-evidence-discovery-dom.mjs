import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRootHarness} from './root-dom-harness.mjs';
const paths=['aider-evidence','livebench-evidence','publisher-cohort'];
const payloads=Object.fromEntries(paths.map(n=>['/data/'+n+'.json',JSON.parse(readFileSync(new URL('../data/'+n+'.json',import.meta.url)))]));
const template=payloads['/data/livebench-evidence.json'].records.find(r=>r.catalog_ids.length);
const cards=Array.from({length:466},(_,i)=>({id:'fixture/model-'+i,name:'Catalog fixture '+i,provider:'Fixture',demo:false,context_window:128000,input_price_per_million:1,output_price_per_million:2,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:false}));
const feed={source:{label:'Test feed'},snapshot:{content_sha256:'a'.repeat(64)},records:cards.slice(0,150).map((m,i)=>({...template,id:'fixture-'+i,checkpoint:m.id,catalog_ids:[m.id],match_kind:'provider_permaslug_association',quality:{dimension:'coding',score:70+i%20,evidence:{...template.quality.evidence,metric:'fixture coding index',unit:'index points',scale:'Fixture index',dataset_id:'fixture',dataset_version:'1',source_record_sha256:'a'.repeat(64)}}}))};
const h=await createRootHarness({fetchOverride:({pathname,response})=>payloads[pathname]?response(payloads[pathname]):pathname==='/evidence/library'?response({payloads:[...Object.values(payloads),feed],sources:[{source:'Fixture API',status:'mocked',count:150}]}):pathname==='/models'?response({models:cards,count:cards.length,fetched_at:'2026-12-14'}):null});
try{
 const {$,byText,tick,storage,input,requests}=h;await tick();await tick();const state=()=>JSON.parse(storage.get('constraint.workspace.v9'));
 assert.equal($('cohort-evidence-panel').open,false,'large association panel is collapsed by default');
 assert.match($('discovery-coverage').textContent,/150 \/ 466/);assert.match($('starter-status').textContent,/Automatically loaded 6/);assert.equal(state().models.length,6);assert.equal(state().shortlist.length,6);assert.equal(state().constraints.minQuality,80);assert.equal(state().constraints.budget,100);assert.equal(state().constraints.maxLatency,5);assert.equal(state().discoveryInitialized,true);assert.ok(state().models.every(m=>!m.demo&&m.ttft_ms===null&&m.quality_dimensions.coding.evidence.discovery_only));
 assert.match($('recommendation-content').textContent,/Validate your shortlist/);assert.match($('recommendation-content').textContent,/6 candidates ready for verification/);assert.match($('recommendation-content').textContent,/0 fully eligible/);
 assert.equal(requests.some(x=>['/jobs','/measurements/latency','/guest/compare','/compare'].includes(x.pathname)),false);
 await $('start-public-benchmarks').click();await tick();assert.equal($('cohort-evidence-panel').open,true);assert.equal($('association-results').querySelectorAll('tbody tr').length,8);assert.match($('association-results').textContent,/1–8 of 150/);await byText($('association-results'),'Next').click();assert.match($('association-results').textContent,/9–16 of 150/);
 input('association-search','fixture/model-0');assert.equal($('association-results').querySelectorAll('tbody tr').length,1);
 const button=byText($('association-results'),'Attach & re-rank');assert.ok(button);await button.click();await tick();assert.equal(state().models.length,7);assert.ok(state().models.some(m=>m.id==='fixture/model-0'));assert.equal(state().constraints.qualityScale,'Fixture index');assert.match($('candidate-rows').textContent,/fixture coding index/);
 await byText($('provisional-recommendation'),'Validate on golden set').click();await tick();assert.equal($('evaluations-view').hidden,false);
 console.log('PASS zero-click shortlist, exact 150/466 fixture coverage, unchanged limits, bounded pagination/search, single-row attach, and direct golden-set validation.');
}finally{h.cleanup();}
