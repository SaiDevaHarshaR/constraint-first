import test from 'node:test';
import assert from 'node:assert/strict';
import {costBreakdown, runCalculator, sensitivityCosts} from '../engine/index.js';
import {SAMPLE_MODELS, DEFAULT_CONSTRAINTS as C, DEFAULT_WORKLOAD as W} from '../data/models.js';
const model={...SAMPLE_MODELS[0], input_price_per_million:2, output_price_per_million:8,cached_read_price_per_million:.5,cached_write_price_per_million:3,batch_input_price_per_million:1,batch_output_price_per_million:4,request_price_usd:0};
test('Advanced costs preserve baseline and separately charge cache, batch, overhead, retries',()=>{
  const w={inputTokens:1000000,outputTokens:1000000,avgResponseTokens:100,requests:10000,extraInputPerRequest:100,cacheReadPct:25,cacheWritePct:25,batchPct:50,retryPct:20,extraFeePerRequest:.001};
  const r=costBreakdown(model,w);
  // 2.4M billed input, 1.2M billed output; 1.2M realtime input, 1.2M batch.
  assert.deepEqual(r.missing,[]); assert.equal(r.billedInput,2400000);assert.ok(Math.abs(r.total-22.65)<1e-8,r.total);
});
test('Unknown cache or batch rates never become zero-priced discounts',()=>{
  const m={...model,cached_read_price_per_million:null,batch_input_price_per_million:null};
  assert.equal(costBreakdown(m,{...W,cacheReadPct:30}).total,null);assert.equal(costBreakdown(m,{...W,batchPct:50}).total,null);
  assert.equal(runCalculator([m],C,{...W,cacheReadPct:30}).rankedModels.length,0);
});
test('Cache shares may not exceed 100 percent and 100 percent cache read works',()=>{
  assert.equal(runCalculator([model],C,{...W,cacheReadPct:60,cacheWritePct:41}).success,false);
  assert.equal(costBreakdown(model,{...W,cacheReadPct:100}).total,13);
});
test('Volume sensitivity scales tokens and request fees together',()=>{
  const m={...model,request_price_usd:.001};const r=sensitivityCosts(m,{...W,requests:1000});assert.deepEqual(r.map(x=>Math.round(x.cost*100)/100),[23.2,29,34.8]);
});
test('Explicit quality scale prevents comparing incompatible evidence',()=>{
  const m={...model,demo:false,quality_evidence:{scale:'set B'}};const r=runCalculator([m],{...C,qualityScale:'set A'},W);assert.equal(r.rankedModels.length,0);assert.ok(r.unknownModels[0].unknownFields.includes('quality_scale'));assert.equal(r.unknownModels[0].relaxations.quality,null);
});
test('300 eligible records remain deterministic',()=>{
  const models=Array.from({length:300},(_,i)=>({...model,id:'fixture/'+i,quality_score:90+i/100,ttft_ms:100+i,output_tokens_per_second:50}));const start=performance.now();const r=runCalculator(models,{...C,budget:1000,maxLatency:20},W);const elapsed=performance.now()-start;assert.equal(r.rankedModels.length,300);assert.equal(r.paretoFrontier.length,300);console.log(`300-record engine test (not browser timing): ${elapsed.toFixed(1)} ms`);
});
test('Unspecified or incompatible real scales cannot silently rank together',()=>{
  const a={...model,id:'real/a',demo:false,quality_evidence:{scale:'dataset A'}};
  const b={...a,id:'real/b',quality_evidence:{scale:'dataset B'}};
  assert.equal(runCalculator([a,b],C,W).scaleConflict,true);
  assert.equal(runCalculator([a,b],C,W).rankedModels.length,0);
  assert.equal(runCalculator([a,b],{...C,qualityScale:'dataset A'},W).rankedModels[0].model.id,'real/a');
});
