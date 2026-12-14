"""Actual V15 browser DOM, styles and modules, with an offline fetch fixture.
No HTTP navigation or inference. Requires an installed Playwright Chromium.
"""
from pathlib import Path
from contextlib import contextmanager
import re, os, json, hashlib
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]

@contextmanager
def capture_failure(page):
    """Preserve the failing screen without replacing the original assertion error."""
    try:
        yield
    except Exception:
        if os.getenv('UI_QA_OUTPUT'):
            try:
                out=Path(os.environ['UI_QA_OUTPUT']);out.mkdir(parents=True,exist_ok=True)
                page.screenshot(path=str(out/'v14-failure.png'),full_page=True,timeout=5000)
            except Exception as error:
                print('Failure screenshot unavailable:',error)
        raise

html=(ROOT/'index.html').read_text()
html=re.sub(r'<link rel="stylesheet" href="([^"?]+)(?:\?[^" ]+)?">',lambda m:'<style>'+(ROOT/m[1]).read_text()+'</style>',html)
html=re.sub(r'<script[^>]*src="[^"]+"[^>]*></script>','',html)
html=html.replace('</head>','<meta name="workspace-mode" content="guest"></head>')
modules={}
pattern=re.compile(r'^import\s+(\{[\s\S]*?\})\s+from\s+[\'"]([^\'"]+)[\'"];?\s*$',re.M)
def bundle(file, store=None):
    if store is None: store=modules
    file=file.resolve();name=file.relative_to(ROOT).as_posix()
    if name in store:return name
    store[name]=None
    code=file.read_text().replace("import.meta.url",json.dumps(file.as_uri()))
    def resolve(match):
        dep=bundle((file.parent/match[2].split('?')[0]).resolve(),store)
        bindings=re.sub(r'\b([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)', r'\1: \2', match[1])
        return 'const '+bindings+'=globalThis.__fixtureModules['+json.dumps(dep)+'];'
    code=pattern.sub(resolve,code)
    forwarded=[]
    def forward(match):
        dep=bundle((file.parent/match[2].split('?')[0]).resolve(),store)
        for item in match[1].split(','):
            parts=re.split(r'\s+as\s+',item.strip())
            if not parts[0]: continue
            forwarded.append((parts[1] if len(parts)>1 else parts[0])+':globalThis.__fixtureModules['+json.dumps(dep)+']['+json.dumps(parts[0])+']')
        return ''
    code=re.sub(r'^export\s+\{([^}]+)\}\s+from\s+[\'"]([^\'"]+)[\'"];?\s*$',forward,code,flags=re.M)
    exports=re.findall(r'^export (?:async )?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)',code,re.M)
    code=re.sub(r'^export ','',code,flags=re.M)
    store.pop(name)
    store[name]='globalThis.__fixtureModules['+json.dumps(name)+']=(()=>{\n'+code+'\nreturn {'+','.join(exports+forwarded)+'};})();'
    return name
bundle(ROOT/'app.js')
worker_modules={}
bundle(ROOT/'engine/worker.js',worker_modules)
worker_code='globalThis.__fixtureModules={};\n'+'\n'.join(worker_modules.values())
# The actual engine executes in a native Blob Worker because about:blank cannot
# load a file: module graph. Only module packaging is adapted; calculations are real.
platform_worker_modules={}
bundle(ROOT/'engine/platform-worker.js',platform_worker_modules)
platform_worker_code='globalThis.__fixtureModules={};\n'+'\n'.join(platform_worker_modules.values())
worker_fixture='''const NativeFixtureWorker=window.Worker;window.__fixtureWorkers=0;
window.Worker=class extends NativeFixtureWorker{constructor(url,options){const path=String(url);const code=path.endsWith('/engine/platform-worker.js')?'''+json.dumps(platform_worker_code)+''':path.endsWith('/engine/worker.js')?'''+json.dumps(worker_code)+''':null;if(!code)throw Error('Unexpected fixture worker '+url);const blob=new Blob([code],{type:'text/javascript'});super(URL.createObjectURL(blob));window.__fixtureWorkers++;}};''' 
fixture='''
const fixtureMemory=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>fixtureMemory.get(k)??null,setItem:(k,v)=>fixtureMemory.set(k,String(v)),removeItem:k=>fixtureMemory.delete(k)}});
window.__fixtureCalls=[];window.fetch=async(url,options={})=>{const path=new URL(url,'http://localhost:8000').pathname;window.__fixtureCalls.push(path);if(path==='/health')return new Response(JSON.stringify({status:'running',version:'15.0',build_revision:'15.4-evidence-discovery',account_mode:'multi',guest:true,key_configured:false,guest_live_enabled:false}));if(path==='/platform/evidence-coverage')return new Response(JSON.stringify({catalog_count:1,historical_mapped_count:0,fresh_endpoint_metadata_count:0,models:[{model_id:'fixture/catalog:free',historical_quality_records:[],endpoint_metadata_fresh:false}],note:'Synthetic offline coverage fixture'}));if(path==='/models')return new Response(JSON.stringify({count:1,stale:false,fetched_at:'2026-12-12T00:00:00Z',models:[{id:'fixture/catalog:free',name:'Catalog endpoint (test fixture)',provider:'Fixture',context_window:128000,input_price_per_million:0,output_price_per_million:0,quality_score:null,ttft_ms:null,output_tokens_per_second:null,open_weights:null,demo:false,executable:true,free_to_run:true,pricing_source:'Test fixture, not real pricing',observed_at:'2026-12-12T00:00:00Z'}]}));throw Error('Offline fixture blocked '+path);};window.confirm=()=>true;
'''
with sync_playwright() as p:
    args={'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.getenv('CHROMIUM_PATH'):args['executable_path']=os.environ['CHROMIUM_PATH']
    browser=p.chromium.launch(**args)
    page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='reduce');page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    with capture_failure(page):
        page.expose_function('__fixtureSHA256',lambda values:list(hashlib.sha256(bytes(values)).digest()))
        page.set_content(html,wait_until='domcontentloaded');page.add_script_tag(content=fixture);page.add_script_tag(content=worker_fixture);
        # about:blank is an opaque origin. If native SubtleCrypto is unavailable, bridge only
        # SHA-256 to Python hashlib; this tests snapshot integration, not HTTPS deployment.
        page.add_script_tag(content="if(!crypto.subtle)Object.defineProperty(crypto,'subtle',{value:{digest:async(name,buffer)=>{if(name!=='SHA-256')throw Error('Fixture supports SHA-256 only');return Uint8Array.from(await window.__fixtureSHA256([...new Uint8Array(buffer)])).buffer;}}});");page.add_script_tag(content=(ROOT/'assets/theme.js').read_text());page.add_script_tag(content='globalThis.__fixtureModules={};\n'+'\n'.join(modules.values()));q=page.locator
        expect(q('#candidate-rows tr')).to_have_count(0);expect(q('#recommendation-content')).to_contain_text('Add your first model')
        q('#restore-demos').click();expect(q('.recommendation-title')).to_contain_text('Atlas');q('#budget').fill('40');expect(q('.recommendation-title')).to_contain_text('Nova');expect(q('tr[data-model-id="demo/atlas"]')).to_contain_text('Budget: $5 over')
        expect(q('#build-status')).to_contain_text('Frontend 15.5 validation first');expect(q('#build-status')).to_have_attribute('data-state','ready');q('#assurance-mode').select_option('strict');expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');q('#assurance-mode').select_option('explore');expect(q('.recommendation-title')).to_contain_text('Nova')
        expect(q('#assume-p95ResponseTokens')).to_have_value('');expect(q('#input-errors')).to_be_hidden()
        q('#chart-host .chart-point[aria-label^="Atlas"]').hover();expect(q('.chart-tooltip')).to_contain_text('Budget');page.mouse.move(1,1)
        q('#apply-support-example').click();expect(q('#inputTokens')).to_have_value('15000000');expect(q('#avgRespTokens')).to_have_value('100');expect(q('.recommendation-title')).to_contain_text('Nova')
        expect(q('#diagnostic-board')).to_be_hidden();q('#analysis-depth').click();expect(q('#diagnostic-board')).to_be_visible()
        for mode in ['sensitivity','uncertainty','gaps','portfolio','score']:
            q('#diagnostic-tab-'+mode).click();expect(q('#diagnostic-tab-'+mode)).to_have_attribute('aria-selected','true');expect(q('#diagnostic-'+mode)).to_be_visible()
        # Four demos intentionally use the fast synchronous calculator. The explicit
        # portfolio search is a real product action that always executes in a worker.
        q('#diagnostic-tab-portfolio').click()
        q('#diagnostic-portfolio').get_by_role('button',name='Find feasible traffic splits',exact=True).click()
        expect(q('#diagnostic-portfolio')).to_contain_text('Feasible policy found.')
        expect(q('#diagnostic-portfolio')).to_contain_text('(worker)')
        assert page.evaluate('window.__fixtureWorkers>0')
        q('[data-view="evaluations"]').first.click();q('#evaluation-step-review').click();q('#review-fixture').click();expect(q('#review-statistics')).to_contain_text('Paired win-rate matrix');expect(q('#review-run-header')).to_contain_text('Fictional review exercise')
        q('#evaluation-step-dataset').click();q('#eval-name').fill('Offline golden set');q('[data-case-field="prompt"]').fill('2+2?');q('[data-case-field="reference"]').fill('4');q('[data-case-field="grading"]').select_option('exact');q('#eval-save').click();expect(q('#eval-status')).to_contain_text('v1 in this browser')
        q('[data-view="decisions"]').first.click();q('#decisions-view button').filter(has_text='Capture current decision').click();expect(q('.review-detail')).to_contain_text('HASH VERIFIED');q('.review-detail button').filter(has_text='Open locked snapshot').click();expect(q('#budget')).to_be_disabled();expect(q('#shared-scenario-banner')).to_contain_text('exact evidence');q('#shared-scenario-banner button').click();expect(q('#budget')).to_be_enabled()
        q('#science-method-panel summary').click();q('#science-method').select_option('fixed_utility');expect(q('#science-method-panel')).to_contain_text('Research / comparable protocols');q('#science-method-panel').get_by_role('button',name='Stress-test eligible rankings').click();expect(q('#science-method-panel')).to_contain_text('256 scenarios');expect(q('#science-method-panel')).to_contain_text('Minimax observed regret');q('#science-method').select_option('legacy');q('#science-method-panel summary').click();q('#theme-toggle').click();expect(q('html')).to_have_attribute('data-theme','light')
        q('#platform-tools').click();expect(q('#platform-research-dialog')).to_be_visible();q('#platform-research-dialog').get_by_role('button',name='Load current coverage',exact=True).click();expect(q('#platform-research-dialog')).to_contain_text('Synthetic offline coverage fixture');q('#platform-research-dialog').get_by_role('button',name='Close',exact=True).click()
        q('#science-method-panel summary').click();q('#platform-uncertainty-button').click();q('#platform-cohort-json').fill((ROOT/'examples/platform/hierarchical.fixture.json').read_text());q('#platform-research-dialog').get_by_role('button',name='Run research diagnostic',exact=True).click();expect(q('#platform-research-dialog')).to_contain_text('Diagnostic complete');expect(q('#platform-research-dialog')).to_contain_text('95% credible interval');page.set_viewport_size({'width':390,'height':844});assert q('#platform-research-dialog').evaluate('(e)=>e.getBoundingClientRect().width<=window.innerWidth');q('#platform-research-dialog').get_by_role('button',name='Close',exact=True).click()
        # Exercise the new inline flow using real published records and explicitly fictional catalog prices.
        payloads={f'/data/{name}.json':json.loads((ROOT/f'data/{name}.json').read_text()) for name in ['aider-evidence','livebench-evidence','publisher-cohort']}
        ids=sorted({mid for record in payloads['/data/publisher-cohort.json']['records'] for mid in record['catalog_ids']})
        cards=[dict(id=mid,name=mid,provider='Offline fixture',context_window=128000,input_price_per_million=1,output_price_per_million=2,quality_score=None,ttft_ms=None,output_tokens_per_second=None,open_weights=False,demo=False,pricing_source='Offline fixture rate; not a real quote',pricing_source_url='https://example.com/prices',observed_at='2026-12-14') for mid in ids]
        page.evaluate("""({payloads,cards})=>{const original=window.fetch;window.fetch=async(url,options={})=>{const path=new URL(url,'http://localhost:8000').pathname;if(payloads[path])return new Response(JSON.stringify(payloads[path]));if(path==='/models')return new Response(JSON.stringify({models:cards,count:cards.length,fetched_at:'2026-12-14'}));return original(url,options);};}""",{'payloads':payloads,'cards':cards})
        page.set_viewport_size({'width':1440,'height':1000});q('[data-view="select"]').first.click();q('#start-public-benchmarks').click();q('#cohort-evidence-panel').get_by_role('button',name='Refresh catalog and matches').click();expect(q('#cohort-apply')).to_be_enabled();q('#cohort-apply').click();expect(q('#decision-loop')).to_contain_text(re.compile(r'[1-9]\d* real cards'));expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');q('#quick-ranking-method').select_option('weighted_product');expect(q('#science-method')).to_have_value('weighted_product');q('#quick-weight-quality').fill('70');expect(q('#weight-quality')).to_have_value('70');q('#decision-loop').get_by_role('button',name='Compare shortlist').click();expect(q('#compare-view')).to_be_visible();q('[data-view="select"]').first.click();q('#decision-loop').get_by_role('button',name='Validate shortlist').click();expect(q('#evaluations-view')).to_be_visible();q('[data-view="select"]').first.click();q('#cohort-evidence-panel > summary').click()
        page.set_viewport_size({'width':390,'height':844})
        for view in ['select','compare','playground','evaluations','decisions']:
            q('[data-view="'+view+'"]').first.click();assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2'),(view,page.evaluate('document.documentElement.scrollWidth'))
        assert page.evaluate('(()=>{const ids=[...document.querySelectorAll("[id]")].map(x=>x.id);return new Set(ids).size===ids.length;})()'),'Duplicate runtime DOM IDs'
        assert page.evaluate('!window.__fixtureCalls.includes("/jobs")'),'No inference should run automatically'
        assert not errors,errors
        if os.getenv('UI_QA_OUTPUT'):
            out=Path(os.environ['UI_QA_OUTPUT']);out.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(out/'v14-mobile.png'),full_page=True)
        browser.close();print('PASS: actual V15.5 frontend and native engine worker, mocked APIs, empty-first, live constraints, diagnostics, golden sets/reviews, locked decision, light theme, inline cohort import and live weights, compare/validation handoff, five-view mobile overflow.')
