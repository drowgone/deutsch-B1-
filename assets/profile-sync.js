// Browser storage is a cache. The loopback server shares the profile across browsers.
const profileSync = (() => {
  const endpoint = (window.androidBase || "") + "/api/study-profile";
  const available = location.protocol === "http:" && ["localhost","127.0.0.1"].includes(location.hostname);
  const headers = {"X-Deutsch-Profile":"1","Content-Type":"application/json"};
  let baseline = {}, view = {}, pending, saveJournal, ready = false, loaded = false, flight, scheduled;

  const jsonCopy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const isRecord = value => value && typeof value === "object" && !Array.isArray(value);

  function changesBetween(before, after, path = [], changes = []) {
    if (before === after) return changes;
    if (isRecord(before) && isRecord(after) && path.length < 12 &&
        !(path[0] === "workspace" && ["ui","focusTimer","avatarRoute"].includes(path[1])) &&
        !(path[0] === "subtitles" && path.length === 2)) {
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
    if (!response.ok) throw Error("Profile sync failed: " + response.status);
    return response.json();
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
    // A stale browser outbox must not hide a readable profile from the server.
    const fallback = () => !window.androidBase && isRecord(remote?.state)
      ? {...local,...remote}
      : local;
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

  let revision = "", polling = false;
  async function libraryPoll() {
    if (!ready || polling || document.hidden || replacingProfile) return;
    polling = true;
    try {
      studyStats.flush();
      if (!await flush()) throw Error();
      const checkpoint = baseline.state;
      const result = await request({}, "?library=" + revision);

      if (!result.library || !result.revision || pending || flight || replacingProfile) return;
      const keys = Object.keys(result.library);
      // An edit during the request wins locally and is merged before the next pull.
      if (keys.some(k => !same(checkpoint?.[k],state[k]) || !same(baseline.state?.[k],state[k]))) return;
      if (keys.some(k => !same(state[k],result.library[k]))) {
        const before = new Set(getAllWords().map(w => w.id));
        const contentChanged = keys.some(k => !['themeMode','studyStats'].includes(k) && !same(state[k],result.library[k]));
        // Replacing the lesson DOM would detach the playing iframe on rotation.
        if(contentChanged && document.querySelector('.lesson-video iframe'))return;
        const feedback = window.androidBase && window.studyTransferFeedback;
        const kinds = feedback?.profileKinds?.({state},{state:result.library});
        Object.assign(state,result.library);
        applyTheme();
        baseline = {...baseline,state:{...baseline.state,...jsonCopy(result.library)}};
        view = {...view,state:{...view.state,...jsonCopy(result.library)}};
        const saved = Promise.all([persistImportRecovery(state),saveJournal({baseline})]);
        if (state.activeTab==="dashboard") { studyStats.refresh(); refreshStudyChart(); }
        if (!contentChanged) { revision = result.revision; return; }
        reconcileLibrary(before);
        if (state.activeTab !== 'movie') render({keepScroll:true});
        if (kinds?.length && (await saved).every(Boolean)) feedback.receive(kinds);
      }
      revision = result.revision;
    } catch { /* Retry at the next poll. */ }
    finally { polling = false; }
  }
  if (available) {
    setInterval(libraryPoll,5000);
    document.addEventListener("visibilitychange",libraryPoll);
    window.addEventListener("online",libraryPoll);
  }
  window.addEventListener("online",flush);
  return {libraryPoll,available,start,activate,update,flush,snapshot,importProfile,refreshTimer};
})();
