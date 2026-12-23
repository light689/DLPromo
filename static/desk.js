(() => {
  const layer = $("#bootLayer"),
    task = $("#deskTask");
  const mainTask = $("#taskInput");
  const show = () => {
    layer.classList.remove("hide");
    task.value = mainTask.value;
    layer.scrollTop = 0;
    paint();
    layer.focus({ preventScroll: true });
  };
  function leave(target) {
    $("#bootEnter").click();
    const el = document.getElementById(target);
    const section = el.closest("section");
    const destination =
      target === "optSound" ? el.closest(".opts") : section || el;
    destination.scrollIntoView({ block: "start" });
    if (target === "goalName") el.focus({ preventScroll: true });
    else {
      destination.tabIndex = -1;
      destination.focus({ preventScroll: true });
    }
  }
  function clock() {
    if (layer.classList.contains("hide")) return;
    const mode = { focus: "专注", short: "短休", long: "长休" }[S.mode];
    const time = $("#time").textContent;
    if ($("#deskTime").textContent !== time) $("#deskTime").textContent = time;
    $("#deskMode").textContent =
      mode +
      " · " +
      (S.running ? "计时中" : S.startedAt ? "已暂停" : "准备就绪");
    $("#deskStart").textContent = S.running
      ? "返回计时"
      : (S.startedAt ? "继续" : "开始") + mode;
    task.readOnly = !!S.startedAt || S.mode !== "focus";
    task.hidden = S.mode !== "focus";
    $("#deskSync").textContent = $("#netState").textContent;
  }
  function paint() {
    if (layer.classList.contains("hide")) return;
    clock();
    $("#deskDate").textContent = new Date().toLocaleDateString("zh-CN", {
      month: "long",
      day: "numeric",
      weekday: "long",
    });
    const days = STATS?.daily?.slice(-7) || [];
    const today = days.at(-1);
    $("#deskMinutes").textContent = today?.minutes ?? "—";
    // Daily totals include skips, so display credited sessions.
    $("#deskDone").textContent = today ? today.count - today.abandons : "—";
    $("#deskStreak").textContent = STATS?.current_streak ?? "—";
    $("#deskTotal").textContent = days.length
      ? days.reduce((n, d) => n + d.minutes, 0) + " 分钟"
      : "";
    const max = Math.max(1, ...days.map((d) => d.minutes));
    $("#deskChart").replaceChildren(
      ...days.map((d) => {
        const col = document.createElement("div"),
          bar = document.createElement("i");
        bar.style.height = Math.max(3, (48 * d.minutes) / max) + "px";
        const label = "日一二三四五六"[new Date(d.date + "T12:00:00").getDay()];
        col.append(String(d.minutes), bar, "周" + label);
        col.title = d.date + " · " + d.minutes + " 分钟";
        return col;
      }),
    );
    const tasks = taskView().filter(
      (t) => t.target_pomos && t.completed_pomos < t.target_pomos,
    );
    const list = $("#deskList");
    list.replaceChildren();
    for (const t of tasks.slice(0, 3)) {
      const row = document.createElement("button"),
        name = document.createElement("span");
      name.textContent = t.name;
      row.append(name, t.completed_pomos + " / " + t.target_pomos);
      row.disabled = task.readOnly;
      row.onclick = () => {
        mainTask.value = task.value = t.name;
        task.focus();
      };
      list.append(row);
    }
    if (!tasks.length) {
      const add = document.createElement("button");
      add.textContent = "＋ 添加待办目标";
      add.dataset.jump = "goalName";
      list.append(add);
    }
  }
  task.oninput = () => {
    mainTask.value = task.value;
  };
  task.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) $("#deskStart").click();
  };
  $("#deskStart").onclick = () => {
    leave("ringWrap");
    if (!S.running) startTimer();
  };
  $("#deskOpen").onclick = show;
  layer.addEventListener("click", (e) => {
    const link = e.target.closest("[data-jump]");
    if (link) leave(link.dataset.jump);
  });
  layer.addEventListener("keydown", (e) => {
    if (e.key === "Escape") leave("ringWrap");
    if (e.key !== "Tab") return;
    const items = [
      ...layer.querySelectorAll("button:enabled,input:not([hidden]),select"),
    ];
    if (e.shiftKey && e.target === items[0]) {
      e.preventDefault();
      items.at(-1).focus();
    } else if (!e.shiftKey && e.target === items.at(-1)) {
      e.preventDefault();
      items[0].focus();
    }
  });
  new MutationObserver(clock).observe($("#time"), { childList: true });
  new MutationObserver(paint).observe($("#taskMap"), { childList: true });
  document.addEventListener("deskupdate", paint);
  window.addEventListener("online", clock);
  window.addEventListener("offline", clock);
  if (document.querySelector(".modal.open")) layer.classList.add("hide");
  else show();
})();
