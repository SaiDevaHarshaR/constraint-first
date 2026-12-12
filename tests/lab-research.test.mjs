import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wilsonInterval,bootstrapMean,signTest,normalizeImportedRun,statisticsForRun,reviewAgreement,promptfooConfig} from '../assets/lab-research.js';

test('Wilson intervals reflect binomial uncertainty even at zero/all successes',()=>{
  const x=wilsonInterval(5,10);assert.ok(Math.abs(x.low-23.659)<.002);assert.ok(Math.abs(x.high-76.341)<.002);
  assert.ok(wilsonInterval(0,10).high>25);assert.ok(wilsonInterval(10,10).low<75);assert.equal(wilsonInterval(0,0),null);
});
test('Seeded bootstrap repeats exactly and refuses one-sample confidence claims',()=>{
  assert.deepEqual(bootstrapMean([0,50,100,80]),bootstrapMean([0,50,100,80]));assert.equal(bootstrapMean([90]),null);
  const x=bootstrapMean([0,100]);assert.equal(x.low,0);assert.equal(x.high,100);assert.equal(x.seed,12007);
});
test('Two-sided sign test removes ties by accepting wins/losses only',()=>{
  assert.equal(signTest(0,0),null);assert.equal(signTest(4,4),1);assert.equal(signTest(6,0),.03125);
});
const cases=[
  {prompt:'2+2',reference:'4',grading:'exact',results:[{model:'a',answer:' 4 \n'},{model:'b',answer:'5'}]},
  {prompt:'3+3',reference:'6',grading:'exact',results:[{model:'a',answer:'6'},{model:'b',answer:'6'}]},
  {prompt:'5+5',reference:'10',grading:'exact',results:[{model:'a',answer:'10'},{model:'b',answer:'',success:false}]}
];
test('Imported exact answers are rescored, missing/failed responses never score zero',()=>{
  const run=normalizeImportedRun({cases});assert.equal(run.summary.find(r=>r.model==='a').mean_quality,100);
  const b=run.summary.find(r=>r.model==='b');assert.equal(b.mean_quality,50);assert.equal(b.completed,2);assert.equal(b.eligible_for_ranking,false);
  assert.equal(run.cases[2].results[1].quality_score,null);assert.equal(run.source,'imported_answers');
  const p=statisticsForRun(run).pairs[0];assert.equal(p.n,2);assert.equal(p.wins,1);assert.equal(p.ties,1);assert.equal(p.losses,0);assert.equal(p.win_share,.75);
});
test('Imported identities are preserved and duplicate per-case model answers rejected',()=>{
  const run=normalizeImportedRun({cases:[{prompt:'x',reference:'y',grading:'human',results:[{requested_model:'requested',model:'actual',answer:'y'}]}]});
  assert.deepEqual(run.summary[0].effective_models,['actual']);assert.equal(run.summary[0].mean_quality,null);
  assert.throws(()=>normalizeImportedRun({cases:[{prompt:'x',reference:'y',results:[{model:'a',answer:'y'},{model:'a',answer:'y'}]}]}),/unique model/);
});
test('Agreement uses paired review revisions and does not call constant labels reliable',()=>{
  const reviews=[{reviewer:'one',model_id:'a',case_index:0,score:10,label:'fail'},{reviewer:'one',model_id:'a',case_index:0,score:100,label:'pass'},
    {reviewer:'one',model_id:'a',case_index:1,score:0,label:'fail'},{reviewer:'two',model_id:'a',case_index:0,score:100,label:'pass'},{reviewer:'two',model_id:'a',case_index:1,score:0,label:'fail'}];
  const a=reviewAgreement(reviews,normalizeImportedRun({cases}));assert.equal(a.pairs[0].kappa,1);assert.equal(a.pairs[0].n,2);assert.equal(a.calibration[0].n,0);assert.equal(a.latest.length,4);
  assert.equal(reviewAgreement(reviews.map(r=>({...r,label:'pass'})),{cases:[]}).pairs[0].kappa,null);
});
test('Promptfoo export binds explicit endpoints and never invents a paid grader/key',()=>{
  const data={name:'math',cases:[{prompt:'2+2',reference:'4',grading:'exact'}]};const cfg=promptfooConfig(data,['vendor/fixed:free']);
  assert.equal(cfg.providers[0].id,'openrouter:vendor/fixed:free');assert.equal(cfg.providers[0].config.apiKeyEnvar,'OPENROUTER_API_KEY');assert.equal(cfg.tests[0].assert[0].type,'equals');assert.equal(cfg.sharing,false);assert.equal(cfg.providers[0].config.apiKey,undefined);
  assert.throws(()=>promptfooConfig({...data,cases:[{...data.cases[0],grading:'judge'}]},['vendor/fixed:free']),/explicit judge/);
  assert.throws(()=>promptfooConfig({...data,cases:[{...data.cases[0],grading:'human'}]},['vendor/fixed:free']),/Human-only/);
  const mixed=promptfooConfig({...data,cases:[...data.cases,{...data.cases[0],grading:'human'}]},['vendor/fixed:free']);assert.equal(mixed.tests.length,1);assert.equal(mixed.metadata.manual_review_cases.length,1);
});
test('Subjective judge means do not acquire an exact-match significance claim',()=>{
  const data=normalizeImportedRun({cases:[{prompt:'x',reference:'y',grading:'judge',results:[{model:'a',answer:'y',quality_score:90},{model:'b',answer:'z',quality_score:50}]},{prompt:'p',reference:'q',grading:'judge',results:[{model:'a',answer:'q',quality_score:95},{model:'b',answer:'r',quality_score:30}]}]});
  const pair=statisticsForRun(data).pairs[0];assert.equal(pair.p_holm,null);assert.equal(pair.exact_n,0);assert.equal(pair.n,2);assert.ok(pair.interval);
});

test('Imported pending scores and non-boolean success flags cannot become completed evidence',()=>{
  const run=normalizeImportedRun({cases:[{prompt:'x',reference:'y',grading:'judge',results:[{model:'a',answer:'y',quality_score:90,evaluation_status:'pending'}]}]});assert.equal(run.summary[0].mean_quality,null);
  assert.throws(()=>normalizeImportedRun({cases:[{prompt:'x',reference:'y',grading:'judge',results:[{model:'a',answer:'y',success:'false'}]}]}),/success must/);
});
