from playwright.sync_api import sync_playwright
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from browser_flows import check_workflows


def wait_js(page, expression):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if page.evaluate(expression):
            return
        time.sleep(0.1)
    raise AssertionError("Timed out: " + expression)

# Optional end-to-end check: install playwright and Chromium first.
# Runs against a disposable database, with the normal CSP enabled.
with tempfile.TemporaryDirectory(prefix="dlpromo-browser-") as tempdir:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    base_url = f"http://127.0.0.1:{port}"
    server_python = os.environ.get("DLPROMO_TEST_PYTHON", sys.executable)
    environment = dict(os.environ, PORT=str(port), DLPROMO_DB=str(Path(tempdir)/"test.db"))
    server = subprocess.Popen([server_python, "main.py"], cwd=Path(__file__).resolve().parents[1],
                              env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                with urlopen(base_url+"/api/health", timeout=1):
                    break
            except OSError:
                if server.poll() is not None:
                    raise RuntimeError("Test server exited. Install requirements.txt in the selected Python environment.")
                time.sleep(0.1)
        else:
            raise RuntimeError("Test server did not start")
        with sync_playwright() as p:
         browser=p.chromium.launch(executable_path=os.environ.get("DLPROMO_CHROMIUM",p.chromium.executable_path),headless=True,args=['--no-sandbox'])
         context=browser.new_context(viewport={'width':1280,'height':1000})
         page=context.new_page();errors=[];page.set_default_timeout(5200)
         page.on('pageerror',lambda error:errors.append(str(error)))
         page.goto(base_url)
         def go(key):
             page.click(f'.navigation [data-nav="{key}"]')
             assert page.get_attribute('body','data-view')==key
         for width in (320,390,768,1280):
             page.set_viewport_size({'width':width,'height':900})
             for key in ('focus','tasks','stats','records','home'):
                 go(key)
                 assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width,key)
         # Each exam has its own local checkpoint. Restoring it never starts a timer.
         page.click('.exam-link')
         for title,hours,minutes in [('数学模拟',2,0),('英语模拟',1,30)]:
             page.click('#examNew')
             page.fill('#examName',title)
             assert page.input_value('#examHours')=='2'
             page.fill('#examHours',str(hours))
             page.fill('#examMinutes',str(minutes))
             page.click('#examForm button[type=submit]')
         first,second=page.locator('.exam-item').all()
         assert first.locator('.exam-time').inner_text()=='02:00:00'
         assert second.locator('.exam-time').inner_text()=='01:30:00'
         first.locator('.primary').click()
         wait_js(page,"JSON.parse(localStorage.dlpromo_exams_v1)[0].used>=1000")
         second.locator('.primary').click()
         first_time=first.locator('.exam-time').inner_text()
         assert first.locator('.primary').inner_text()=='继续'
         second.locator('[data-exam-action=full]').click()
         assert page.text_content('#fsTime').startswith('01:')
         page.click('#fsTap')
         page.click('#fsExit')
         assert not page.evaluate("examTimer.running")
         page.reload()
         assert first.locator('.exam-time').inner_text()==first_time
         assert second.locator('.primary').inner_text()=='继续'
         first.locator('.primary').click()
         go('home')
         page.click('#examBar button')
         assert not page.evaluate("examTimer.running || S.running || !!S.startedAt")
         page.fill('#taskInput','专注工作台测试')
         page.click('#btnStart')
         go('tasks')
         assert page.is_visible('#miniTimer')
         page.go_back()
         wait_js(page,"document.body.dataset.view==='home'")
         assert page.input_value('#taskInput')=='专注工作台测试'
         assert page.evaluate("S.running && S.mode==='focus'")
         page.click('#btnPause')
         page.click('#themeToggle')
         assert page.evaluate("!!S.startedAt && !S.running")
         page.click('#btnFullscreen')
         assert page.evaluate("fsLayer.getBoundingClientRect().height===innerHeight")
         assert page.is_visible('#fsLocalTime')
         assert page.evaluate("fsLocalTime.textContent===fmtDT(new Date()).slice(11,16) && !fsLayer.innerText.includes('已计时')")
         page.click('#fsQuiet')
         assert not page.is_visible('#fsLocalTime')
         assert page.evaluate("fsLayer.classList.contains('quiet') && !document.querySelector('#fsTask').getClientRects().length")
         page.click('#fsExit')
         page.evaluate('resetTimer()')
         # Twelve pauses shorter than half a second should still cost 5.82 seconds.
         assert page.evaluate('''()=>{
             const real=Date.now; let now=real(); Date.now=()=>now;
             try {
               for(let i=0;i<12;i++) { startTimer(); now+=485; pauseTimer(); now+=1234; }
               startTimer();
               return S.endAt-now===1500000-12*485 && S.remain===1495;
             } finally { Date.now=real; resetTimer(); }
         }''')
         page.fill('#taskInput','')
         go('tasks')
         page.click('[data-page=tasks] [data-action=new]')
         wait_js(page,"document.querySelector('#offlineReady').textContent.includes('已就绪')")
         wait_js(page,'!!navigator.serviceWorker.controller')
         page.fill('#goalName','浏览器测试任务');page.fill('#goalTarget','3');page.click('#taskGoalForm button[type=submit]')
         wait_js(page,"document.querySelector('#taskMap').textContent.includes('0 / 3')")
         page.click('[data-task-action="focus"]');assert page.input_value('#taskInput')=='浏览器测试任务'
         page.click('#btnStart');page.evaluate('S.acc=180; S.segStart=Date.now();');page.click('#btnEnd');page.click('#btnSkip')
         wait_js(page,"document.querySelector('#taskMap').textContent.includes('1 / 3')")
         wait_js(page,"document.querySelector('#dualActual').textContent==='3m'")
         assert page.inner_text('#dualCredited')=='25m'
         go('stats');page.click('[data-metric="actual"]');assert page.inner_text('#chipToday')=='3m'
         go('home')
         page.click('.week-label .calendar-link')
         page.click('#monthBack')
         page.click('#monthNext')
         assert page.inner_text('#monthDays [aria-current=date] small')=='3'
         page.click('#monthDays [aria-current=date]')
         page.wait_for_selector('#dayBody .day-row')
         page.click('#dayRecords')
         wait_js(page,"document.body.dataset.view==='records' && !!recordDate.value && recBody.textContent.includes('浏览器测试任务')")
         page.click('#clearDate')
         # 离线加载、记录与目标修改
         context.set_offline(True);page.reload()
         page.click('.export .calendar-link')
         wait_js(page,"document.querySelector('#monthDays [aria-current=date] small')?.textContent==='3'")
         page.keyboard.press('Escape')
         go('tasks');page.click('[data-page=tasks] [data-action=new]')
         wait_js(page,"document.querySelector('#taskMap').textContent.includes('浏览器测试任务')")
         page.fill('#goalName','离线任务');page.fill('#goalTarget','2');page.click('#taskGoalForm button[type=submit]')
         wait_js(page,"document.querySelector('#taskMap').textContent.includes('离线任务')")
         page.click('[data-task="离线任务"] [data-task-action="focus"]');page.click('#btnStart')
         page.evaluate('S.acc=120;S.segStart=Date.now();');page.click('#btnEnd');page.click('#btnSkip')
         wait_js(page,"document.querySelector('#recBody').textContent.includes('待同步')")
         wait_js(page,"S.mode==='short' && S.startedAt===null")
         # 离线中断与补充理由
         page.evaluate("S.mode='focus';resetTimer();document.querySelector('#taskInput').value='离线任务';startTimer();onPageHidden();onPageVisible();")
         page.fill('#backReason','手机消息');page.click('#btnBackFocus')
         wait_js(page,"!document.querySelector('#backModal').classList.contains('open')")
         assert page.evaluate("JSON.parse(localStorage.getItem('pomo_aux_queue')).some(item=>item.kind==='quit' && item.payload.reason==='手机消息')")
         context.set_offline(False);page.click('.sidebar [data-nav=settings]');page.click('#btnSync')
         wait_js(page,"!localStorage.getItem('pomo_pending') && !localStorage.getItem('pomo_aux_queue')")
         wait_js(page,"document.querySelector('[data-task=\"离线任务\"]').textContent.includes('1 / 2')")
         wait_js(page,"document.querySelector('#insightReasons').textContent.includes('手机消息')")
         assert page.evaluate("fetch('/api/quit_logs').then(r=>r.json()).then(j=>j.total)")==1
         # 轻量模式无需填理由
         page.uncheck('#optRequireReason')
         page.evaluate('onPageHidden();onPageVisible();')
         assert not page.locator('#backModal').evaluate("el=>el.classList.contains('open')")
         page.set_viewport_size({'width':390,'height':844})
         page.evaluate('resetTimer();')
         page.screenshot(path=str(Path(tempdir)/'mobile.png'),full_page=True)
         print('page errors:',errors)
         assert not errors
         assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'mobile overflow'
         print('PASS: sub-second timing, calendar, quiet fullscreen, dual metrics, task goal/progress, offline reload/write/sync, quit reason dedup, lightweight mode, mobile layout')
         context.close()
         check_workflows(browser,base_url,wait_js)
         browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
