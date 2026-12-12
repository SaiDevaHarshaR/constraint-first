import test from 'node:test';
import assert from 'node:assert/strict';
import {attachPublicBenchmark} from '../assets/benchmark-library.js';

const model={id:'fixture/fixed-checkpoint',name:'Explicit UI test fixture',quality_score:null,input_price_per_million:2,output_tokens_per_second:30,quality_dimensions:{safety:{score:70,evidence:{scale:'fixture-safety'}}}};
const record={id:'fixture-benchmark',checkpoint:'fixed-checkpoint',catalog_ids:[model.id],quality:{score:75,dimension:'coding',evidence:{scale:'fixture-coding-v1',date:'2025-04-01',n:40,source_url:'https://example.test/source',method:'Explicit test fixture, not model evidence',ci_low:60,ci_high:85,confidence_level:.95,endpoint_verified:true}}};
test('A public result preserves source measurement date and never certifies a hosted endpoint',()=>{
  const result=attachPublicBenchmark(model,record,{observed_at:'2026-12-12T10:00:00Z',content_sha256:'a'.repeat(64),origin:'bundled'});
  assert.equal(result.quality_dimensions.coding.evidence.date,'2025-04-01');assert.equal(result.quality_dimensions.coding.evidence.endpoint_verified,false);
  assert.equal(result.quality_dimensions.coding.evidence.retrieval.observed_at,'2026-12-12T10:00:00Z');assert.equal(result.quality_dimensions.coding.evidence.n,40);
  assert.equal(result.output_tokens_per_second,30);assert.equal(result.input_price_per_million,2);assert.equal(result.quality_score,null);assert.deepEqual(result.quality_dimensions.safety,model.quality_dimensions.safety);
  assert.equal(model.quality_dimensions.coding,undefined);assert.equal(record.quality.evidence.endpoint_verified,true);
});
test('Similar model names and unmapped free aliases cannot inherit a benchmark',()=>{
  assert.throws(()=>attachPublicBenchmark({...model,id:model.id+':free'},record),/exact catalog ID/);
  assert.throws(()=>attachPublicBenchmark(model,{...record,catalog_ids:[]}),/exact catalog ID/);
});
test('Missing scale and nonfinite public scores fail before mutating a model',()=>{
  assert.throws(()=>attachPublicBenchmark(model,{...record,quality:{...record.quality,score:NaN}}),/incomplete/);
  assert.throws(()=>attachPublicBenchmark(model,{...record,quality:{...record.quality,evidence:{}}}),/incomplete/);
});
