"""Extra end-to-end checks. Called only with check_browser's disposable database."""
import datetime as dt
import json


def check_workflows(browser, url, wait_js):
    errors = []
    context = browser.new_context(viewport={"width": 1280, "height": 920}, locale="zh-CN")

    def open_page(route):
        tab = context.new_page()
        tab.set_default_timeout(7000)
        tab.on("pageerror", lambda error: errors.append(str(error)))
        tab.goto(url + "/#" + route)
        wait_js(tab, "!!window.planner && !!STATS")
        return tab

    page = open_page("settings")
    previous_minutes = page.evaluate("STATS.today_minutes")
    page.uncheck("#optPauseHidden")
    page.uncheck("#optSound")
    wait_js(page, "!!navigator.serviceWorker.controller")
    page.click('[data-nav="tasks"]')
    page.click('#taskTabs [href="#plan"]')
    for name, target in (("日常练习", 2), ("阅读 <一>", 1)):
        page.click('[data-page=plan] [data-action="plan"]')
        page.fill("#planName", name)
        page.fill("#planTarget", str(target))
        page.click("#planForm [type=submit]")
    page.click('[data-index="1"] [data-plan=up]')
    assert "阅读 <一>" in page.inner_text('[data-index="0"]')
    assert "0 / 3" in page.inner_text("#planTotal")
    page.click('[data-index="0"] [data-plan=start]')
    wait_js(page, "S.running && S.mode==='focus'")
    original_id = page.evaluate("S.sessionId")
    page.click("#btnNote")
    page.fill("#sessionNote", "第一轮 %_ 小结\n错题要再看一次")
    page.click("#extendFocus")
    page.click("#noteModal [data-close]")
    page.click("#btnFullscreen")
    page.click("#fsScene")
    page.click('[data-land="orbit"]')
    page.click('[data-dial="matrix"]')
    page.check("#panorama")
    page.select_option("#sceneTheme", "dusk")
    page.click("#sceneModal [data-close]")
    assert page.evaluate("fsActive && S.running && S.total===1800 && document.documentElement.dataset.clock==='matrix'")
    assert page.evaluate("document.documentElement.dataset.framing==='panorama' && document.documentElement.dataset.scene==='orbit'")
    assert page.evaluate("getComputedStyle(document.querySelector('#fsTime span'),'::before').maskImage.includes('glyphs.svg')")
    page.click("#fsExit")
    page.click(".scene-open")
    page.select_option("#sceneTheme", "coast")
    page.click('[data-dial="standard"]')
    page.click('[data-land="study"]')
    page.click("#sceneModal [data-close]")
    page.click("#themeToggle")
    assert page.evaluate("S.total===1800 && S.running && S.durations.focus===25")
    assert page.evaluate("document.documentElement.dataset.scene==='study'")
    # An idle tab may not pause or discard the running tab's timer on pagehide.
    other = open_page("home")
    assert other.is_visible("#otherTimer") and not other.is_visible("#resumeModal")
    other.close()
    assert page.evaluate("JSON.parse(localStorage.tomato_timer).sessionId") == original_id
    assert page.evaluate("S.running")
    other = open_page("home")
    other.click("#takeTimer")
    other.wait_for_selector("#resumeModal.open")
    wait_js(page, "!S.startedAt && !S.running")
    assert other.evaluate("S.sessionId") == original_id
    assert other.evaluate("S.note.includes('第一轮') && S.total===1800 && !S.running")
    page.close()
    page = other
    page.click("#btnResume")
    page.click("#btnPause")
    page.reload()
    page.click("#btnResume")
    assert page.evaluate("S.note.includes('第一轮') && S.total===1800 && S.running")
    page.evaluate("S.endAt=Date.now()-1;tick()")
    wait_js(page, "S.mode==='short' && !flushing && !localStorage.pomo_pending")
    assert page.evaluate("planner.today()[0].completed_pomos===1")
    assert "日常练习" in page.inner_text("#nextTask")
    page.click("#nextTask")
    page.click("#btnEnd")
    assert page.input_value("#taskInput") == "日常练习"
    assert page.evaluate("S.mode==='focus' && S.total===1500 && !S.note")
    page.click("#todayTicket")
    page.click('[data-ticket="valley"]')
    page.click("#ticketNight")
    page.wait_for_selector("#ticketDownload:enabled")
    label = page.get_attribute("#ticketImage", "aria-label")
    assert f"计划入账 {previous_minutes + 30} 分钟" in label and "错题" not in label and "阅读" not in label, label
    with page.expect_download() as ticket:
        page.click("#ticketDownload")
    png = ticket.value.path().read_bytes()
    assert png.startswith(b"\x89PNG") and int.from_bytes(png[16:20], "big") == 1200
    page.keyboard.press("Escape")
    assert page.evaluate("document.documentElement.dataset.scene") == "study"
    page.click('[data-nav="tasks"]')
    page.click('.task-card[data-task="阅读 <一>"] [data-task-action=records]')
    wait_js(page, "recordTotal===1 && records[0].planned_minutes===30")
    assert "错题要再看一次" in page.inner_text("#recBody")
    assert page.evaluate("records[0].session_id") == original_id

    # A separate manual record must not advance the current timer cycle.
    page.click('#recordScope [data-remove=all]')
    day = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1)).date().isoformat()
    page.click("#addRecord")
    page.fill("#eTask", "日常练习")
    page.fill("#eStart", day + "T08:00:07")
    page.fill("#eEnd", day + "T08:15:13")
    page.fill("#eActual", "15")
    page.fill("#ePlanned", "35")
    page.select_option("#eKind", "skip")
    page.fill("#eReason", "练习 #1")
    page.click("#eSave")
    wait_js(page, "!flushing && !localStorage.pomo_pending && records.some(r=>r.reason==='练习 #1')")
    assert page.evaluate("S.round") == 1
    page.fill("#recordSearch", "练习 #1")
    wait_js(page, "recordTotal===1 && recordSummary.actual_minutes===15")
    page.click('#recBody [data-act="edit"]')
    assert page.input_value("#eStart").endswith("08:00:07")
    page.fill("#eReason", "练习 #1 · 订正")
    page.click("#eSave")
    wait_js(page, "records[0]?.reason?.includes('订正')")
    assert page.evaluate("records[0].end_at") == day + " 08:15:13"
    page.fill("#recordDate", day)
    wait_js(page, "recordTotal===1 && filters.date")
    for fmt in ["Json", "Csv"]:
        with page.expect_download() as download:
            page.click("#btnExport" + fmt)
        data = download.value.path().read_text(encoding="utf-8-sig")
        assert "订正" in data and "第一轮" not in data
        if fmt == "Json":
            assert len(json.loads(data)) == 1
    page.click('#recordScope [data-remove=all]')
    page.fill("#recordSearch", "%_")
    wait_js(page, "recordTotal===1 && records[0].task==='阅读 <一>'")

    # Both drilldowns use the same date range and totals as the source report.
    page.click('[data-nav=stats]')
    page.click('[data-period="30"]')
    page.click('[data-metric=actual]')
    wait_js(page, "document.querySelector('#rankRows')?.textContent.includes('日常练习')")
    page.locator("#rankRows button").filter(has_text="日常练习").click()
    wait_js(page, "filters.task==='日常练习' && recordTotal===1")
    assert page.evaluate("recordSummary.minutes===35 && recordSummary.actual_minutes===15 && !!filters.to")
    page.click('[data-nav=stats]')
    page.locator('#hourDial [data-hour="8"]').press("Enter")
    wait_js(page, "filters.hour===8 && records.some(r=>r.reason.includes('订正'))")
    assert page.evaluate("records.every(r=>r.start_at.slice(11,13)==='08')")

    # Simulate midnight without depending on the server's wall clock.
    page.evaluate("""()=>{
        const old=JSON.parse(localStorage.dlpromo_plan_v1);
        old.date='2020-01-01';
        localStorage.dlpromo_plan_v1=JSON.stringify(old);
    }""")
    page.click('[data-nav=tasks]')
    page.click('#taskTabs [href="#plan"]')
    page.click("#copyPlan")
    assert page.locator(".plan-row").count() == 2
    assert "1 / 3" in page.inner_text("#planTotal")

    page.click('#taskTabs [href="#exams"]')
    wait_js(page, "!examTimer.store.syncing")
    existing = page.locator(".exam-item").count()
    page.click("#examNew")
    page.fill("#examName", "分段考试")
    page.click('[data-minutes="90"]')
    page.fill("#examReminders", "90")
    page.click("#examForm [type=submit]")
    assert page.is_visible("#examModal")
    page.fill("#examReminders", "5，30,15,5")
    page.click("#examForm [type=submit]")
    wait_js(page, "!examTimer.store.pending && !examTimer.store.syncing")
    assert page.evaluate("examTimer.store.visible().find(e=>e.name==='分段考试').alerts") == [30, 15, 5]
    page.evaluate("""()=>{
        const exams=JSON.parse(localStorage.dlpromo_exams_v1);
        exams.find(e=>e.name==='分段考试').used=3600000-250;
        localStorage.dlpromo_exams_v1=JSON.stringify(exams);
    }""")
    page.reload()
    trial = page.locator(".exam-item").filter(has=page.get_by_role("heading", name="分段考试", exact=True))
    trial.locator(".primary").click()
    wait_js(page, "document.querySelector('#toasts').textContent.includes('还剩 30 分钟')")
    trial.locator(".primary").click()
    trial.locator('[data-exam-action="edit"]').click()
    page.click("#examCopy")
    page.click("#examForm [type=submit]")
    assert page.locator(".exam-item").count() == existing+2
    assert page.locator(".exam-time").last.inner_text() == "01:30:00"
    trial.locator('[data-exam-action=edit]').click()
    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#examReset")
    page.click("#examForm [type=submit]")
    assert trial.locator(".exam-time").inner_text() == "01:30:00"

    # Verify cached search and durable manual entry after an offline re-open.
    page.click('[data-nav=records]')
    context.set_offline(True)
    page.reload()
    page.fill("#recordSearch", "订正")
    wait_js(page, "localRecords && recordTotal===1 && recordSummary.minutes===35")
    assert page.is_disabled("#btnExportJson")
    page.click('#recordScope [data-remove=all]')
    page.click("#addRecord")
    page.fill("#eTask", "离线补记")
    page.click("#eSave")
    wait_js(page, "!!localStorage.pomo_pending")
    context.set_offline(False)
    wait_js(page, "!localStorage.pomo_pending && records.some(r=>r.task==='离线补记')")
    assert page.evaluate("records.filter(r=>r.task==='离线补记').length") == 1

    page.click('.sidebar [data-nav=settings]')
    page.click("#deviceBackup")
    with page.expect_download() as backup:
        page.click("#backupSave")
    data = json.loads(backup.value.path().read_text(encoding="utf-8"))
    assert data["plan"]["items"][0]["name"] == "阅读 <一>"
    assert len(data["exams"]) == existing+2
    assert all(set(row) == {"name", "used", "duration", "alerts"} for row in data["exams"])
    assert not any(k in data for k in ("records", "pomo_pending", "tomato_timer", "username", "password"))
    valid = json.dumps(data).encode()
    data["timer"]["durations"]["focus"] = -3
    page.set_input_files("#backupInput", {"name": "bad.json", "mimeType": "application/json",
                                          "buffer": json.dumps(data).encode()})
    page.wait_for_selector("#backupError")
    assert not page.is_visible("#backupApply")
    page.evaluate("localStorage.dlpromo_goal='12'")
    page.set_input_files("#backupInput", {"name": "device.json", "mimeType": "application/json",
                                          "buffer": valid})
    page.wait_for_selector("#backupReview")
    with page.expect_download() as before_restore:
        page.click("#backupApply")
    assert json.loads(before_restore.value.path().read_text(encoding="utf-8"))["goal"] == 12
    wait_js(page, "document.readyState==='complete' && dailyGoal()===4 && planner.today().length===2")
    assert page.evaluate("examTimer.store.visible().length") == existing+2
    assert not errors, errors
    context.close()
    check_exam_sync(browser,url,wait_js)
    check_timers(browser,url,wait_js)
    check_tablet_fullscreen(browser,url,wait_js)
    print("PASS: day plan, scene, ticket, note, extension, tab handoff, manual entry, filtered downloads, "
          "report drilldowns, exam alerts, offline search and replay, device backup and restore")

def check_exam_sync(browser, url, wait_js):
    """Separate devices with independent stores talking to the same disposable database."""
    errors = []

    def device(width):
        context = browser.new_context(viewport={"width": width, "height": 854}, locale="zh-CN")
        tab = context.new_page()
        tab.set_default_timeout(6000)
        tab.on("pageerror", lambda err: errors.append(str(err)))
        return tab

    def sync(tab):
        tab.evaluate("examTimer.store.sync()")
        wait_js(tab, "!examTimer.store.pending && !examTimer.store.syncing && !examTimer.store.error")

    def entry(tab):
        return tab.evaluate("examTimer.store.visible().find(e=>e.id===window.checkId)")

    def card(tab):
        return tab.locator(".exam-item").filter(has_text="迁移卷")

    a, b = device(1280), device(390)
    a.add_init_script("""if (!localStorage.dlpromo_exams_v1) {
        localStorage.dlpromo_exams_v1=JSON.stringify([{name:'迁移卷',duration:7200000,used:12345.4}]);
    }""")
    a.goto(url+"/#exams")
    sync(a)
    exam_id = a.evaluate("examTimer.store.visible().find(e=>e.name==='迁移卷').id")
    b.goto(url+"/#exams")
    sync(b)
    for page in [a, b]:
        page.evaluate("id=>window.checkId=id", exam_id)
        assert entry(page)["used"] == 12345 and entry(page)["alerts"] == []
        assert not page.evaluate("examTimer.running")
    # Offline progress and a concurrent name/reminder edit are independent.
    a.context.set_offline(True)
    card(a).locator(".primary").click()
    wait_js(a, "examTimer.store.pending===1")
    card(a).locator(".primary").click()
    elapsed = entry(a)["used"]
    assert elapsed > 12345
    card(b).locator('[data-exam-action=edit]').click()
    b.fill("#examName", "迁移卷 · 改名")
    b.fill("#examReminders", "30,5")
    b.click("#examForm [type=submit]")
    sync(b)
    a.context.set_offline(False)
    sync(a)
    sync(b)
    assert entry(a) == entry(b)
    assert entry(b)["used"] == elapsed and entry(b)["alerts"] == [30, 5]
    assert entry(a)["name"] == "迁移卷 · 改名"
    # An old offline checkpoint must not undo an explicit restart.
    a.context.set_offline(True)
    card(a).locator(".primary").click()
    wait_js(a, "examTimer.store.pending===1")
    card(a).locator(".primary").click()
    card(b).locator('[data-exam-action=edit]').click()
    b.once("dialog", lambda dialog: dialog.accept())
    b.click("#examReset")
    b.click("#examModal [data-close]")
    sync(b)
    a.context.set_offline(False)
    sync(a)
    assert entry(a)["used"] == 0 and entry(a)==entry(b)
    # Deletion wins against a delayed upload, including after a fresh reload.
    b.context.set_offline(True)
    card(b).locator(".primary").click()
    wait_js(b, "examTimer.store.pending===1")
    card(b).locator(".primary").click()
    card(a).locator('[data-exam-action=edit]').click()
    a.once("dialog", lambda dialog: dialog.accept())
    a.click("#examDelete")
    sync(a)
    b.context.set_offline(False)
    sync(b)
    assert not entry(b)
    b.reload()
    sync(b)
    assert card(b).count()==0
    for page in [a, b]:
        page.context.close()
    assert not errors, errors
    print("PASS: legacy exam migration, two-device paused handoff, offline edits, restart and deletion")


def check_timer_layout(page, wait_js):
    """Resize the same running session. A visible box may still be behind the dock."""
    session = page.evaluate("S.sessionId")
    reachable = """selectors => {
        const root=document.documentElement;
        if (root.scrollWidth>innerWidth) return false;
        return selectors.every(selector=>{
            const el=document.querySelector(selector), r=el.getBoundingClientRect();
            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return r.width>0 && r.height>0 && r.left>=0 && r.top>=0 &&
                r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && el.contains(hit);
        });
    }"""
    for width, height in [(320, 568), (568, 320), (600, 560), (768, 1024), (844, 390),
                          (1001, 800), (1280, 720), (1920, 1080)]:
        page.set_viewport_size({"width": width, "height": height})
        wait_js(page, f"document.querySelector('.sidebar').offsetHeight<={height}")
        assert page.evaluate(reachable, ["#time", "#lapLink", "#btnPause", "#btnEnd", "#btnLap",
                                         "#btnNote", ".scene-open", "#btnFullscreen"]), (width, height)
        page.click(".navigation [data-nav=tasks]")
        assert page.text_content("#miniTime") == "01:00:34"
        controls = ["#miniTimer a", "#miniToggle", ".navigation [data-nav=records]"]
        controls += ["#syncOpen", ".link-settings"] if page.is_visible("#syncOpen") else [".mobile-settings"]
        assert page.evaluate(reachable, controls), (width, height)
        page.click("#miniTimer a")
    assert page.evaluate("S.running && S.sessionId") == session
    assert page.evaluate("S.laps.length") == 3


def check_timers(browser, url, wait_js):
    """Use a controlled wall clock so an hour and multiple phases fit in a short test."""
    context = browser.new_context(viewport={"width": 320, "height": 800}, locale="zh-CN")
    page = context.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "/#focus")
    wait_js(page, "!!STATS && !!navigator.serviceWorker.controller")
    page.evaluate("S.opts.sound=false; window.nowMs=Date.now()-7200000; Date.now=()=>window.nowMs")

    def advance(ms):
        page.evaluate("ms=>{window.nowMs+=ms; tick()}", ms)

    page.click("#modeTabs [data-mode=countup]")
    assert page.text_content("#time") == "00:00"
    page.click("#timerPresets button:nth-child(2)")
    page.fill("#taskInput", "正计时测试")
    page.click("#btnStart")
    assert page.is_disabled("#modeTabs [data-mode=countdown]")
    advance(12345)
    page.click("#btnLap")
    page.click("#btnFullscreen")
    advance(22000)
    page.click("#fsLap")
    assert page.text_content("#fsTime") == "00:34"
    page.click("#fsExit")
    advance(3600000)
    page.keyboard.press("l")
    assert page.text_content("#time") == "01:00:34"
    assert page.evaluate("S.running && S.timers.reminder===15 && S.laps.length===3")
    check_timer_layout(page, wait_js)
    page.set_viewport_size({"width": 320, "height": 800})
    page.click("#lapLink")
    with page.expect_download() as download:
        page.click("#exportLaps")
    rows = download.value.path().read_text(encoding="utf-8-sig").splitlines()
    assert rows[1:] == ["1,00:12.34,00:12.34", "2,00:22.00,00:34.34", "3,01:00:00.00,01:00:34.34"]
    page.click("#lapModal [data-close]")
    page.click("#btnNote")
    assert not page.is_visible("#extendFocus")
    page.fill("#sessionNote", "分段笔记")
    page.click("#noteModal [data-close]")
    page.click("#btnPause")
    advance(90000)
    page.click("#themeToggle")
    page.reload()
    page.wait_for_selector("#resumeModal.open")
    assert page.evaluate("S.acc===3634.345 && S.laps.length===3 && S.note==='分段笔记'")
    page.click("#btnResume")
    page.click("#btnEnd")
    assert page.inner_text("#resultNote") == "分段笔记"
    assert "61 分钟" in page.inner_text("#resultSave")
    context.set_offline(True)
    page.click("#resultSave")
    wait_js(page, "!S.startedAt && !!localStorage.pomo_pending && !flushing")
    record, = page.evaluate("JSON.parse(localStorage.pomo_pending)")
    assert record["task"] == "正计时测试" and record["reason"] == "分段笔记"
    assert record["planned_minutes"] == record["actual_minutes"] == 61
    assert page.evaluate("S.mode==='countup' && S.round===0 && !S.laps.length && !localStorage.tomato_timer")
    context.set_offline(False)
    wait_js(page, "!localStorage.pomo_pending && !flushing")

    page.evaluate("window.nowMs=Date.now()-300000; Date.now=()=>window.nowMs")
    page.click("#modeTabs [data-mode=countdown]")
    page.click("#btnCustom")
    page.fill("#downMinutes", "0")
    page.click("#optionsForm [type=submit]")
    assert page.is_visible("#optionSummary.danger")
    page.fill("#downSeconds", "7")
    page.click("#optionsForm [type=submit]")
    page.click("#btnStart")
    page.evaluate("onPageHidden()")
    assert page.evaluate("S.running && !localStorage.pomo_pending_quit")
    advance(7500)
    assert page.text_content("#resultTime") == "00:07.00"
    assert not page.is_visible("#resultSave")
    page.keyboard.press("Escape")
    assert "查看结果" in page.inner_text("#btnStart")
    page.click("#btnStart")
    page.click("#resultContinue")
    assert page.evaluate("S.running && S.remain===7")
    page.click("#btnEnd")
    page.click("#resultReset")

    page.click("#modeTabs [data-mode=interval]")
    page.click("#btnCustom")
    page.set_viewport_size({"width": 568, "height": 320})
    wait_js(page, "timerOptions.offsetHeight===320")
    assert page.evaluate("""()=>{
        const save=document.querySelector('#optionsForm [type=submit]').getBoundingClientRect();
        return save.bottom<=innerHeight && save.top>optionPresets.getBoundingClientRect().bottom;
    }""")
    page.click("#optionPresets button:first-child")
    page.fill("#workSeconds", "20")
    page.fill("#restSeconds", "40")
    page.fill("#intervalRounds", "3")
    page.click("#optionsForm [type=submit]")
    page.set_viewport_size({"width": 320, "height": 800})
    assert page.evaluate("S.total===140 && S.timers.countdown===7")
    page.click("#btnStart")
    advance(20000)
    assert page.text_content("#timerStatus") == "休息 · 1 / 3"
    page.evaluate("onPageHidden()")
    assert page.evaluate("!S.running && !localStorage.pomo_pending_quit")
    advance(20000)
    page.click("#btnStart")
    advance(105000)
    assert page.text_content("#timerStatus") == "专注 · 3 / 3"
    assert page.text_content("#time") == "00:15"
    advance(15000)
    assert "专注 01:00 · 休息 01:20" in page.inner_text("#resultDetail")
    assert "1 分钟" in page.inner_text("#resultSave")
    page.click("#resultSave")
    wait_js(page, "!S.startedAt && !flushing && !localStorage.pomo_pending")
    assert page.evaluate("S.mode==='interval' && S.round===0 && S.remain===140")
    page.reload()
    wait_js(page, "!!STATS && S.mode==='interval' && S.total===140")
    assert page.evaluate("S.timers.countdown===7 && S.timers.reminder===15")
    assert page.evaluate("""()=>{
        const data=deviceSnapshot();
        const current=JSON.parse(validateBackup(data).tomato_settings);
        delete data.timer.timers;
        delete data.timer.mode;
        const legacy=JSON.parse(validateBackup(data).tomato_settings);
        return current.mode==='interval' && current.timers.rounds===3 && current.timers.rest===40 &&
          legacy.mode==='focus' && legacy.timers.reminder===0;
    }""")
    page.click("#modeTabs [data-mode=focus]")
    assert page.text_content("#time") == "25:00"
    assert not errors, errors
    context.close()
    print("PASS: count-up splits, CSV, fullscreen, reload, offline save, custom countdown, interval breaks and totals")


def check_tablet_fullscreen(browser, url, wait_js):
    """A tablet browser can keep a taller layout viewport after rotating to landscape."""
    context = browser.new_context(viewport={"width": 1280, "height": 1293},
                                  screen={"width": 1280, "height": 854},
                                  is_mobile=True, has_touch=True, locale="zh-CN")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "/#focus")
    wait_js(page, "!!STATS && !!window.scenery")
    assert page.evaluate("syncOpen.getBoundingClientRect().bottom<=854")
    page.click("#modeTabs [data-mode=countup]")
    page.fill("#taskInput", "平板测试")
    page.evaluate("S.opts.sound=false")
    page.click("#btnFullscreen")
    page.click("#fsTap")
    session = page.evaluate("S.sessionId")
    assert session and page.is_visible("#fsLap")
    page.click("#fsScene")
    assert page.evaluate("""()=>{
        const done=document.querySelector('#sceneModal [data-close]').getBoundingClientRect();
        return sceneModal.offsetHeight===854 && done.bottom<=854 && sceneMotion.getBoundingClientRect().bottom<done.top;
    }""")
    page.select_option("#sceneTheme", "night")
    page.check("#rotateScene")
    page.click('[data-land="study"]')
    assert not page.is_checked("#rotateScene")
    page.click('[data-dial="matrix"]')
    page.click("#sceneModal [data-close]")
    assert page.evaluate("""['#fsLayer','#timerPanel'].every(q=>
        getComputedStyle(document.querySelector(q+' .landscape')).backgroundImage.includes('study-night.png'))""")

    for width, height in [(1280, 854), (854, 1280), (1024, 768)]:
        if width != 1280:
            page.set_viewport_size({"width": width, "height": height})
        wait_js(page, f"fsLayer.offsetHeight==={height}")
        for panorama in [False, True]:
            page.evaluate("enabled=>scenery.panorama(enabled)", panorama)
            assert page.evaluate("""()=>{
                const rect=selector=>document.querySelector(selector).getBoundingClientRect();
                const layer=rect('#fsLayer'), top=rect('.fs-top'), sub=rect('#fsSub');
                const clock=rect('#fsTime'), task=rect('#fsTask'), hint=rect('#fsHint');
                const scene=rect('#fsLayer .landscape');
                return sub.top>=top.bottom && clock.top>=sub.bottom && clock.bottom<=task.top &&
                    task.height>0 && task.bottom<=hint.top && hint.height>0 && hint.bottom<layer.height*.85 &&
                    scene.bottom===layer.bottom && scene.height>layer.height*.3;
            }"""), (width, height, panorama)
    page.click("#fsQuiet")
    assert page.evaluate("Math.abs(fsTime.getBoundingClientRect().top+fsTime.offsetHeight/2-innerHeight/2)<1")
    page.click("#fsExit")
    assert page.evaluate("S.running && S.sessionId") == session
    page.click("#btnPause")
    page.reload()
    page.wait_for_selector("#resumeModal.open")
    assert page.evaluate("""document.documentElement.dataset.scene==='study' &&
        document.documentElement.dataset.theme==='night' && document.documentElement.dataset.clock==='matrix' &&
        document.documentElement.dataset.framing==='panorama'""")
    assert not errors, errors
    context.close()
    print("PASS: tablet fullscreen with stale viewport, scene picker, saved night scene, panorama, quiet mode and rotation")
