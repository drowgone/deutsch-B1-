// Browser storage is a cache. The loopback server shares the profile across browsers.
const profileSync = (() => {
  const endpoint = (window.androidBase || "") + "/api/study-profile";
  const available = location.protocol === "http:" && ["localhost","127.0.0.1"].includes(location.hostname);
  const headers = {"X-Deutsch-Profile":"1","Content-Type":"application/json"};
  const gameFields = new Set(["quizRuns","quizBestStreak","practiceEcoFilters"]);
  let baseline = {}, view = {}, pending, saveJournal, ready = false, loaded = false, flight, scheduled;

  const jsonCopy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const isRecord = value => value && typeof value === "object" && !Array.isArray(value);

  function changesBetween(before, after, path = [], changes = []) {
    if (before === after) return changes;
    if (isRecord(before) && isRecord(after) && path.length < 12 &&
        !(path[0] === "workspace" && ["ui","focusTimer","avatarRoute"].includes(path[1])) &&
        !(path[0] === "subtitles" && path.length === 2) &&
        !(path[0] === "state" && path[1] === "quizRuns" && path.length === 3)) {
      for (const key of new Set([...Object.keys(before),...Object.keys(after)])) {
        if (["__proto__","prototype","constructor"].includes(key)) continue;
        changesBetween(Object.hasOwn(before,key) ? before[key] : undefined,
          Object.hasOwn(after,key) ? after[key] : undefined,[...path,key],changes);
      }
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      if (!(window.androidBase && (path[0] === "workspace" || path.join(".") === "state.activeTab")))
        changes.push({path,before,value:after});
    }
    return changes;
  }

  async function request(options = {}, query = "") {
    const response = await fetch(endpoint + query,{headers,cache:"no-store",signal:AbortSignal.timeout(4000),...options});
    if (!response.ok) throw Object.assign(Error("Profile sync failed: " + response.status),{status:response.status});
    const data=await response.json();
    if(query.startsWith("?library=") && window.androidBase && isRecord(data)) {
      data.localOutbox=(response.headers?.get("X-Deutsch-Library-Blocked")||"").split(",").filter(Boolean);
    }
    return data;
  }

  function schedule(delay = 260) {
    if (!ready || scheduled) return;
    scheduled = setTimeout(() => { scheduled = undefined; flush(); },delay);
  }

  function flush() {
    if (!available || !saveJournal) return Promise.resolve(false);
    if (flight) return flight;
    clearTimeout(scheduled);
    scheduled = undefined;
    if (!pending) {
      const changes = changesBetween(baseline,view);
      if (!changes.length) return Promise.resolve(true);
      const token = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
      pending = {body:JSON.stringify({token,initial:!Object.keys(baseline).length,changes}),view};
    }

    flight = (async () => {
      try {
        await saveJournal({baseline,pending});
        await request({method:"POST",body:pending.body,keepalive:new Blob([pending.body]).size < 60000});
        baseline = pending.view;
        pending = undefined;
        await saveJournal({baseline});
        return true;
      } catch {
        return false;
      }
    })();
    flight.then(ok => {
      flight = undefined;
      if (!ok) schedule(4000);
      else if (baseline !== view) schedule();
    });
    return flight;
  }

  async function start(local, journal, write, firstProfile) {
    if (!available) return local;
    saveJournal = write;
    baseline = journal?.baseline || {};
    pending = journal?.pending;
    view = jsonCopy(local);
    let remote;
    // Show the readable server profile without overwriting edits we still owe it.
    const fallback = () => {
      if (!isRecord(remote?.state)) return local;
      const result = jsonCopy({...local,...remote});
      for (const {path,value} of changesBetween(baseline,local)) {
        let target=result;
        for (const key of path.slice(0,-1)) {
          if (!isRecord(target[key])) target[key]={};
          target=target[key];
        }
        if (value===undefined) delete target[path.at(-1)];
        else target[path.at(-1)]=jsonCopy(value);
      }
      return result;
    };
    try {
      if (firstProfile != null) remote = firstProfile;
      else {
        try { remote = await request(); }
        catch (error) {
          if (window.androidBase || (error.status && error.status < 500)) throw error;
          remote = await request();
        }
      }
      if (remote.workspace?.backupResume) {
        pending = undefined;
        baseline = view = jsonCopy(remote);
        await saveJournal({baseline});
        loaded = true;
        return remote;
      }
      // A pending request keeps its ID across retries. Then publish edits after that checkpoint.
      while (pending || changesBetween(baseline,view).length) {
        if (!await flush()) return fallback();
        remote = await request();
      }
      loaded = true;
      return {...local,...remote};
    } catch {
      return fallback();
    }
  }

  function activate(profile) {
    if (!available) return;
    view = jsonCopy(profile);
    if (loaded) {
      baseline = view;
      saveJournal({baseline});
    }
    ready = true;
    setTimeout(libraryPoll,600);
    schedule();
  }

  function update(key, value) {
    if (!available || !ready) return;
    view = {...view,[key]:jsonCopy(value)};
    schedule();
  }

  async function snapshot(local) {
    if (!available) return jsonCopy(local);
    for (const [key,value] of Object.entries(local)) update(key,value);
    do { if (!await flush()) throw Error("Profil serverga saqlanmadi."); }
    while (pending || changesBetween(baseline,view).length);
    return {...jsonCopy(local),...await request()};
  }

  async function confirmLibraryEntries(key, entries, matches) {
    if (!available || !ready) return false;
    try {
      for (let attempt=0; attempt<3; attempt++) {
        if (!await flush()) return false;
        if (pending || changesBetween(baseline,view).length) continue;
        const remote = await request();
        const rows = remote.state?.[key];
        return Array.isArray(rows) && entries.every(entry => rows.some(row => matches(row,entry)));
      }
    } catch { /* The local edit remains in the normal retry journal. */ }
    return false;
  }

  async function importProfile(profile) {
    if (!await flush()) throw Error("Pending profile changes could not be saved.");
    const previous = await request();
    const changes = Object.entries(profile).map(([key,value]) => ({path:[key],before:previous[key],value}));
    const token = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    await request({method:"POST",body:JSON.stringify({token,changes})});
    const remote = await request();
    baseline = view = jsonCopy(remote);
    await saveJournal({baseline});
    loaded = true;
    return remote;
  }

  async function refreshTimer() {
    if (!available || !await flush()) return;
    const checkpoint = view.workspace?.focusTimer;
    try {
      const result = await request({},"?focus-timer");
      if (!Object.hasOwn(result,"focusTimer")) return;
      const {focusTimer} = result;
      if (pending || flight || JSON.stringify(view.workspace?.focusTimer) !== JSON.stringify(checkpoint) ||
          JSON.stringify(checkpoint ?? null) === JSON.stringify(focusTimer)) return;
      baseline = {...baseline,workspace:{...baseline.workspace,focusTimer}};
      view = {...view,workspace:{...view.workspace,focusTimer}};
      saveJournal({baseline});
      return {focusTimer};
    } catch {}
  }

  let revision = "", polling = false, manual, libraryRenderPending=false;
  const same = (a,b) => a===b || JSON.stringify(a) === JSON.stringify(b);
  const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

  function refreshPhone() {
    if (manual) return manual;
    if (!window.androidBase || !ready || replacingProfile) return Promise.resolve({status:"busy"});
    manual = (async () => {
      const phoneStatus = action => JSON.parse(prompt("deutsch-android",JSON.stringify({action})) || "{}");
      const link = phoneStatus("library");
      if (!link.paired) return {status:"unpaired"};
      if (!link.wifi) return {status:"offline"};
      // Use the same authenticated, cache-free heartbeat as the Eco connection indicator.
      const reachable = async () => (await probePhoneEco(2400)).connected;
      if (!await reachable()) return {status:"offline"};
      const requested=phoneStatus("sync-profile");
      if (!requested.paired || !requested.wifi) return {status:"offline"};
      const initialVideos=requested.videoReceipt;
      let hadOutgoing=Boolean(requested.profiles || requested.readyClips);
      const deadline = Date.now()+15000;
      let delay = 250;
      while (Date.now() < deadline && !replacingProfile) {
        if (!polling) {
          studyStats.flush();
          update("state",state); // Include edits still waiting for the normal save timer.
          hadOutgoing ||= Boolean(pending || changesBetween(baseline,view).length);
          const written=await flush();
          const checkpoint = view.state;
          if (written && !pending && !changesBetween(baseline,view).length &&
              !changesBetween(checkpoint,state,["state"]).length) {
            try {
              // The phone relay returns 503 until its durable outbox is acknowledged.
              const remote = await request({}, "?first-phone-profile");
              if (!pending && !flight && !replacingProfile && checkpoint === view.state &&
                  !changesBetween(checkpoint,state,["state"]).length) {
                const outcome=await applyPhoneSnapshot(remote);
                if (!["updated","unchanged"].includes(outcome.status)) return outcome;
                const mediaDeadline=Math.min(deadline,Date.now()+3200);
                while(true) {
                  const status=phoneStatus("sync-status");
                  const media=status.media;
                  if (!media || (media.checked && media.online && !media.missing && !status.readyClips && !status.profiles)) {
                    if(outcome.status==="unchanged" && (hadOutgoing || status.videoReceipt!==initialVideos)) {
                      return {...outcome,status:"synced"};
                    }
                    return outcome;
                  }
                  if(Date.now()>=mediaDeadline || !status.wifi || !status.paired || replacingProfile) {
                    return {...outcome,status:"pending"};
                  }
                  await pause(250);
                }
              }
            } catch(error) {
              if (error.status!==503) return {status:error.status===401||error.status===403?"unpaired":"retry"};
            }
          }
        }
        await pause(delay);
        delay=Math.min(delay*2,1000);
      }
      return {status:await reachable()?"retry":"offline"};
    })().catch(() => ({status:"retry"})).finally(() => {manual=undefined;});
    return manual;
  }

  async function applyPhoneSnapshot(remote) {
    if (!isRecord(remote) || !Array.isArray(remote.baseLessons)) return {status:"retry"};
    const incoming = Object.fromEntries(Object.entries(remote.state || {}).filter(([key]) =>
      key !== "activeTab" && Object.hasOwn(state,key)));
    const baseChanged = !same(BUILTIN_LESSONS,remote.baseLessons);
    const stateChanged = Object.keys(incoming).some(key => !same(state[key],incoming[key]));
    if (!baseChanged && !stateChanged) return {status:"unchanged"};
    const feedback=window.studyTransferFeedback;
    const previous={state,baseLessons:BUILTIN_LESSONS};
    const next={state:incoming,baseLessons:remote.baseLessons};
    const waveKinds=feedback?.largeProfileKinds(previous,next) || [];
    // A small, newly received lesson still gets the corner effect after the loader.
    const cornerKinds=(feedback?.backgroundProfileKinds?.(previous,next) || [])
      .filter(kind=>kind==="lesson" && !waveKinds.includes(kind));
    const before = new Set(getAllWords().map(w => w.id));
    const previousGame = Object.fromEntries([...gameFields].map(key=>[key,state[key]]));
    const normalStateChanged = Object.keys(incoming).some(key=>!gameFields.has(key) && !same(state[key],incoming[key]));
    let baseSaved = true;
    if (baseChanged) {
      try { localStorage.setItem("phone-base-lessons-v1",JSON.stringify(remote.baseLessons)); }
      catch { baseSaved = false; }
      BUILTIN_LESSONS.length = 0;
      for (const lesson of remote.baseLessons) BUILTIN_LESSONS.push(lesson);
    }
    Object.assign(state,incoming);
    baseline = {...baseline,state:{...baseline.state,...jsonCopy(incoming)}};
    view = {...view,state:{...view.state,...jsonCopy(incoming)}};
    const gameChanged = Object.keys(incoming).some(key=>gameFields.has(key) && !same(previousGame[key],incoming[key]));
    const quizMigrated = gameChanged && mergeQuizEcoState();
    const filtersApplied = gameChanged && applyPracticeEcoFilters();
    if (quizMigrated) update("state",state);
    const saved = Promise.all([persistImportRecovery(state),saveJournal({baseline})]);
    if (baseChanged || normalStateChanged) {
      rebuildFastSets();
      applyTheme();
      reconcileLibrary(before);
    }
    if (filtersApplied) { resetFlashcards(); reconfigurePractice(); }
    if ((baseChanged || normalStateChanged || filtersApplied && state.activeTab === "practice") && state.activeTab !== "movie") render({keepScroll:true});
    else if (gameChanged) refreshQuizEcoView();
    const persisted = (await saved).every(Boolean);
    if(baseSaved && persisted && cornerKinds.length) feedback.afterBackground(cornerKinds);
    return baseSaved && persisted ? {status:"updated",waveKinds} : {status:"storage"};
  }
  function emptyLibraryValue(value) {
    return value===undefined || (Array.isArray(value) && !value.length) ||
      (isRecord(value) && !Object.keys(value).length);
  }

  function refreshLibraryView() {
    if (!libraryRenderPending) return;
    if (state.activeTab==='movie') {libraryRenderPending=false;return;}
    // Save new lessons now; leave the current player uninterrupted.
    if (state.activeTab==='lessons' && document.querySelector('.lesson-video iframe')) return;
    libraryRenderPending=false;
    render({keepScroll:true});
  }

  async function libraryPoll() {
    if (!ready || polling || manual || document.hidden || replacingProfile) return;
    polling = true;
    try {
      studyStats.flush();
      await flush(); // A failed push should not hide safe incoming fields.
      const checkpoint = baseline.state;
      const result = await request({}, "?library=" + revision);
      if (!result.revision || manual || replacingProfile) return;
      if (!result.library) {refreshLibraryView();return;}
      const remote=result.library;
      const blocked=new Set(result.localOutbox||[]);
      const keys=Object.keys(remote);
      const matches=(key,value)=>{
        const before=checkpoint?.[key];
        return same(before,value) || (before===undefined && emptyLibraryValue(value));
      };
      const safe=keys.filter(key=>Object.hasOwn(state,key) && !blocked.has("*") && !blocked.has(key) &&
        matches(key,baseline.state?.[key]) && matches(key,view.state?.[key]) && matches(key,state[key]));
      const changed=safe.filter(key=>!same(state[key],remote[key]));
      if(changed.length) {
        const gameChanged=changed.some(key=>gameFields.has(key));
        const contentChanged=changed.some(key=>!gameFields.has(key) && !['themeMode','studyStats'].includes(key));
        const before=contentChanged ? new Set(getAllWords().map(word=>word.id)) : null;
        const patch=Object.fromEntries(changed.map(key=>[key,remote[key]]));
        const feedback=window.androidBase && window.studyTransferFeedback;
        const waveKinds=feedback?.backgroundProfileKinds?.({state},{state:patch}) || [];
        Object.assign(state,patch);
        if(changed.includes('themeMode'))applyTheme();
        baseline={...baseline,state:{...baseline.state,...jsonCopy(patch)}};
        view={...view,state:{...view.state,...jsonCopy(patch)}};
        if(gameChanged){
          if(mergeQuizEcoState())update("state",state);
          if(applyPracticeEcoFilters()){
            resetFlashcards(); reconfigurePractice();
            if(state.activeTab==="practice")libraryRenderPending=true;
          }
          refreshQuizEcoView();
        }
        const saved=Promise.all([persistImportRecovery(state),saveJournal({baseline,pending})]);
        if(waveKinds.length) saved.then(results=>{if(results.every(Boolean))feedback.afterBackground(waveKinds);}).catch(()=>{});
        if(state.activeTab==="dashboard"){studyStats.refresh();refreshStudyChart();}
        if(contentChanged) {
          if(typeof rebuildFastSets==='function')rebuildFastSets();
          reconcileLibrary(before);
          libraryRenderPending=true;
        }
      }
      refreshLibraryView();
      if(keys.every(key=>safe.includes(key) || !Object.hasOwn(state,key)))revision=result.revision;
    } catch { /* Retry at the next poll. */ }
    finally { polling = false; }
  }
  if (available) {
    setInterval(libraryPoll,window.androidBase ? 2500 : 5000);
    document.addEventListener("visibilitychange",libraryPoll);
    window.addEventListener("online",libraryPoll);
  }
  window.addEventListener("online",flush);
  return {libraryPoll,refreshPhone,confirmLibraryEntries,available,start,activate,update,flush,snapshot,importProfile,refreshTimer};
})();
