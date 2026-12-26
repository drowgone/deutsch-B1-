(() => {
  // Both screens render the same receive effect; only desktop polls the local server.
  if (location.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(location.hostname)) return;
  const phone = !!window.androidBase;
  const receivedKinds = new Set(), separateKinds=new Set();
  const labels = {lesson:'Dars',video:'Video',subtitle:'Subtitr',reading:'O‘qish matni',
    exercise:'Mashq',vocabulary:'Lug‘at'};
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let cursor = '', timer = 0, inFlight = false, playing = false, visibility = 0;
  let activeKinds = null, activeOrigin = "", playingVisibility = -1, phoneReadyTimer = 0;
  const library = {customLessons:'lesson',customReadingTexts:'reading',
    customGoetheTasks:'exercise',customWords:'vocabulary'};

  const LARGE_BYTES = 64*1024;
  function newBytes(before,after,encode,budget) {
    if (before === after || after === undefined || after === null || budget<=0) return 0;
    if (typeof after === 'string') return Math.min(budget,encode.encode(after).length);
    if (typeof after !== 'object') return Math.min(budget,String(after).length);
    if (!before || typeof before !== 'object' || Array.isArray(before)!==Array.isArray(after))
      return Math.min(budget,encode.encode(JSON.stringify(after)).length);
    let bytes=0;
    for(const key of Object.keys(after)) {
      bytes+=newBytes(before[key],after[key],encode,budget-bytes);
      if(bytes>=budget)break;
    }
    return bytes;
  }

  function profileWaveKinds(before,after,background=false) {
    const encode=new TextEncoder();
    const kinds=new Set();
    let bytes=0;
    const sections=Object.entries(library).map(([key,kind])=>[before?.state?.[key],after?.state?.[key],kind]);
    sections.push([before?.baseLessons,after?.baseLessons,'lesson']);
    for(const [oldRows,next,kind] of sections) {
      if(!Array.isArray(next))continue;
      const previous=new Map((Array.isArray(oldRows) ? oldRows : []).filter(Boolean).map(row=>[String(row.id),row]));
      let category=0;
      for(const row of next) {
        if(!row)continue;
        category+=newBytes(previous.get(String(row.id)),row,encode,LARGE_BYTES-category);
        if(category>=LARGE_BYTES)break;
      }
      if(category){bytes+=category;kinds.add(kind);}
    }
    if(bytes>=LARGE_BYTES)return [...kinds];
    return background && kinds.has('lesson') ? ['lesson'] : [];
  }

  const cards = [
    '.motion-card', '[data-layout-card]', '.movie-card', '.movie-study', '.study-chart',
    '.lesson-video', '.pomodoro-island', '.study-footer .footer-grid > *',
    'div.rounded-2xl', 'section.rounded-2xl', 'article.rounded-2xl'
  ].map(selector => selector.startsWith('.study-footer') ? selector : '#app-root ' + selector).join(',');
  const WAVE_LEAD = 30;
  const WAVE_TIME = 1610;
  const WAVE_END = 1.1;
  const WAVE_TAIL = 360;
  const WAVE_LIFE = 2220;
  const CURVE = 1.56;
  const SVG = 'http://www.w3.org/2000/svg';
  const TAU = 2*Math.PI;
  const POINTS = phone ? 24 : 30;
  const angles = Array.from({length:POINTS},(_,i) => i*TAU/POINTS);
  const cos = angles.map(Math.cos),sin = angles.map(Math.sin);
  const clamp = t => Math.max(0,Math.min(1,t));
  const smooth = t => { t=clamp(t); return t*t*(3-2*t); };
  let surfaceId = 0;

  function svgNode(tag, attributes = {}) {
    const el = document.createElementNS(SVG,tag);
    for (const [name,value] of Object.entries(attributes)) el.setAttribute(name,value);
    return el;
  }

  // Smoothly linked crests push forward and relax at different angles. No perfect rings.
  function liquidRadius(angle,t,radius,phase) {
    const distance = .008 + WAVE_END*(1-(1-t)**CURVE);
    const distortion = smooth(t/.15) * (.87+.13*Math.sin(t*Math.PI));
    const drift = phone
      ? .15*Math.sin(angle*2 - t*5.2 + phase) +
        .108*Math.sin(angle*3 + t*5.8 + phase*.74) + .046*Math.sin(angle*5 - t*8 + phase)
      : .045*Math.sin(angle*2 - t*6 + phase) +
        .033*Math.sin(angle*3 + t*5 + phase*.7) + .018*Math.sin(angle*5 - t*9 + phase);
    return radius*distance*(1 + distortion*drift);
  }

  function waveSamples(radius,t,phase) {
    const thickness = 4 + 26*smooth(t/.6);
    return angles.map(a => [
      liquidRadius(a,t,radius,phase),
      thickness*(1+.3*Math.sin(a*3+t*7+phase)+.16*Math.sin(a*5-t*4))
    ]);
  }

  function contour(x,y,samples,edge) {
    const points = samples.map(([base,thickness],n) => {
      const r=Math.max(1,base+edge*thickness);
      return [x+cos[n]*r,y+sin[n]*r];
    });
    // A closed quadratic spline is smooth with fewer path segments on Android.
    const xy = (x,y) => Math.round(x*10)/10+' '+Math.round(y*10)/10;
    const midpoint=(a,b)=>xy((a[0]+b[0])/2,(a[1]+b[1])/2);
    let d='M'+midpoint(points.at(-1),points[0]);
    for(let n=0;n<POINTS;n++)d+='Q'+xy(...points[n])+' '+midpoint(points[n],points[(n+1)%POINTS]);
    return d+'Z';
  }

  function liquidSurface(layer,x,y,radius) {
    const id = 'eco-liquid-'+(++surfaceId);
    const svg = svgNode('svg',{class:'study-transfer-liquid',width:'100%',height:'100%'});
    const defs = svgNode('defs');
    const clip = svgNode('clipPath',{id:id+'-clip',clipPathUnits:'userSpaceOnUse'});
    const footprint = svgNode('path',{'clip-rule':'evenodd'});
    clip.append(footprint);
    const sheen = svgNode('linearGradient',{id:id+'-light',x1:'4%',y1:'5%',x2:'95%',y2:'96%'});
    for (const [offset,alpha] of [[0,.02],[.24,.44],[.47,.1],[.73,.33],[1,.015]]) {
      sheen.append(svgNode('stop',{offset,'stop-color':'white','stop-opacity':alpha}));
    }
    defs.append(clip,sheen);
    svg.append(defs);
    const glass=document.createElement('div');
    glass.className='study-transfer-glass';
    glass.style.setProperty('clip-path','url(#'+id+'-clip)');
    layer.append(glass,svg);
    const fronts = [0,155,WAVE_TAIL].map((delay,i) => {
      const group=svgNode('g',{opacity:'0'});
      const shade=svgNode('path',{class:'study-transfer-water-shadow','stroke-width':i===0 ? 3.6 : 1.8});
      const light=svgNode('path',{stroke:'url(#'+id+'-light)','stroke-width':i===0 ? 1.65 : 1.1});
      group.append(shade,light);
      svg.append(group);
      return {delay,phase:i*1.23,group,shade,light};
    });
    const elastic = elasticCards(defs,id,x,y,radius);
    const waveTime=WAVE_TIME;
    let frame = 0, start, last = -Infinity;
    function tick(now) {
      start ??= now;
      const elapsed = now-start;
      if (elapsed > waveTime+WAVE_LEAD+WAVE_TAIL+32) return;
      if (now-last>=13) {
        last=now;
        elastic?.track((elapsed-WAVE_LEAD)/waveTime);
        for (const [i,{delay,phase,group,shade,light}] of fronts.entries()) {
          const t=(elapsed-WAVE_LEAD-delay)/waveTime;
          const alpha=t>0&&t<1 ? smooth(t/.105)*(1-smooth((t-.72)/.28)) * [1,.68,.44][i] : 0;
          group.setAttribute('opacity',alpha.toFixed(3));
          if (i===0) glass.style.opacity=(alpha*.86).toFixed(3);
          if (!alpha) continue;
          const samples=waveSamples(radius,t,phase);
          light.setAttribute('d',contour(x,y,samples,.13));
          shade.setAttribute('d',contour(x,y,samples,-.22));
          if (i===0) footprint.setAttribute('d',contour(x,y,samples,1.14)+contour(x,y,samples,-1.14));
        }
      }
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return () => {cancelAnimationFrame(frame);elastic?.stop();};
  }

  function elasticCards(defs,uid,x,y,radiusForCards) {
    const visible = [];
    const nodes = new Set(document.querySelectorAll?.(cards) || []);
    for (const card of nodes) {
      const rect = card.getBoundingClientRect();
      if (rect.width < 85 || rect.height < 45 || rect.right < 0 || rect.bottom < 0 ||
          rect.left > innerWidth || rect.top > innerHeight || !card.style ||
          rect.height > innerHeight*1.55 || rect.width*rect.height > innerWidth*innerHeight*1.2) continue;
      // A child already bends with its visible ancestor; do not double the distortion.
      let nested = false;
      for (let parent=card.parentElement;parent;parent=parent.parentElement) {
        if (visible.some(entry => entry.card === parent)) {nested=true; break;}
      }
      if (nested) continue;
      const w=Math.round(rect.width),h=Math.round(rect.height);
      const dx=rect.left+w/2-x,dy=rect.top+h/2-y;
      const distance=Math.hypot(dx,dy);
      const ux=distance ? dx/distance : 0,uy=distance ? dy/distance : 1;
      const reach=(Math.abs(ux)*w+Math.abs(uy)*h)/2;
      const width=Math.min(152,Math.max(72,Math.min(w,h)*.95));
      const half=width/2;
      const mapColor=v => 'rgb('+Math.round(128+ux*v)+','+Math.round(128+uy*v)+',128)';
      const stops=[[0,0],[.16,0],[.28,-28],[.40,-75],[.52,-34],[.60,38],[.73,99],[.82,48],[.93,0],[1,0]];
      const vector=stops.map(([offset,v])=>'<stop offset="'+offset+'" stop-color="'+mapColor(v)+'"/>').join('');
      const map='<svg xmlns="'+SVG+'" width="'+w+'" height="'+h+'"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="'+(w/2-ux*half)+
        '" y1="'+(h/2-uy*half)+'" x2="'+(w/2+ux*half)+'" y2="'+(h/2+uy*half)+'">'+vector+
        '</linearGradient></defs><rect width="'+w+'" height="'+h+'" fill="url(#g)"/></svg>';
      const id=uid+'-card-'+visible.length;
      const filter=svgNode('filter',{id,x:'-9%',y:'-12%',width:'118%',height:'124%','color-interpolation-filters':'sRGB'});
      filter.append(svgNode('feFlood',{'flood-color':'rgb(128,128,128)',result:'neutral'}));
      filter.append(svgNode('feImage',{href:'data:image/svg+xml,'+encodeURIComponent(map),
        x:0,y:0,width:w,height:h,preserveAspectRatio:'none',result:'band'}));
      const offset=svgNode('feOffset',{in:'band',dx:0,dy:0,result:'passing'});
      filter.append(offset,svgNode('feComposite',{in:'passing',in2:'neutral',operator:'over',result:'vector'}));
      const bend=svgNode('feDisplacementMap',{in:'SourceGraphic',in2:'vector',scale:0,xChannelSelector:'R',yChannelSelector:'G'});
      filter.append(bend);
      defs.append(filter);
      const baseFilter = getComputedStyle(card).filter;
      visible.push({card,offset,bend,id,ux,uy,distance,baseFilter,angle:Math.atan2(uy,ux),reach,half,engaged:false});
    }
    function release(e) {
      if(!e.engaged)return;
      if(e.card.style.getPropertyValue('filter') === e.applied) {
        if(e.previous)e.card.style.setProperty('filter',e.previous,e.priority);
        else e.card.style.removeProperty('filter');
      }
      e.engaged=false;
    }
    return {
      track(t) {
        for(const e of visible) {
          if(!e.card.isConnected)continue;
          const crest=liquidRadius(e.angle,clamp(t),radiusForCards,0)-e.distance;
          if(t<=0 || t>=1 || Math.abs(crest)>e.reach+e.half+8) { release(e); continue; }
          if(!e.engaged) {
            const base=e.baseFilter;
            e.previous=e.card.style.getPropertyValue('filter');
            e.priority=e.card.style.getPropertyPriority('filter');
            e.card.style.setProperty('filter',(base && base!=='none' ? base+' ' : '')+'url(#'+e.id+')');
            e.applied=e.card.style.getPropertyValue('filter');
            e.engaged=true;
          }
          e.offset.setAttribute('dx',(e.ux*crest).toFixed(1));
          e.offset.setAttribute('dy',(e.uy*crest).toFixed(1));
          e.bend.setAttribute('scale',(17*smooth(t/.12)*(1-smooth((t-.86)/.14))).toFixed(2));
        }
      },
      stop(){for(const e of visible)release(e);}
    };
  }

  function phoneOrigin(origin) {
    if(origin==='corner')return [Math.max(0,innerWidth-12),Math.max(0,innerHeight-12)];
    // Top centre of the safe area. No access to the camera is needed.
    const inset=Number(window.androidStatusTop)||24;
    return [innerWidth/2,Math.max(7,Math.min(30,inset*.48))];
  }

  const PHONE_TIME = 1240;
  const PHONE_LIFE = 1560;

  function phoneWater(layer,x,y,radius) {
    // One lightweight light veil. Avoid sampling/rasterising the WebView behind it.
    const w=innerWidth,h=innerHeight,dpr=Math.min(1.2,window.devicePixelRatio||1);
    const canvas=document.createElement('canvas');
    canvas.className='study-transfer-veil';
    canvas.width=Math.max(1,Math.round(w*dpr));
    canvas.height=Math.max(1,Math.round(h*dpr));
    const ctx=canvas.getContext?.('2d');
    if (!ctx) return () => {};
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const light=ctx.createLinearGradient(0,h*.92,w*.94,h*.08);
    light.addColorStop(0,'rgba(255,255,255,.12)');
    light.addColorStop(.29,'rgba(255,255,255,.88)');
    light.addColorStop(.51,'rgba(255,255,255,.45)');
    light.addColorStop(.75,'rgba(255,255,255,.78)');
    light.addColorStop(1,'rgba(255,255,255,.14)');
    ctx.fillStyle=light;
    layer.append(canvas);
    const dark=document.documentElement.classList.contains('dark');
    const r=new Float32Array(POINTS),thick=new Float32Array(POINTS);
    let ox=x,oy=y,frame=0,start,last=-Infinity;
    function choose(t,phase) {
      const pull=.29*smooth(t);
      ox=x+(w*.43-x)*pull+radius*pull*.14*Math.sin(t*5.7+phase);
      oy=y+(h*.39-y)*pull;
      for(let i=0;i<POINTS;i++) {
        const angle=angles[i];
        r[i]=liquidRadius(angle,t,radius,phase);
        thick[i]=(8+22*smooth(t/.69))*
          (1+.35*Math.sin(angle*3+t*6.9+phase)+.17*Math.sin(angle*5-t*4.2));
      }
    }
    function ring(edge) {
      let firstX=0,firstY=0,prevX=0,prevY=0;
      for(let i=0;i<POINTS;i++) {
        const d=Math.max(1,r[i]+thick[i]*edge), nx=ox+cos[i]*d,ny=oy+sin[i]*d;
        if(i===0){firstX=nx;firstY=ny;}
        if(i===1)ctx.moveTo((firstX+nx)*.5,(firstY+ny)*.5);
        if(i>1)ctx.quadraticCurveTo(prevX,prevY,(prevX+nx)*.5,(prevY+ny)*.5);
        prevX=nx;prevY=ny;
      }
      ctx.quadraticCurveTo(prevX,prevY,(prevX+firstX)*.5,(prevY+firstY)*.5);
      ctx.quadraticCurveTo(firstX,firstY,(firstX+ox+cos[1]*Math.max(1,r[1]+thick[1]*edge))*.5,
        (firstY+oy+sin[1]*Math.max(1,r[1]+thick[1]*edge))*.5);
      ctx.closePath();
    }
    function veil(outer,inner,alpha) {
      if(alpha<=0)return;
      ctx.beginPath(); ring(outer);ring(inner);
      ctx.globalAlpha=alpha;
      ctx.fill('evenodd');
    }
    function tick(now) {
      start??=now;
      const elapsed=now-start;
      if(now-last>=13) {
        last=now;
        ctx.clearRect(0,0,w,h);
        const echo=(elapsed-172)/PHONE_TIME;
        const tone=dark ? 1 : .8;
        if(echo>0&&echo<1) {
          choose(echo,1.18);
          const alpha=tone*smooth(echo/.18)*(1-smooth((echo-.57)/.43));
          veil(.97,-.98,.08*alpha);veil(.59,-.65,.10*alpha);
        }
        const t=elapsed/PHONE_TIME;
        if(t>0&&t<1) {
          choose(t,0);
          const alpha=tone*smooth(t/.13)*(1-smooth((t-.68)/.32));
          veil(1.45,-1.39,.075*alpha);veil(1.05,-1.07,.10*alpha);
          veil(.70,-.79,.13*alpha);veil(.42,-.43,.13*alpha);
        }
      }
      if(elapsed<PHONE_LIFE)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }

  function phoneWindowBreath() {
    try { window.prompt('deutsch-android','{"action":"eco-zoom"}'); }
    catch { /* Some non-native previews expose no Android bridge. */ }
  }

  function paint(origin) {
    if (document.hidden) return Promise.resolve();
    let anchorX,anchorY;
    if (phone) {
      [anchorX,anchorY]=phoneOrigin(origin);
    } else {
      const button=document.getElementById('wifi-link');
      if (!button) return Promise.resolve();
      const {left,top,width,height}=button.getBoundingClientRect();
      anchorX=width ? Math.max(6,Math.min(innerWidth-6,left+width/2)) : innerWidth*.83;
      anchorY=height ? Math.max(6,Math.min(innerHeight-6,top+height/2)) : 48;
    }
    const radius = Math.hypot(Math.max(anchorX,innerWidth-anchorX),
      Math.max(anchorY,innerHeight-anchorY)) * (phone ? 1.29 : 1.22);
    const reduce = reducedMotion.matches;
    const layer = document.createElement('div');
    layer.className = 'study-transfer-effect';
    layer.dataset.direction = 'receive';
    layer.setAttribute('aria-hidden','true');
    // Stay above the connection dialog without dismissing it or stealing focus.
    if (typeof layer.showPopover === 'function') layer.setAttribute('popover','manual');
    layer.style.setProperty('--transfer-x',anchorX+'px');
    layer.style.setProperty('--transfer-y',anchorY+'px');
    layer.style.setProperty('--transfer-diameter',radius*2+'px');
    let endLiquid = () => {};
    if (reduce) {
      const node = document.createElement('i');
      node.className = 'study-transfer-glint';
      layer.append(node);
    } else endLiquid = phone ? phoneWater(layer,anchorX,anchorY,radius) : liquidSurface(layer,anchorX,anchorY,radius);
    document.body.append(layer);
    try { layer.showPopover?.(); } catch { layer.removeAttribute('popover'); }
    if (phone && !reduce) phoneWindowBreath();
    return new Promise(resolve => setTimeout(() => {
      endLiquid();
      layer.remove();
      resolve();
    },reduce ? 340 : phone ? PHONE_LIFE : WAVE_LIFE));
  }

  async function play() {
    if (playing || document.hidden || (!receivedKinds.size && !separateKinds.size)) return;
    if (phone && document.getElementById('app-root')?.getAttribute('aria-busy') === 'true') {
      clearTimeout(phoneReadyTimer);
      phoneReadyTimer = setTimeout(play,300);
      return;
    }
    playing = true;
    try {
      while ((receivedKinds.size || separateKinds.size) && !document.hidden) {
        const bucket=receivedKinds.size ? receivedKinds : separateKinds;
        activeOrigin=bucket===separateKinds ? 'corner' : 'camera';
        activeKinds = new Set(bucket);
        bucket.clear();
        playingVisibility = visibility;
        await paint(activeOrigin);
        if (!document.hidden && (phone || playingVisibility === visibility)) {
          const names = Object.keys(labels).filter(kind => activeKinds.has(kind)).map(kind => labels[kind]);
          const title = names.length ? names.map((name,index) => index ? name.toLowerCase() : name).join(', ') : 'Ma’lumot';
          if (typeof showToast === 'function') showToast(title+' qo‘shildi.', 'success');
        } else if (phone) {
          for (const kind of activeKinds) bucket.add(kind);
        }
        activeKinds = null;
      }
    } finally { activeKinds = null; activeOrigin=''; playing = false; }
  }

  function receive(kinds,origin='camera') {
    const matchesActive=activeKinds && origin===activeOrigin && playingVisibility===visibility;
    const target=matchesActive ? activeKinds : origin==='corner' ? separateKinds : receivedKinds;
    for (const kind of kinds) target.add(kind);
    play();
  }

  if (phone) {
    let held=false,lastVideo,announcedVideo;
    const deferred=new Set();
    try {lastVideo=sessionStorage.getItem('eco-completed-video-v2');announcedVideo=sessionStorage.getItem('eco-announced-video-v2');} catch {}
    function flushBackground() {
      if(held || document.hidden || !deferred.size)return;
      const kinds=[...deferred];deferred.clear();
      receive(kinds,'corner');
    }
    function afterBackground(kinds) {
      if(!Array.isArray(kinds))return;
      for(const kind of kinds)if(Object.hasOwn(labels,kind))deferred.add(kind);
      flushBackground();
    }
    window.studyTransferFeedback = {
      largeProfileKinds:profileWaveKinds,
      backgroundProfileKinds:(before,after)=>profileWaveKinds(before,after,true),
      afterBackground,
      holdPull() {held=true;},
      afterPull(kinds) {
        held=false;
        const eligible=Array.isArray(kinds) ? kinds.filter(kind=>Object.hasOwn(labels,kind)) : [];
        if(eligible.length && !document.hidden)receive(eligible,'camera');
        flushBackground();
      },
      videoReceipt(receipt, completedNow=false) {
        if(typeof receipt!=='string')return;
        const marker=/^([a-f0-9-]{36}):([0-9]+):([0-9]+):([0-9]+)$/.exec(receipt);
        if(!marker)return;
        const count=Number(marker[4]), prev=lastVideo?.split(':')||[];
        if(prev[0]===marker[1] && count<Number(prev[1]))return;
        const current=marker[1]+':'+count;
        const isNew=count>0 && current!==announcedVideo &&
          (completedNow || (prev[0]===marker[1] && count>Number(prev[1])));
        lastVideo=current;
        try {sessionStorage.setItem('eco-completed-video-v2',lastVideo);} catch {}
        if(isNew){
          announcedVideo=current;
          try {sessionStorage.setItem('eco-announced-video-v2',current);} catch {}
          afterBackground(['video']);
        }
      }
    };
    document.addEventListener('visibilitychange',()=>{flushBackground();play();});
    return;
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(check,delay);
  }
  async function check() {
    if (document.hidden || inFlight) return;
    inFlight = true;
    const session = visibility;
    let interval = 900;
    try {
      const response = await fetch('/api/study-transfer'+(cursor?'?since='+encodeURIComponent(cursor):''),
        {cache:'no-store',headers:{'X-Deutsch-Profile':'1'},signal:AbortSignal.timeout(2500)});
      if (!response.ok) throw Error();
      const result = await response.json();
      if (session !== visibility) return;
      if (typeof result.cursor !== 'string' || !Array.isArray(result.directions)) throw Error();
      cursor = result.cursor;
      if (result.directions.includes('receive') && ['content-v1','content-v2'].includes(result.receivePolicy)) {
        const kinds = Array.isArray(result.received) ? result.received.filter(kind => Object.hasOwn(labels,kind)) : [];
        receive(kinds.length ? kinds : ['content']);
      }
    } catch { interval = 3500; }
    finally { inFlight = false; schedule(session === visibility ? interval : 0); }
  }
  document.addEventListener('visibilitychange',() => {
    visibility++;
    receivedKinds.clear();
    cursor = '';
    schedule(0);
  });
  schedule(0);
})();
