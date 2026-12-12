from pathlib import Path
import re, os
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]; OUT=Path(os.getenv('UI_QA_OUTPUT',str(ROOT/'qa-previews'))); OUT.mkdir(parents=True,exist_ok=True)
html=(ROOT/'index.html').read_text()
html=re.sub(r'<link rel="stylesheet" href="([^"?]+)(?:\?[^" ]+)?">',lambda m:'<style>'+ (ROOT/m[1]).read_text()+'</style>',html)
html=re.sub(r'<script[^>]*src="[^"]+"[^>]*></script>','',html)
html=html.replace('</head>','<meta name="workspace-mode" content="guest"></head>')
# Offline fixture: same app source, native browser DOM, CSS and pointer events, no HTTP navigation or external calls.
module_files=['engine/index.js','data/models.js','engine/ui-state.js','charts.js','assets/onboarding.js','lab.js']
modules=[]
for i,file in enumerate(module_files):
    src=(ROOT/file).read_text(); exports=re.findall(r'^export (?:async )?(?:const|function|class) (\w+)',src,re.M)
    src=re.sub(r'^export ', '',src,flags=re.M)
    modules.append(f'window._fixtureModule{i}=(()=>{{\n{src}\nreturn {{{",".join(exports)}}};\n}})();')
app=(ROOT/'app.js').read_text()
for i,file in enumerate(module_files):
    app=re.sub(r"import (\{[^}]+\}) from '\./"+re.escape(file)+r"(?:\?[^']*)?';",lambda m:f'const {m[1]} = window._fixtureModule{i};',app)
assert not re.search(r'^import ',app,re.M)
fixture='''const memory = new Map(); Object.defineProperty(window,'localStorage',{value:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)}}); window.fetch=async url=>{const path=new URL(url).pathname;if(path==='/health')return new Response(JSON.stringify({status:'running',version:'11.7',account_mode:'multi',guest:true,key_configured:false}));if(path==='/models')return new Response(JSON.stringify({count:1,stale:false,fetched_at:'2026-12-12T00:00:00Z',models:[{id:'test/model:free',name:'Real catalog fixture',provider:'Test',context_window:64000,input_price_per_million:0,output_price_per_million:0,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:null,demo:false,free_to_run:true,executable:true,pricing_source:'OpenRouter public model API',observed_at:'2026-12-12T00:00:00Z'}]}));throw Error('Offline fixture: '+path);};'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or ('/usr/bin/chromium' if Path('/usr/bin/chromium').exists() else None),args=['--no-sandbox','--disable-dev-shm-usage']); page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='reduce');page.set_default_timeout(4000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(html,wait_until='domcontentloaded');page.add_script_tag(content=fixture);page.add_script_tag(content=(ROOT/'assets/theme.js').read_text());page.add_script_tag(content='\n'.join(modules));page.add_script_tag(content='(()=>{\n'+app+'\n})();');q=page.locator
    expect(q('#candidate-rows tr')).to_have_count(0);expect(q('#recommendation-content')).to_contain_text('Add your first model')
    expect(q('#restore-demos')).to_be_visible();q('#restore-demos').click();expect(q('.recommendation-title')).to_contain_text('Atlas');q('#budget').fill('40');expect(q('.recommendation-title')).to_contain_text('Nova');expect(q('tr[data-model-id="demo/atlas"] .candidate-reasons')).to_contain_text('Budget: $5 over')
    q('#chart-host .chart-point[aria-label^="Atlas"]').hover();expect(q('.chart-tooltip')).to_contain_text('Budget: $5 over');page.mouse.move(1,1)
    q('#cost-assumptions summary').click();q('#assume-retryPct').fill('20');expect(q('.recommendation-title')).to_contain_text('Nova');expect(q('tr[data-model-id="demo/nova"]')).to_contain_text('$33.6')
    q('#assume-retryPct').fill('0');q('#assume-cacheReadPct').fill('20');expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');q('#assume-cacheReadPct').fill('0');q('#cost-assumptions summary').click()
    q('#candidate-filter').select_option('fit');expect(q('#candidate-rows tr')).to_have_count(1);q('#candidate-filter').select_option('all');expect(q('#candidate-rows tr')).to_have_count(4)
    q('#sensitivity-details summary').click();expect(q('#sensitivity-output')).to_contain_text('80%, 100% and 120%');expect(q('.research-curve')).to_be_visible()
    q('#scenario-details summary').click();q('#scenario-name').fill('Budget 40');q('#scenario-save').click();q('#budget').fill('100');q('#scenario-name').fill('Budget 100');q('#scenario-save').click();q('#scenario-left').select_option('0');q('#scenario-right').select_option('1');q('#scenario-diff').click();expect(q('#scenario-output')).to_contain_text('Budget 40');expect(q('#scenario-output')).to_contain_text('Budget 100')
    q('#theme-toggle').click();page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(OUT/'light.png'))
    q('#browse-real').click();expect(q('#catalog-status')).to_contain_text('2026-12-12');q('[data-model-id="test/model:free"]').click();q('[data-view="select"]').first.click();expect(q('#candidate-rows tr')).to_have_count(1);expect(q('#candidate-rows')).to_contain_text('Real catalog fixture');expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');expect(q('#candidate-rows')).to_contain_text('Missing evidence')
    q('#candidate-rows .row-action').click();expect(q('#model-dialog')).to_be_visible();q('#model-quality').fill('90');q('#model-ttft').fill('100');q('#model-speed').fill('100');q('#model-quality-scale').evaluate("el=>el.closest('details').open=true");q('#model-quality-scale').fill('Support set v1');q('#model-quality-source').fill('Local test');q('#model-quality-method').fill('Exact match');q('#model-form button[type="submit"]').click();expect(q('.recommendation-title')).to_contain_text('Real catalog fixture');expect(q('#recommendation-content .evidence-card').first).to_contain_text('unverified estimate')
    q('#quality-scale').evaluate("el=>el.closest('details').open=true");q('#quality-scale').fill('Different benchmark');expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');q('#quality-scale').fill('Support set v1');expect(q('.recommendation-title')).to_contain_text('Real catalog fixture')
    q('[data-view="playground"]').first.click();expect(q('#playground-view')).to_contain_text('Guest mode:');expect(q('#playground-view')).to_contain_text('Privacy:');expect(q('#lab-run')).to_be_disabled();q('[data-view="evaluations"]').first.click();expect(q('#evaluations-view')).to_contain_text('Export harness JSONL')
    q('[data-view="select"]').first.click();page.set_viewport_size({'width':390,'height':844});page.evaluate('window.scrollTo(0,0)');assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+2'),page.evaluate('document.documentElement.scrollWidth');page.screenshot(path=str(OUT/'mobile.png'));assert not errors, errors
    browser.close();print('PASS: Offline Chromium: empty first visit, opt-in demos, reactive budget, missing cache rate, retry cost, candidate filters, sensitivity curve, scenario diff, real import, evidence edit and scale filter, guest/privacy, mobile width.')
