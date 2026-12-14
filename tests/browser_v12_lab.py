"""V15 offline native Chromium tests: no HTTP navigation or provider calls.
The historical fixture filename is retained for existing scripts.
"""
from pathlib import Path
import json, re, os
from playwright.sync_api import sync_playwright, expect
from browser_diagnostics import capture_failure, assert_mobile_width
ROOT=Path(__file__).resolve().parents[1]
css='\n'.join((ROOT/f).read_text() for f in ['style.css','lab.css'])
research=(ROOT/'assets/lab-research.js').read_text();exports=re.findall(r'^export (?:async )?(?:const|function|class) (\w+)',research,re.M)
stats=re.sub(r'^export ','',(ROOT/'engine/statistical-design.js').read_text(),flags=re.M)
research='window.LabResearch=(()=>{'+stats+'\n'+re.sub(r'^import[^\n]+\n','',re.sub(r'^export ','',research,flags=re.M),flags=re.M)+'\nreturn {'+','.join(exports)+'};})();'
lab=(ROOT/'lab.js').read_text().replace("import { initResearchLab, normalizeImportedRun, latencyProfileFromProbe, evaluationEvidenceSummary } from './assets/lab-research.js';","const {initResearchLab,normalizeImportedRun,latencyProfileFromProbe,evaluationEvidenceSummary}=window.LabResearch;")
lab=re.sub(r'^export ','',lab,flags=re.M)
fixture=r'''
const memory=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)}});
window.reviewPosts=[];window.keyPosts=[];window.reviewRevision=0;window.reviewRows=[];
window.fixtureModel={id:'fixture/free-endpoint:free',name:'Endpoint fixture (test only)',provider:'Fixture',demo:false,executable:true,free_to_run:true,is_router:false,input_price_per_million:0,output_price_per_million:0,request_price_usd:0};
window.fetch=async(url,options={})=>{const path=new URL(url).pathname;const body=options.body?JSON.parse(options.body):null;let data;
if(path==='/health')data={key_configured:false,version:'15.0'};
else if(path==='/models')data={models:[window.fixtureModel],count:1,fetched_at:'2026-12-12T00:00:00Z'};
else if(path==='/datasets')data=[];
else if(path==='/teams')data={teams:[]};
else if(path==='/account/provider-key'){if(body)window.keyPosts.push(body);data={configured:window.keyPosts.length>0,storage_available:true,last_four:'test'};}
else if(path==='/account/spend')data={known_cost_usd:.125,missing_cost_calls:1,alert:false};
else if(path==='/runs'&&body){window.savedRun=body.result;data={id:'run-fixture',result:body.result};}
else if(path==='/runs')data={runs:[{id:'run-fixture',created_at:'2026-12-12T00:00:00Z'}]};
else if(path==='/runs/run-fixture')data={id:'run-fixture',result:window.savedRun};
else if(path==='/runs/run-fixture/reviews'){if(body){window.reviewPosts.push(body);window.reviewRevision++;window.reviewRows.push({...body,rater_id:'account-fixture',revision:window.reviewRevision});}data={reviews:window.reviewRows,current_rater_id:'account-fixture',agreement:{pairs:[]},calibration:[]};}
else if(path==='/runs/run-fixture/statistics')data={models:[{model:'fixture/candidate-a',n:6,mean:100,bootstrap_ci:{low:100,high:100},missing_cases:0}]};
else throw Error('Unexpected offline request: '+path);
return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
};
'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage'])
    def setup(guest):
        page=browser.new_page(viewport={'width':1300,'height':1000},reduced_motion='reduce');page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<html data-theme="dark"><head><style>'+css+'</style></head><body><main><section id="playground-view"></section><section id="evaluations-view"></section></main></body></html>',wait_until='domcontentloaded')
        page.add_script_tag(content=fixture);page.add_script_tag(content=research);page.add_script_tag(content='(()=>{'+lab+'\nwindow.lab=initLab({guestMode:'+('true' if guest else 'false')+',onToast:()=>{}});})();')
        return page,errors
    page,errors=setup(True);q=page.locator
    with capture_failure(page,'v15-lab-guest'):
        expect(q('#eval-save')).to_be_enabled();q('#eval-name').fill('Guest math')
        q('[data-case-field="prompt"]').fill('2 + 2?');q('[data-case-field="reference"]').fill('4');q('[data-case-field="grading"]').select_option('exact')
        q('#eval-save').click();expect(q('#eval-status')).to_contain_text('v1 in this browser');expect(q('#eval-dataset')).to_be_enabled()
        q('#eval-edit-selected').click();q('[data-case-field="prompt"]').fill('2 plus 2?');q('#eval-save').click();expect(q('#eval-status')).to_contain_text('v2 in this browser')
        q('#evaluation-step-review').click();q('#review-build').click();q('#review-model-id').fill('local/my-system');q('[data-answer-case="0"]').fill('4');q('#review-grade').click();expect(q('#bench-results')).to_contain_text('100');expect(q('#review-run-header')).to_contain_text('Review imported answers');expect(q('#review-statistics')).to_contain_text('Wilson')
        q('#evaluation-step-review').click();q('#review-fixture').click();expect(q('#review-run-header')).to_contain_text('Fictional review exercise');expect(q('#review-statistics')).to_contain_text('Paired win-rate matrix')
        q('#review-human-panel>summary').click();q('#review-score').fill('100');q('#review-label').select_option('pass');q('#review-save-local').click();q('#review-response').select_option('1:0');q('#review-score').fill('0');q('#review-label').select_option('fail');q('#review-save-local').click();q('#review-rater').fill('Reviewer 2');q('#review-response').select_option('0:0');q('#review-score').fill('100');q('#review-label').select_option('pass');q('#review-save-local').click();q('#review-response').select_option('1:0');q('#review-score').fill('0');q('#review-label').select_option('fail');q('#review-save-local').click();expect(q('#review-agreement')).to_contain_text('100%');expect(q('#review-agreement')).to_contain_text('Cohen')
        q('#lab-load').click();expect(q('#lab-catalog-meta')).to_contain_text('2026-12-12')
        assert page.evaluate('lab.prepareBenchmark(window.fixtureModel)') is True;expect(q('#eval-run')).to_be_disabled();expect(q('#eval-model-names')).to_contain_text('Endpoint fixture')
        staged=page.evaluate('''lab.prepareValidation({model:window.fixtureModel,source:'decision',decisionId:'fixture-decision',decisionSha256:'b'.repeat(64),dataset:{id:'fixture-set',version:3,name:'Explicit real-output fixture',cases:[{prompt:'2+2?',reference:'4',grading:'exact'}]}})''')
        assert staged['status']=='local_ready';expect(q('#review-model-id')).to_have_value('fixture/free-endpoint:free');expect(q('#validation-origin')).to_contain_text('bbbbbbbb');expect(q('[data-answer-case="0"]')).to_have_value('')
        q('[data-answer-case="0"]').fill('4');q('#review-grade').click();expect(q('#lab-evidence-panel')).to_be_visible();expect(q('#evidence-completion')).to_contain_text('1');expect(q('#review-statistics')).to_contain_text('Wilson')
        staged=page.evaluate('''lab.prepareShortlistValidation({models:[window.fixtureModel,{...window.fixtureModel,id:'fixture/second-endpoint:free',name:'Second fixed endpoint fixture'}],source:'decision',decisionId:'shortlist-fixture',decisionSha256:'d'.repeat(64),dataset:{id:'same-set-fixture',version:2,content_sha256:'c'.repeat(64),name:'Same set for every endpoint',cases:[{prompt:'2+2?',reference:'4',grading:'exact'}]}})''')
        assert staged['status']=='local_ready' and len(staged['model_ids'])==2
        expect(q('#review-answer-model option')).to_have_count(2);q('[data-answer-case="0"]').fill('4');q('#review-answer-model').select_option('fixture/second-endpoint:free');expect(q('[data-answer-case="0"]')).to_have_value('')
        q('[data-answer-status="0"]').select_option('failed');q('#review-measured-at').fill('2026-12-01T10:00');q('#review-measurement-source').fill('Explicit supplied fixture output');q('#review-grade').click();q('#evidence-apply-model').select_option('fixture/second-endpoint:free');expect(q('#evidence-apply')).to_be_disabled();expect(q('#evidence-candidate-readiness')).to_contain_text('1 failed');q('#evidence-apply-model').select_option('fixture/free-endpoint:free');expect(q('#evidence-apply')).to_be_enabled();expect(q('#evidence-candidate-readiness')).to_contain_text('95% interval')
        measured=page.evaluate('lab.prepareMeasurement(window.fixtureModel)');assert measured['status']=='import_ready';expect(q('#measure-run')).to_be_disabled();expect(q('#measure-status')).to_contain_text('no calls were started')
        page.set_viewport_size({'width':390,'height':844});assert_mobile_width(page,'guest supplied-output shortlist and timing controls')
        q('#evaluation-step-validate').click();assert_mobile_width(page,'guest validation origin with full 64-character decision hash')
        q('#evaluation-step-review').click();assert_mobile_width(page,'guest results review and statistics');assert not errors,errors;page.close()
    page,errors=setup(False);q=page.locator
    with capture_failure(page,'v15-lab-signed'):
        q('#lab-key-settings>summary').click();q('#lab-key-refresh').click();expect(q('#lab-spend-status')).to_contain_text('$0.13');expect(q('#lab-spend-status')).to_contain_text('unknown charges: 1');q('#lab-provider-key').fill('fixture-not-a-real-key-test');q('#lab-key-save').click();expect(q('#lab-provider-key')).to_have_value('');expect(q('#lab-key-status')).to_contain_text('Encrypted on the server');assert page.evaluate('keyPosts.length')==1
        assert not page.evaluate("[...memory.values()].some(v=>v.includes('fixture-not-a-real-key-test'))")
        q('#evaluation-step-review').click();q('#review-fixture').click();q('#review-run-header button').click();expect(q('#review-run-header')).to_contain_text('run-fixture');q('#review-human-panel>summary').click();q('#review-score').fill('95');q('#review-save-server').click();expect(q('#review-save-status')).to_contain_text('Private review saved');q('#review-score').fill('96');q('#review-save-server').click();page.wait_for_function('reviewPosts.length === 2 && reviewRows.length === 2');expect(q('#review-save-status')).to_contain_text('Private review saved');assert page.evaluate('reviewPosts.map(x=>x.expected_revision)')==[0,1]
        expect(q('#review-agreement')).to_contain_text('Server analysis');assert not errors,errors
    browser.close();print('PASS: V15 guest dataset versions, supplied-answer grading, intervals/win matrix, local review claims, exact shortlist validation with failed cases, mobile width, provider key clears/no browser storage, private review revisions.')
