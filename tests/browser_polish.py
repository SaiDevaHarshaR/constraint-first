"""V11.4 real browser regression. Starts the bundled server; provider network mocked."""
import os, socket, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
with socket.socket() as s: s.bind(('127.0.0.1',0)); port=s.getsockname()[1]
base=f'http://127.0.0.1:{port}'
with tempfile.TemporaryDirectory() as store:
    env={**os.environ,'ACCOUNT_MODE':'multi','CONSTRAINT_DEPLOYMENT':'0','CONSTRAINT_STORAGE_DIR':store,'BOOTSTRAP_INVITE':'','PORT':str(port),'OPENROUTER_API_KEY':'','WORKSPACE_ORIGIN':base,'WORKSPACE_PASSWORD':''}
    server=subprocess.Popen([sys.executable,'run.py'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try: urllib.request.urlopen(base+'/health',timeout=1).close();break
            except OSError:time.sleep(.2)
        else: raise RuntimeError('Local server did not start')
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
            page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce');page.set_default_timeout(6000); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
            catalog={'count':1,'models':[{'id':'test/example:free','name':'Test provider model','provider':'Test','context_window':64000,'input_price_per_million':0,'output_price_per_million':0,'quality_score':None,'ttft_ms':None,'output_tokens_per_second':None,'open_weights':None,'demo':False,'free_to_run':True,'executable':True}],'stale':False}
            def route(r):
                if r.request.url==base+'/models': r.fulfill(json=catalog)
                elif r.request.url.startswith(base+'/'): r.continue_()
                else:r.abort()
            page.route('**/*',route)
            page.goto(base); q=page.locator
            expect(q('#welcome-tip')).to_be_visible();expect(q('#tour-dialog')).not_to_be_visible();q('#welcome-dismiss').click()
            expect(q('.recommendation-title')).to_contain_text('Atlas');expect(q('[data-limit="budget"]')).to_have_attribute('data-value','100')
            q('#budget').fill('40')  # no blur or Enter before reading results
            expect(q('.recommendation-title')).to_contain_text('Nova');expect(q('[data-limit="budget"]')).to_have_attribute('data-value','40');expect(q('tr[data-model-id="demo/atlas"]')).to_contain_text('Outside limits');expect(q('.single-fit-tip')).to_contain_text('budget to $45');expect(q('tr[data-model-id="demo/atlas"] .candidate-score')).to_have_text('—');assert page.evaluate('document.activeElement.id')=='budget';q('#chart-host .chart-point[aria-label^="Atlas"]').hover();expect(q('.chart-tooltip')).to_contain_text('Budget: $5 over')
            expect(q('tr[data-model-id="demo/nova"]')).to_have_attribute('aria-selected','true');expect(q('#live-update-status')).to_contain_text('$40')
            q('#budget').fill('1');expect(q('#recommendation-content')).to_contain_text('No models meet all hard limits');expect(q('#recommendation-content')).to_contain_text('Raise monthly budget to $28');assert not q('.recommendation-label').count()
            q('.relaxation-option button').first.click();expect(q('#budget')).to_have_value('28');expect(q('.recommendation-title')).to_contain_text('Nova')
            q('#budget').fill('');expect(q('#recommendation-content')).to_contain_text('Correct your inputs');expect(q('[data-limit="budget"]')).to_have_count(0)
            q('#budget').fill('100');expect(q('.recommendation-title')).to_contain_text('Atlas');q('#chart-host .chart-point[aria-label^="Nova"]').click();expect(q('.inspection-main .recommendation-title')).to_contain_text('Nova');expect(q('.top-fit-summary')).to_contain_text('Atlas');expect(q('tr[data-model-id="demo/nova"]')).to_have_attribute('aria-selected','true');q('.top-fit-summary button').click();expect(q('.recommendation-title')).to_contain_text('Atlas')
            q('tr[data-model-id="demo/atlas"] .row-action').click();q('#model-quality').fill('93');q('#model-form button[type=submit]').click();expect(q('tr[data-model-id="demo/atlas"]')).to_contain_text('Modified demo');q('tr[data-model-id="demo/atlas"] .row-action').click();q('#model-quality').fill('92');q('#model-form button[type=submit]').click();assert not q('tr[data-model-id="demo/atlas"] .modified-demo').count()
            q('#constraint-tips summary').click();q('#apply-support-example').click();expect(q('#inputTokens')).to_have_value('15000000');expect(q('#outputTokens')).to_have_value('5000000');expect(q('#avgRespTokens')).to_have_value('100');expect(q('.recommendation-title')).to_contain_text('Nova')
            q('#scenario').select_option('support');q('#ranking-mode').select_option('quality');expect(q('#weight-quality-value')).to_have_text('75%');expect(q('#summary-weight-quality')).to_have_text('75%');expect(q('#summary-weight-cost')).to_have_text('15%');expect(q('#summary-weight-latency')).to_have_text('10%');q('#weight-cost').fill('50');expect(q('#ranking-mode')).to_have_value('custom');assert q('#weight-cost-value').inner_text()!='50%';weights=q('#weight-cost').input_value();page.reload();expect(q('#weight-cost')).to_have_value(weights);expect(q('#ranking-mode')).to_have_value('custom')
            q('[data-view="compare"]').first.click();while_count=q('.selection-chip button').count()
            for _ in range(while_count):q('.selection-chip button').first.click()
            expect(q('.compare-empty')).to_contain_text('Your comparison starts here');q('.compare-empty').get_by_role('button',name='Select 2 from workspace').click();expect(q('#comparison-count')).to_have_text('2 / 6 selected')
            q('[data-view="playground"]').first.click();expect(q('#lab-results')).to_contain_text('Your first experiment');q('#lab-results').get_by_role('button',name='Try an example prompt').click();assert q('#lab-prompt').input_value();expect(q('#lab-models')).to_contain_text('Test provider model');assert q('#lab-run').is_disabled()
            q('[data-view="select"]').first.click();q('#scenario').select_option('support');q('#ranking-mode').select_option('balanced');q('#constraint-tips').evaluate('(el)=>el.open=false');q('#workload-detail').evaluate('(el)=>el.open=false');page.evaluate('window.scrollTo(0,0)')
            out=Path(os.environ.get('UI_QA_OUTPUT',str(ROOT/'qa-previews')));out.mkdir(exist_ok=True,parents=True)
            page.evaluate("document.documentElement.dataset.theme='dark'");page.screenshot(path=str(out/'polish-dark.png'));q('#theme-toggle').click();page.screenshot(path=str(out/'polish-light.png'))
            for width in (390,320,768):
                page.set_viewport_size({'width':width,'height':844});page.wait_for_timeout(200);assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2'),(width,page.evaluate('document.documentElement.scrollWidth'))
            page.set_viewport_size({'width':390,'height':844});q('#constraints-toggle').click();expect(q('#calculator-form')).not_to_be_visible();expect(q('#mobile-constraint-summary')).to_be_visible();page.screenshot(path=str(out/'polish-mobile.png'));q('#constraints-toggle').click();expect(q('#calculator-form')).to_be_visible()
            assert not errors,errors
            browser.close();print('PASS: real Chromium budget 100→40 without blur, exact chart boundary, recommendation/inspection, no match and apply, invalid clearing, demo edits, example, custom weight persistence, comparison and playground empty states, both themes, mobile widths and drawer; no page errors.')
    finally:server.terminate();server.wait(timeout=10)
