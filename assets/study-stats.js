const studyStats = (() => {
  const labels = {
    dashboard:"Bosh sahifa", lessons:"Darslar", exercises:"Dars mashqlari", mastery:"Dars testi",
    vocab:"Lug‘at", grammar:"Grammatika", reading:"O‘qish", listening:"Tinglab tushunish",
    writing:"Yozish", speaking:"Gapirish", goethe:"Goethe", movie:"Media", roadmap:"Reja",
    flashcards:"Fleshkartalar", articles:"Artikllar", match:"Juftlik topish", spell:"Yozib yodlash",
    quiz:"Tezkor test", srs:"SRS takrorlash", builder:"Gap konstruktori"
  };
  const phoneId=window.androidBase ? (localStorage.phoneStudyId ||= crypto.randomUUID()) : '';
  const phoneTabs=Object.fromEntries([...document.querySelectorAll('.platform-header-nav [data-nav]')]
    .map(button=>[button.dataset.nav,button.getAttribute('aria-label')]));
  const displayPhoneName = name => typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/gu,' ') : '';
  const phoneNameKey = name => displayPhoneName(name).toLowerCase();
  const phoneSection = (tab, id, name) => 'phone:'+tab+':'+id+':'+encodeURIComponent(phoneNameKey(name));
  function groupedPhoneTimes(sections, names) {
    const rows = new Map();
    for (const [key, row] of sections) {
      const [type, tab, id] = key.split(':');
      if (type !== 'phone') continue;
      const label = displayPhoneName(row.deviceName) || names.get(id) || 'Android telefon';
      const groupKey = JSON.stringify([tab, phoneNameKey(label)]);
      const group = rows.get(groupKey) || {tab, label, ms:0};
      group.ms += row.ms;
      rows.set(groupKey, group);
    }
    return [...rows.values()].sort((a,b) => b.ms-a.ms || a.label.localeCompare(b.label) || a.tab.localeCompare(b.tab));
  }
  let phoneName='', sectionName='', readNameAt=0;
  function refreshPhoneName(now) {
    if (!phoneId || now < readNameAt) return;
    readNameAt = now + 10000;
    try {
      const name = JSON.parse(prompt('deutsch-android','{"action":"library"}') || '{}').deviceName;
      phoneName = displayPhoneName(name) || phoneName || 'Android telefon';
    } catch { phoneName ||= 'Android telefon'; }
  }
  const idleMs = 60_000;
  let started = false, lastInput = -Infinity, lastTick = 0, eligibleUntil = 0, section = "", dirty = false;
  let savedAt = 0, selectedDay = "", selectedMonth = "";
  let observedCalendar, calendarObserver;

  function entry(date, type) {
    const log = state.studyStats ??= {};
    return (log[date] ??= {})[type] ??= {ms:0, correct:0, wrong:0, done:0};
  }
  function origin() {
    if (getOpenModal()?.id === "mastery-quiz-modal") return "mastery";
    if (state.activeTab === "practice") return ui.practiceMode;
    if (state.activeTab === "goethe" || state.activeTab === "lessons" && ui.lessonSubTab === "goethe") {
      if (state.activeTab === "goethe" && ui.goetheSubTab === "texts") return "reading";
      return state.activeTab === "goethe" ? ui.goetheSkill : ui.dayGoetheSkill;
    }
    if (state.activeTab === "lessons" && ["reading","exercises","vocab"].includes(ui.lessonSubTab)) return ui.lessonSubTab;
    return state.activeTab;
  }
  function mediaPlaying() {
    const player = document.querySelector("#movie-screen video, .tv-console .movie-stage video");
    return !!(player && !player.paused && !player.seeking && player.readyState >= 3)
      || !!(activeSpeechSession && !activeSpeechSession.paused && window.speechSynthesis?.speaking)
      || !!ui.speakRunning;
  }
  function tick(now = Date.now()) {
    if (!started) return;
    const end = Math.min(now,eligibleUntil);
    if (section && now - lastTick <= 8000) {
      for (let from = lastTick; from < end;) {
        const day = new Date(from);
        const key = getLocalTodayStr(day);
        const until = Math.min(day.setHours(24,0,0,0),end);
        const row=entry(key,section);
        if(sectionName)row.deviceName=sectionName;
        row.ms += until - from;
        from = until;
        dirty = true;
      }
    }
    lastTick = now;
    refreshPhoneName(now);
    sectionName = phoneName;
    const next = phoneId ? phoneSection(state.activeTab,phoneId,phoneName) : origin();
    section = document.getElementById("focus-rest")?.open ? "" : next;
    eligibleUntil = document.visibilityState === "visible" && document.hasFocus()
      ? mediaPlaying() ? now + 2500 : lastInput + idleMs : 0;
  }
  function flush() {
    if (!dirty) return;
    writeState();
    dirty = false;
    savedAt = Date.now();
  }
  function start() {
    if (started) return;
    started = true;
    lastTick = Date.now(); tick(lastTick);
    for (const name of ["pointerdown","keydown","wheel","touchmove","click","input"]) {
      document.addEventListener(name, event => {
        if (!event.isTrusted || document.hidden || !document.hasFocus()) return;
        const now = Date.now();
        tick(now);
        lastInput = now;
        tick(now);
      },{capture:true,passive:true});
    }
    for (const name of ["playing","pause","waiting","seeking","seeked","ended"])
      document.addEventListener(name, event => { if (event.target instanceof HTMLVideoElement) tick(); }, true);
    document.addEventListener("visibilitychange",() => { tick(); if (document.hidden) { lastInput = -Infinity; flush(); } });
    window.addEventListener("blur",() => { tick(); lastInput = -Infinity; flush(); });
    window.addEventListener("focus",() => tick());
    window.addEventListener("pagehide",() => { tick(); flush(); });
    setInterval(() => {
      tick();
      if (dirty && Date.now() - savedAt >= 10000) { flush(); refresh(); refreshStudyChart(); }
    },2000);
  }
  function record(type, outcome = "done", item = "") {
    if (!started || document.hidden || !document.hasFocus()) return;
    const row = entry(getLocalTodayStr(),type || origin());
    if (item) {
      row.items ??= {};
      if (Object.hasOwn(row.items,item)) return;
      row.items[item] = true;
    }
    row[outcome] = (Number(row[outcome]) || 0) + 1;
    dirty = true;
    saveState();
  }
  function reportRows(date) {
    return Object.entries(state.studyStats?.[date] || {}).filter(([key])=>key!=="pomodoroCycles");
  }
  function totals(date) {
    return reportRows(date).reduce((total,[,row])=>{
      for (const key of ["ms","correct","wrong","done"]) total[key] += Number(row?.[key]) || 0;
      return total;
    }, {ms:0,correct:0,wrong:0,done:0});
  }
  function active(date) {
    const day = totals(date);
    const old = state.activityLog?.[date];
    return Object.keys(state.studyStats?.[date]?.pomodoroCycles || {}).length > 0 || day.ms >= 60000 || day.correct + day.wrong + day.done > 0 || !!(old?.words || old?.exercises);
  }
  function streaks() {
    const today = getLocalTodayStr();
    let date = active(today) ? today : addDaysStr(today,-1), current = 0;
    while (active(date)) { current++; date = addDaysStr(date,-1); }
    let best = 0, previous = "", run = 0;
    const dates = [...new Set([...Object.keys(state.activityLog || {}),...Object.keys(state.studyStats || {})])].sort();
    for (const day of dates) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !active(day)) continue;
      run = previous && addDaysStr(previous,1) === day ? run + 1 : 1;
      best = Math.max(run,best); previous = day;
    }
    return {current,best};
  }
  function duration(ms) {
    const seconds = Math.floor(ms / 1000), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
    return hours ? `${hours} soat ${minutes} daq.` : minutes ? `${minutes} daq. ${seconds%60} s` : `${seconds} s`;
  }
  function dateLabel(date, includeDay = true) {
    const [year,month,day]=date.split("-").map(Number);
    const months=["yanvar","fevral","mart","aprel","may","iyun","iyul","avgust","sentabr","oktabr","noyabr","dekabr"];
    return (includeDay ? day+"-" : "")+months[month-1]+" "+year;
  }
  function periodDates(date=selectedDay || getLocalTodayStr()) {
    const monthly=ui.studyCalendarScope==="month", weekly=ui.studyCalendarScope==="week";
    const first=monthly ? date.slice(0,7)+"-01" : weekly ? addDaysStr(date,-6) : date;
    const d=new Date(first+"T12:00:00");
    const length=monthly ? new Date(d.getFullYear(),d.getMonth()+1,0).getDate() : weekly ? 7 : 1;
    return Array.from({length},(_,i)=>addDaysStr(first,i));
  }
  function shiftPeriod(date,step) {
    if(ui.studyCalendarScope!=="month")return addDaysStr(date,step*(ui.studyCalendarScope==="week"?7:1));
    const d=new Date(date.slice(0,7)+"-01T12:00:00");
    d.setMonth(d.getMonth()+step);
    return getLocalTodayStr(d);
  }
  function comparison() {
    const scope=ui.studyCalendarScope, count=scope==="month"?6:scope==="week"?4:7;
    const anchor=selectedDay || getLocalTodayStr();
    const short=d=>d.slice(8)+"."+d.slice(5,7);
    return Array.from({length:count},(_,i)=>{
      const date=i===count-1?anchor:shiftPeriod(anchor,i+1-count);
      const dates=periodDates(date), first=dates[0],last=dates.at(-1);
      const sum={correct:0,wrong:0,ms:0};
      for(const day of dates){const row=totals(day);for(const k of Object.keys(sum))sum[k]+=row[k];}
      const label=scope==="month"?first.slice(5,7)+"/"+first.slice(0,4):scope==="week"?short(first)+"–"+short(last):short(first);
      return {...sum,pomodoro:pomodoroTotals(date),date,label:(i===count-1?"● ":"")+label,title:periodLabel(dates)};
    });
  }
  function trendMarkup(values) {
    const [before,now]=values.slice(-2).map(v=>ui.studyChartMode==="pomodoro"?{...v.pomodoro,title:v.title}:v);
    const change=(key,label,format)=>{
      const old=before[key], current=now[key], delta=current-old;
      const pct=old ? Math.abs(100*delta/old) : 0;
      const amount=pct>0 && pct<0.1 ? "<0,1" : String(Number(pct.toFixed(1))).replace(".",",");
      const badge=!delta ? "0% · O‘zgarmadi" : !old ? "Yangi faollik" : (delta>0?"↑ +":"↓ −")+esc(amount)+"%";
      return `<div class="study-trend-item"><strong>${label}</strong><span data-percent="${old ? 100*delta/old : delta ? "" : 0}" data-trend="${delta>0?"up":delta<0?"down":"flat"}">${badge}</span><small>${format(old)} → ${format(current)}</small></div>`;
    };
    return `<p>Oldingi davr: ${esc(before.title.split(" · ")[1])}</p><div class="study-trends">${ui.studyChartMode==="pomodoro"?change("ms","Pomodoro vaqti",duration)+change("cycles","Yakunlangan sikllar",n=>n+" ta"):change("ms","Faol vaqt",duration)+change("correct","To‘g‘ri javoblar",n=>n+" ta")}</div>`;
  }
  function chartTitle(){return ui.studyChartMode==="pomodoro"?"Pomodoro diagrammasi":"Faollik diagrammasi";}
  function chartCard() {
    const values=comparison(),period=values.at(-1).title;
    return `<section class="study-chart" id="study-chart-card" aria-labelledby="study-chart-title"><div class="study-chart-heading"><h3 id="study-chart-title">${chartTitle()}</h3><div class="study-chart-switch" role="group" aria-label="Diagramma turi">${[["activity","Faollik"],["pomodoro","Pomodoro"]].map(([mode,label])=>`<button type="button" data-action="study-chart-mode" data-mode="${mode}" aria-pressed="${mode===ui.studyChartMode}">${label}</button>`).join("")}</div><span data-chart-period aria-live="polite">${period}</span></div><div data-study-trend>${trendMarkup(values)}</div><p data-chart-hint>${chartHint()}</p><div class="study-chart-frame"><canvas id="progress-activity-chart" role="img" aria-label="${chartTitle()}: ${period}"></canvas></div></section>`;
  }
  let trendFrame=0;
  function refreshTrend(values,animate=false) {
    const el=document.querySelector("#study-chart-card [data-study-trend]");
    if(!el)return;
    cancelAnimationFrame(trendFrame);
    const previous=[...el.querySelectorAll("[data-percent]")].map(n=>n.dataset.display ?? n.dataset.percent);
    el.innerHTML=trendMarkup(values);
    if(!animate || motionPreference.matches)return;
    const transitions=[...el.querySelectorAll("[data-percent]")].flatMap((n,i)=>{
      const raw=previous[i],to=n.dataset.percent;
      if(raw==null || raw==="" || to==="" || Number(raw)===Number(to))return [];
      const label=n.textContent;n.setAttribute("aria-label",label);
      return [{n,from:Number(raw),to:Number(to),label}];
    });
    const start=performance.now();
    function tick(now){
      const t=Math.min(1,(now-start)/360),ease=1-(1-t)**3;
      for(const {n,from,to,label} of transitions){
        const value=from+(to-from)*ease;n.dataset.display=String(value);
        n.dataset.trend=value>0?"up":value<0?"down":"flat";
        n.textContent=t===1?label:(value>0?"↑ +":value<0?"↓ −":"")+Number(Math.abs(value).toFixed(1)).toLocaleString("uz")+"%";
      }
      if(t<1 && el.isConnected)trendFrame=requestAnimationFrame(tick);
    }
    if(transitions.length)tick(start);
  }
  function chartHint(){
    const window=ui.studyCalendarScope==="week"?"4 haftani":ui.studyCalendarScope==="month"?"6 oyni":"7 kunni";
    return window+" solishtiring. ● — tanlangan davr. Boshqa davrni bosib jadvalini oching.";
  }
  function periodLabel(dates) {
    if (ui.studyCalendarScope === "month") return "Oylik · " + dateLabel(dates[0],false);
    if (ui.studyCalendarScope === "week") {
      const first=dates[0], last=dates.at(-1);
      return "Haftalik · " + (first.slice(0,7) === last.slice(0,7) ? Number(first.slice(8)) : dateLabel(first)) + " – " + dateLabel(last);
    }
    return "Kunlik · " + dateLabel(dates[0]);
  }
  function pomodoroTotals(date) {
    const dates=periodDates(date),first=dates[0],start=new Date(first+"T00:00:00");
    const end=new Date(addDaysStr(dates.at(-1),1)+"T00:00:00");
    const runs = state.timerRuns || {};
    const current = activePomodoroRun();
    const startMs = start.getTime(), endMs = end.getTime();
    const overlap = (from, until) => Math.max(0, Math.min(endMs, until) - Math.max(startMs, from));
    let ms = 0, cycles = 0, estimated = 0;
    for (const [id,run] of Object.entries(runs)) {
      if (run?.pomodoro === true && id !== current?.id && Number.isFinite(run.start) && Number.isFinite(run.end)) {
        ms += overlap(run.start, run.end);
      }
    }
    if (current) ms += overlap(current.start, Math.min(Date.now(), current.end));

    const last = getLocalTodayStr(end);
    for (const [day,log] of Object.entries(state.studyStats || {})) {
      if (day < first || day >= last) continue;
      for (const id of Object.keys(log?.pomodoroCycles || {})) {
        cycles++;
        // Older profiles did not label timer runs. A recorded cycle implies 25 minutes of focus.
        if (runs[id]?.pomodoro !== true && current?.id !== id) estimated++;
      }
    }
    return {ms:ms + estimated * 1_500_000,cycles,estimated};
  }
  function pomodoroValues(date) {
    const {ms,cycles,estimated} = pomodoroTotals(date);
    return {note:estimated ? "Eski sikllar: 25 daq." : "Tanaffus vaqti kirmaydi",
      time:duration(ms), cycles:String(cycles)};
  }
  function pomodoroRow({note,time,cycles}) {
    return `<section class="study-pomo" aria-label="Pomodoro statistikasi">
      <div class="study-pomo-content">
        <div class="study-pomo-label"><strong>Pomodoro</strong><span data-study-pomo-note>${note}</span></div>
        <dl><div><dt>Dars vaqti</dt><dd data-study-pomo-time>${time}</dd></div>
          <div><dt>Yakunlangan sikllar</dt><dd data-study-pomo-cycles>${cycles}</dd></div></dl>
      </div>
    </section>`;
  }
  function refreshPomodoro(live=true) {
    const row = document.querySelector("#study-detail .study-pomo");
    if (!row) return;
    if(live && ui.studyChartMode==="pomodoro" && progressChartInstance){
      const b=progressChartInstance.data.periods.at(-1),p=pomodoroTotals(selectedDay);
      if(b.date===selectedDay && (b.pomodoro.ms!==p.ms || b.pomodoro.cycles!==p.cycles)){
        b.pomodoro=p;syncPomodoroSeries(progressChartInstance,progressChartInstance.data.periods);
        progressChartInstance.update("none");
        refreshTrend(progressChartInstance.data.periods);
      }
    }
    for (const [key,value] of Object.entries(pomodoroValues(selectedDay))) {
      const element = row.querySelector(`[data-study-pomo-${key}]`);
      if (element.textContent !== value) element.textContent = value;
    }
  }
  function detail(date) {
    const monthly = ui.studyCalendarScope === "month";
    const weekly=ui.studyCalendarScope==="week", dates=periodDates(date);
    const sections = new Map(), names = new Map();
    for (const day of dates) {
      for (const [key,row] of reportRows(day)) {
        const section = sections.get(key) || {ms:0,correct:0,wrong:0,done:0};
        for (const prop of ['ms','correct','wrong','done']) section[prop] += Number(row?.[prop]) || 0;
        if (key.startsWith('phone:') && displayPhoneName(row?.deviceName)) {
          section.deviceName=displayPhoneName(row.deviceName);
          if (key.split(':').length === 3) names.set(key.split(':')[2],section.deviceName);
        }
        sections.set(key,section);
      }
    }
    const total = dates.map(totals).reduce((sum,day)=>{
      for (const prop of Object.keys(sum)) sum[prop] += day[prop];
      return sum;
    },{ms:0,correct:0,wrong:0,done:0});
    const phoneTimes = groupedPhoneTimes(sections,names);
    const phoneTotal = phoneTimes.reduce((sum,row)=>sum+row.ms,0);
    for (const key of sections.keys()) if (key.startsWith('phone:')) sections.delete(key);
    const records = [...sections.entries()].sort(([,a],[,b])=>b.ms-a.ms);
    const old = dates.reduce((sum,d)=>({words:sum.words+(Number(state.activityLog?.[d]?.words)||0),exercises:sum.exercises+(Number(state.activityLog?.[d]?.exercises)||0)}),{words:0,exercises:0});
    const hasData = records.length || old?.words || old?.exercises;
    const accuracy = total.correct + total.wrong ? Math.round(total.correct * 100 / (total.correct + total.wrong)) + "%" : "—";
    return `<div class="study-detail-head"><h3>${esc(weekly ? dateLabel(dates[0])+" – "+dateLabel(date) : dateLabel(date,!monthly))}</h3>
      <div class="study-scope" role="group" aria-label="Statistika davri">
        <button type="button" data-action="study-scope" data-scope="day" aria-pressed="${!monthly && !weekly}">Kunlik</button>
        <button type="button" data-action="study-scope" data-scope="week" aria-pressed="${weekly}">Haftalik</button>
        <button type="button" data-action="study-scope" data-scope="month" aria-pressed="${monthly}">Oylik</button>
      </div></div>${pomodoroRow(pomodoroValues(date))}
      <div class="study-detail-data"><dl class="study-metrics">
        <div><dt>Faol vaqt</dt><dd>${duration(total.ms)}</dd></div>
        <div><dt>To‘g‘ri</dt><dd>${total.correct}</dd></div>
        <div><dt>Xato</dt><dd>${total.wrong}</dd></div>
        <div><dt>Aniqlik</dt><dd>${accuracy}</dd></div>
        <div><dt>Bahosiz amallar</dt><dd>${total.done}</dd></div>
      </dl>
      <details class="phone-study" ${document.querySelector('.phone-study')?.open ? 'open' : ''}>
        <summary>Telefon ilovasi <b>${duration(phoneTotal)}</b></summary>
        ${phoneTimes.map(row=>{
          const page=labels[row.tab] || phoneTabs[row.tab] || (row.tab==='practice'?'Kartalar':'Boshqa sahifa');
          return `<div style="display:flex;justify-content:space-between;gap:.6rem"><span style="overflow-wrap:anywhere">${esc(row.label+' · '+page)}</span><b style="white-space:nowrap">${duration(row.ms)}</b></div>`;}).join('')||'<div>Bu davrda telefon faolligi yo‘q.</div>'}
      </details>
      ${hasData ? `<div id="study-breakdown" class="study-breakdown" role="region"
        aria-label="Bo‘limlar bo‘yicha statistika" tabindex="0" data-study-scroll>
        ${records.map(([key,row])=>`<div class="study-record"><strong>${esc(labels[key] || key)}</strong><span>${duration(row.ms)}</span>
          <span>${row.correct} to‘g‘ri · ${row.wrong} xato${row.done ? ` · ${row.done} baholanmagan` : ""}</span></div>`).join("")}
        ${!records.length && old ? `<p>Avvalgi qaydlar · ${Number(old.words) || 0} so‘z, ${Number(old.exercises) || 0} mashq</p>` : ""}
      </div>` : phoneTotal ? '' : ('<p class="study-empty">' + (monthly ? 'Bu oy uchun bo‘limlar bo‘yicha faollik qayd etilmagan.' : weekly ? 'Bu 7 kun uchun faollik qayd etilmagan.' : 'Bu kun uchun bo‘limlar bo‘yicha faollik qayd etilmagan.') + '</p>')}</div>`;
  }
  function monthSummary() {
    const dates = [...new Set([...Object.keys(state.activityLog || {}),...Object.keys(state.studyStats || {})])]
      .filter(date => date.startsWith(selectedMonth + "-"));
    const time = dates.reduce((sum,date)=>sum + totals(date).ms,0);
    return dates.filter(active).length + " faol kun · " + duration(time);
  }
  function render() {
    const today = getLocalTodayStr();
    if (!selectedDay) {
      const previous = ui.studyCalendarDay;
      selectedDay = /^\d{4}-\d\d-\d\d$/.test(previous) && previous <= today &&
        Number.isFinite(Date.parse(previous)) ? previous : today;
    }
    selectedMonth ||= selectedDay.slice(0,7);
    const first = new Date(selectedMonth + "-01T12:00:00");
    const before = (first.getDay() + 6) % 7;
    const size = new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
    const dates=periodDates(), inPeriod=new Set(dates);
    const spill=Math.max(0,dates.filter(day=>day.slice(0,7)<selectedMonth).length);
    const lead=before+(spill>before ? 7 : 0);
    const unit=ui.studyCalendarScope==="month"?"oy":ui.studyCalendarScope==="week"?"hafta":"kun";
    const {current,best} = streaks();
    return `<section class="study-report" id="study-report" aria-label="Kunlik statistika">
      <div class="study-head"><div><h2>Kunlik faollik</h2><p>Faol o‘qish vaqti va mashq natijalari</p></div>
        <div class="study-streak"><span><strong data-study-streak>${current}</strong> kun ketma-ket</span><span>Rekord <strong data-study-best>${best}</strong> kun</span></div></div>
      <div class="study-report-grid"><div class="study-calendar" data-period="${ui.studyCalendarScope}">
        <div class="study-calendar-head">
          <button type="button" data-action="study-month" data-step="-1" aria-label="Oldingi ${unit}" title="Oldingi ${unit}">‹</button>
          <strong>${esc(dateLabel(selectedMonth + "-01",false))}</strong>
          <button type="button" data-action="study-month" data-step="1" aria-label="Keyingi ${unit}" title="Keyingi ${unit}" ${shiftPeriod(selectedDay,1) > today ? "disabled" : ""}>›</button></div>
        <div class="study-calendar-days">
          ${["Du","Se","Ch","Pa","Ju","Sh","Ya"].map(label=>`<span>${label}</span>`).join("")}
          ${'<span></span>'.repeat(lead-spill)}
          ${Array.from({length:size+spill},(_,i)=>{
            const date=addDaysStr(selectedMonth+"-01",i-spill);
            const data = totals(date), marked = data.ms > 0 || data.correct + data.wrong + data.done > 0 || active(date);
            return `<button type="button" data-action="study-day" data-date="${date}" data-marked="${marked}" data-in-period="${inPeriod.has(date)}"
              aria-label="${dateLabel(date)}${inPeriod.has(date) ? ' · Diagramma davrida' : ''}"
              aria-pressed="${selectedDay === date}" title="${esc(dateLabel(date))} · ${duration(data.ms)}"
              ${date === today ? 'aria-current="date"' : ""} ${date > today ? "disabled" : ""}>${Number(date.slice(8))}</button>`;
          }).join("")}
        </div>
        <div class="study-calendar-foot"><span><i></i> <span data-study-month-summary>${monthSummary()}</span></span><button type="button" data-action="study-today">Bugun</button></div>
      </div><div id="study-detail" class="study-detail">${detail(selectedDay)}</div></div>

      <p class="study-foot">Bosh sahifadagi vaqt hisoblanmaydi. Boshqa bo‘limlarda vaqt sahifa oldinda turganda hisoblanadi. 1 daqiqa harakatsizlikdan so‘ng hisob pauzaga o‘tadi. Ovozli mashq yoki film ijro etilsa davom etadi. Kun seriyaga kamida 1 daqiqa faol vaqt yoki bitta mashq qayd etilganda qo‘shiladi.</p>
    </section>`;
  }
  function observeCalendarHeight() {
    const calendar = document.querySelector("#study-report .study-calendar");
    if (calendar === observedCalendar) return;
    calendarObserver?.disconnect();
    observedCalendar = calendar;
    if (!calendar) return;

    const matchHeight = () => {
      const height = calendar.getBoundingClientRect().height;
      if (height > 0) calendar.parentElement.style.setProperty("--study-calendar-height", height + "px");
    };
    matchHeight();
    calendarObserver = new ResizeObserver(matchHeight);
    calendarObserver.observe(calendar, {box:"border-box"});
  }

  function refresh() {
    if (!document.getElementById("study-report")) return;
    refreshPomodoro();
    const {current,best} = streaks();
    document.querySelector("[data-study-streak]").textContent = current;
    document.querySelector("[data-study-best]").textContent = best;
    document.querySelector("[data-study-month-summary]").textContent = monthSummary();
    const day = document.querySelector('[data-action="study-day"][data-date="' + getLocalTodayStr() + '"]');
    if (day) {
      const data = totals(day.dataset.date);
      day.dataset.marked = data.ms > 0 || active(day.dataset.date);
      day.title = dateLabel(day.dataset.date) + " · " + duration(data.ms);
    }
    if (selectedDay) {
      const current = document.querySelector("#study-detail .study-detail-data");
      const fresh = document.createElement("template");
      fresh.innerHTML = detail(selectedDay);
      const next = fresh.content.querySelector(".study-detail-data");
      if (current && !current.isEqualNode(next)) {
        const previousList = current.querySelector(".study-breakdown");
        const scrollTop = previousList?.scrollTop || 0;
        const hadFocus = !!previousList && document.activeElement === previousList;
        current.replaceWith(next);
        const nextList = next.querySelector(".study-breakdown");
        if (nextList) {
          nextList.scrollTop = scrollTop;
          if (hadFocus) nextList.focus({preventScroll:true});
        }
      }
    }
  }
  function refreshPeriod(animate) {
    const next = document.createElement("template");
    next.innerHTML = detail(selectedDay);
    const detailPanel = document.getElementById("study-detail");
    for (const selector of [".study-detail-head", ".study-detail-data"]) {
      detailPanel.querySelector(selector).replaceWith(next.content.querySelector(selector));
    }
    refreshPomodoro(false);refreshStudyChart(animate);
  }
  const periodAnimations=new Set();
  function animateChange(el,frames,timing) {
    const fx=el.animate(frames,timing);
    periodAnimations.add(fx);
    fx.onfinish=fx.oncancel=()=>periodAnimations.delete(fx);
  }
  function updateCalendar(userChange=false,direction=0) {
    const animate=userChange && !motionPreference.matches && typeof Element.prototype.animate==="function";
    const cells=()=>document.querySelectorAll("#study-report [data-action=study-day]");
    const previous=new Map();
    if(animate)for(const el of cells())previous.set(el.dataset.date,{
      color:getComputedStyle(el).backgroundColor,selected:el.dataset.inPeriod
    });
    for(const fx of periodAnimations)fx.cancel();
    periodAnimations.clear();
    const tpl=document.createElement("template");tpl.innerHTML=render();
    document.querySelector("#study-report .study-calendar").replaceWith(tpl.content.querySelector(".study-calendar"));
    const period=periodLabel(periodDates());
    document.querySelector("#study-chart-card [data-chart-period]").textContent=period;
    document.querySelector("[data-chart-hint]").textContent=chartHint();
    document.getElementById("progress-activity-chart").setAttribute("aria-label",chartTitle()+": "+period);
    observeCalendarHeight();refreshPeriod(animate);
    if(!animate)return;
    const timing={duration:360,easing:"cubic-bezier(.2,.7,.2,1)"};
    if(direction){
      const grid=document.querySelector("#study-report .study-calendar-days");
      animateChange(grid,[{transform:`translateX(${Math.sign(direction)*Math.min(grid.clientWidth*.14,48)}px)`,opacity:.32},{transform:"translateX(0)",opacity:1}],timing);
    }
    // Also signal a date change when both periods have identical chart values.
    const plot=document.querySelector("#study-chart-card .study-chart-frame");
    if(plot)animateChange(plot,[{opacity:.55},{opacity:1}],timing);
    for(const el of cells()){
      const old=previous.get(el.dataset.date);
      if(!old || old.selected!==el.dataset.inPeriod)
        animateChange(el,[{backgroundColor:old?.color || "transparent"},{backgroundColor:getComputedStyle(el).backgroundColor}],timing);
    }
    for(const el of document.querySelectorAll("#study-report .study-calendar-head strong, #study-detail .study-detail-head h3, #study-detail .study-pomo-content, #study-detail .study-detail-data, #study-detail .study-scope [aria-pressed=true], #study-chart-card [data-chart-period], #study-chart-card [data-study-trend], #study-chart-card [data-chart-hint]"))
      animateChange(el,[{opacity:.45,transform:"translateY(4px)"},{opacity:1,transform:"translateY(0)"}],timing);
  }
  function select(action, options) {
    const today = getLocalTodayStr();
    if(action==="study-chart-mode"){
      const mode=options.mode==="pomodoro"?"pomodoro":"activity";
      if(mode===ui.studyChartMode)return;
      ui.studyChartMode=mode;rememberWorkspace();
      document.querySelectorAll(".study-chart-switch button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
      document.getElementById("study-chart-title").textContent=chartTitle();
      document.getElementById("progress-activity-chart").setAttribute("aria-label",chartTitle()+": "+periodLabel(periodDates()));
      refreshTrend(comparison());renderDashboardChart();return;
    }
    if (action === "study-scope") {
      const scope=["month","week"].includes(options.scope)?options.scope:"day";
      if(scope===ui.studyCalendarScope)return;
      ui.studyCalendarScope=scope;
      rememberWorkspace();
      updateCalendar(true);
      document.querySelector('.study-scope button[aria-pressed="true"]')?.focus({preventScroll:true});
      return;
    }
    if (action === "study-day") {
      if(options.drill || options.action==="study-day")ui.studyCalendarScope = "day";
      selectedDay = ui.studyCalendarDay = options.date;
      rememberWorkspace();
      selectedMonth = selectedDay.slice(0,7);
      updateCalendar(true);
      document.querySelector('[data-action="study-day"][aria-pressed="true"]')?.focus({preventScroll:true});
      return;
    }
    const previousDay=selectedDay;
    if (action === "study-today") {
      selectedDay = today; selectedMonth = today.slice(0,7);
    } else {
      const next=shiftPeriod(selectedDay,Number(options.step));
      if(next>today)return;
      selectedDay=next;
      selectedMonth=next.slice(0,7);
    }
    ui.studyCalendarDay = selectedDay;
    rememberWorkspace();
    updateCalendar(previousDay!==selectedDay, action==="study-month"?Number(options.step):0);
    const arrow=action==="study-month" && document.querySelector(`[data-action="study-month"][data-step="${Number(options.step)}"]:enabled`);
    (arrow || document.querySelector('[data-action="study-day"][aria-pressed="true"]'))?.focus({preventScroll:true});
  }
  return {flush,chartCard,refreshTrend,comparison,periodDates,start,tick,record,active,streaks,totals,render,select,refresh,refreshPomodoro,observeCalendarHeight};
})();
