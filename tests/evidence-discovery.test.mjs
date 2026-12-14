import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCohorts,evidenceCoverage,discoveryShortlist,planCohort,attachRecord,cohortConstraints} from '../engine/evidence-cohort.js';
import {runCalculator} from '../engine/index.js';
import {createDecision,verifyDecision,decisionMarkdown} from '../assets/decision-artifact.js';
import {DEFAULT_CONSTRAINTS as C,DEFAULT_WORKLOAD as W} from '../data/models.js';
const weights={quality:.4,cost:.3,latency:.3};
const packs=['aider-evidence','livebench-evidence','publisher-cohort'].map(n=>JSON.parse(readFileSync(new URL('../data/'+n+'.json',import.meta.url))));
const ids=[...new Set(packs.flatMap(p=>p.records.flatMap(r=>r.catalog_ids)))];
const card=id=>({id,name:id,provider:'Test fixture',demo:false,input_price_per_million:1,output_price_per_million:2,quality_score:null,ttft_ms:null,output_tokens_per_second:null,context_window:128000,open_weights:false});
const models=[...ids,...Array.from({length:466-ids.length},(_,i)=>'fixture/unmatched-'+i)].map(card);
const template=packs[1].records.find(r=>r.catalog_ids.length);
const feed={source:{label:'Mock API fixture'},snapshot:{observed_at:'2026-12-14',content_sha256:'a'.repeat(64)},records:models.slice(0,150).map((m,i)=>({...template,id:'fixture-feed-'+i,checkpoint:m.id,catalog_ids:[m.id],match_kind:'provider_permaslug_association',quality:{dimension:'coding',score:70+i%25,evidence:{...template.quality.evidence,metric:'fixture index',unit:'index points',scale:'Fixture named scale',dataset_id:'fixture-set',dataset_version:'1',source_record_sha256:'a'.repeat(64)}}}))};
test('466-listing fixture reports distinct associations and excludes aliases; feed improves discovery coverage without inventing measurements',()=>{
 const t=[...models,models[0],{...card('openrouter/free'),is_router:true}];
 const historical=evidenceCoverage(packs,t), enriched=evidenceCoverage([...packs,feed],t);
 assert.equal(historical.total,466);assert.equal(historical.matched,ids.length);assert.equal(enriched.feed,150);assert.equal(enriched.matched,150);assert.equal(enriched.missing,316);assert.equal(enriched.total,466);
 const group=buildCohorts([feed],models).find(g=>g.matchedCount===150),plan=planCohort(group,models,[],W);
 assert.equal(plan.updates.length,150);assert.ok(plan.updates.every(m=>m.ttft_ms===null&&m.output_tokens_per_second===null&&m.quality_dimensions.coding.evidence.discovery_only));
 assert.equal(discoveryShortlist(plan,{...C,minQuality:0}).length,6);
});
test('feed attachment preserves native metric and cannot qualify even with timing estimates or legacy comparability disabled',async()=>{
 const group=buildCohorts([feed],models)[0],m=attachRecord({...models[0],ttft_ms:100,output_tokens_per_second:100},group.items[0]);
 const c=cohortConstraints({...C,minQuality:0},group),result=runCalculator([m],c,W,weights);
 assert.equal(result.success,true);assert.equal(result.rankedModels.length,0);assert.ok(result.evaluatedModels[0].unknownFields.includes('published_protocol_unverified'));
 const envelope=await createDecision({models:[m],constraints:c,workload:W,weights,title:'Named evidence fixture'});
 const restored=await verifyDecision(envelope);assert.equal(restored.sha256,envelope.sha256);const evidence=restored.snapshot.models[0].quality_dimensions.coding.evidence;
 assert.equal(evidence.discovery_only,true);assert.equal(evidence.comparison_required,true);assert.equal(evidence.metric,'fixture index');assert.match(decisionMarkdown(envelope),/fixture index/i);
});
test('new attached named metrics cannot bypass dataset/scale comparability by switching to legacy method',()=>{
 const g=buildCohorts([packs[1]],models).find(g=>g.uniqueCount>0),item=g.items.find(x=>x.record.catalog_ids.length),m=attachRecord({...card(item.record.catalog_ids[0]),ttft_ms:100,output_tokens_per_second:100},item);
 const other={...m,id:'fixture/other',quality_dimensions:{...m.quality_dimensions,[g.dimension]:{score:80,evidence:{...m.quality_dimensions[g.dimension].evidence,dataset_version:'different revision'}}}};
 const c=cohortConstraints({...C,minQuality:0},g);c.decisionMethod.requireComparable=false;
 const result=runCalculator([m,other],c,W,weights);assert.equal(result.rankedModels.length,0);
});

test('canonical slug from catalog permits an exact provisional feed association, not a fuzzy or router match',()=>{
 const m={...card('vendor/current-listing'),canonical_slug:models[0].id};
 const g=buildCohorts([feed],[m])[0];assert.equal(g.matchedCount,1);const r=planCohort(g,[m],[],W).updates[0];assert.equal(r.id,m.id);assert.equal(r.quality_dimensions.coding.evidence.discovery_only,true);assert.match(r.quality_dimensions.coding.evidence.catalog_mapping_note,/canonical_slug/);
 assert.equal(evidenceCoverage([feed],[{...m,canonical_slug:models[0].id+'-other'}]).matched,0);
});
