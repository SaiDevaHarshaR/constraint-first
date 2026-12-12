import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditModelEvidence,auditWorkspace} from '../engine/trust-audit.js';
const date='2026-12-12T00:00:00Z';
const model={id:'provider/model',name:'Real model',input_price_per_million:2,output_price_per_million:8,pricing_source_url:'https://provider.example/pricing',observed_at:'2026-12-11',quality_score:84,quality_evidence:{kind:'exact_match',scale:'support-v1/exact',source_url:'https://provider.example/benchmark',method:'exact match',date:'2026-12-11',n:100,ci_low:76,ci_high:91,ci_method:'Wilson'},latency_mode:'observed_workload',latency_evidence:{mean_response_seconds:2.1,n:120,source:'https://provider.example/probe',date:'2026-12-11',workload_scope:{avgResponseTokens:100,concurrency:4}}};
test('Complete documentation is not a production certification',()=>{const r=auditModelEvidence(model,{now:date});assert.equal(r.ready,true);assert.match(r.notice,/not independent validation/);});
test('Fictional models never pass documentation readiness',()=>{const r=auditModelEvidence({...model,demo:true},{now:date});assert.equal(r.ready,false);assert.ok(r.missing.includes('not_demo'));});
test('Missing quality provenance never becomes ready',()=>{const r=auditModelEvidence({...model,quality_evidence:{}},{now:date});assert.ok(r.missing.includes('quality_source'));assert.ok(r.missing.includes('quality_samples'));assert.ok(r.missing.includes('quality_interval'));});
test('Provider listing without benchmark evidence remains unverified',()=>{const r=auditModelEvidence({id:'provider/new',name:'Listing',input_price_per_million:1,output_price_per_million:1,pricing_source_url:'https://provider.example/pricing',observed_at:'2026-12-11',quality_score:null,ttft_ms:null},{now:date});assert.equal(r.ready,false);assert.ok(r.missing.includes('quality'));assert.ok(r.missing.includes('measured_latency'));});
test('Stale observations get flagged',()=>{const r=auditModelEvidence({...model,observed_at:'2024-01-01'},{now:date,maxAgeDays:90});assert.ok(r.missing.includes('pricing_fresh'));});
test('Workspace summary never fabricates readiness',()=>{const summary=auditWorkspace([model,{...model,id:'demo',demo:true}],{now:date});assert.equal(summary.total,2);assert.equal(summary.ready,1);assert.equal(summary.blocked,1);});
test('Empty workspace is not decision ready',()=>{const r=auditWorkspace([],{now:date});assert.equal(r.ready,0);assert.equal(r.total,0);});

test('Future observations are not fresh',()=>{const r=auditModelEvidence({...model,observed_at:'2028-01-01'},{now:date});assert.ok(r.missing.includes('pricing_fresh'));});
test('Low-sample mean is not a measured service SLA',()=>{const r=auditModelEvidence({...model,latency_evidence:{...model.latency_evidence,n:2}},{now:date});assert.ok(r.missing.includes('measured_latency'));});

test('Dimensional evidence is required on the selected axis',()=>{const m={...model,quality_dimensions:{coding:{score:90,evidence:{...model.quality_evidence,scale:'coding-v1'}}}};const matched=auditModelEvidence(m,{now:date,dimension:'coding'});const different=auditModelEvidence(m,{now:date,dimension:'safety'});assert.equal(matched.ready,true);assert.ok(different.missing.includes('quality'));});
