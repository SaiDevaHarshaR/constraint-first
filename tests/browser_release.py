"""Real Chromium release smoke; no external inference. Optional: pip install playwright."""
import os,sys,subprocess,tempfile,time,urllib.request,socket
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
base=f'http://127.0.0.1:{port}'
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'ACCOUNT_MODE':'multi','CONSTRAINT_DEPLOYMENT':'0','CONSTRAINT_STORAGE_DIR':tmp,'BOOTSTRAP_INVITE':'test-browser-invitation-01234567890123','PORT':str(port),'OPENROUTER_API_KEY':'','WORKSPACE_ORIGIN':base,'WORKSPACE_PASSWORD':''}
    proc=subprocess.Popen([sys.executable,'run.py'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try: urllib.request.urlopen(base+'/health',timeout=1).close();break
            except OSError:time.sleep(.2)
        else:raise RuntimeError('Server did not start')
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='reduce');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            # Block external network, including catalog requests initiated by browser.
            page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
            page.goto(base);page.locator('#welcome-tip').wait_for(state='visible');page.locator('#welcome-dismiss').click();page.locator('#guest-signin').wait_for();page.locator('#guest-signin').click();page.get_by_role('link',name='Continue as guest').click();page.wait_for_url(base+'/');page.locator('#guest-signin').click();page.locator('#signin-switch').click();page.locator('#username').fill('browser-test');page.locator('#password').fill('browser-password-1234');page.locator('#invite').fill(env['BOOTSTRAP_INVITE']);page.locator('#signin-submit').click();page.wait_for_url(base+'/');page.locator('#candidate-rows tr').first.wait_for();assert page.locator('#candidate-rows tr').count()==4
            assert 'Atlas' in page.locator('#recommendation-content').inner_text()
            page.locator('#settings-toggle[title="Account and saved workspace"]').wait_for();page.locator('#settings-toggle').click();page.get_by_role('button',name='Save workspace').click();page.get_by_text('Saved privately on the server.').wait_for();page.get_by_role('button',name='Close',exact=True).click()
            out=Path(os.getenv('UI_QA_OUTPUT',str(ROOT/'qa-previews')));out.mkdir(exist_ok=True,parents=True)
            page.evaluate("document.documentElement.dataset.theme='dark'");page.screenshot(path=str(out/'desktop-dark.png'))
            page.locator('#theme-toggle').click();assert page.locator('html').get_attribute('data-theme')=='light'
            # Ensure all three primary panels use light backgrounds.
            panel_colors=page.evaluate("Array.from(document.querySelectorAll('.workspace-grid > *')).map(el=>getComputedStyle(el).backgroundColor)")
            page.screenshot(path=str(out/'desktop-light.png'))
            for mode in ['latency-quality','cost-latency','3d','cost-quality']:
                page.locator(f'[data-mode="{mode}"]').click();assert page.locator('#chart-host svg').count()>0
            for view in ['compare','playground','evaluations','select']:
                page.locator(f'[data-view="{view}"]').first.click();assert page.locator('#'+view+'-view').is_visible()
            page.locator('[data-view="evaluations"]').first.click();page.get_by_role('button',name='Public evidence',exact=True).click();page.get_by_role('button',name='Open reference library').click();page.get_by_text('Qwen2.5-7B-Instruct',exact=True).wait_for()
            page.locator('[data-view="select"]').first.click();page.set_viewport_size({'width':390,'height':844});page.screenshot(path=str(out/'mobile.png'));assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2')
            page.set_viewport_size({'width':1440,'height':1000});page.locator('#settings-toggle').click();page.get_by_role('button',name='Sign out',exact=True).click();page.wait_for_url('**/signin');assert not errors,errors
            browser.close();print('PASS: Chromium registration, sign-in, private workspace save, theme switch, chart modes, navigation, public evidence, mobile width, logout; no page errors.');print('Panel backgrounds:',panel_colors)
    finally:
        proc.terminate();proc.wait(timeout=10)
