(() => {
  // Both screens render the same receive effect; only desktop polls the local server.
  if (location.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(location.hostname)) return;
  const phone = !!window.androidBase;
  const receivedKinds = new Set();
  const labels = {lesson:'Dars',video:'Video',subtitle:'Subtitr',reading:'O‘qish matni',
    exercise:'Mashq',vocabulary:'Lug‘at'};
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let cursor = '', timer = 0, inFlight = false, playing = false, visibility = 0;
  let activeKinds = null, playingVisibility = -1, phoneReadyTimer = 0, lastReceipt;
  const library = {customLessons:'lesson',customReadingTexts:'reading',
    customGoetheTasks:'exercise',customWords:'vocabulary'};

  function profileKinds(before, after, extra = []) {
    const kinds = new Set(extra);
    for (const [key,kind] of Object.entries(library)) {
      const next = after?.state?.[key];
      if (!Array.isArray(next)) continue;
      const previous = before?.state?.[key];
      const known = new Map((Array.isArray(previous) ? previous : []).filter(Boolean)
        .map(row => [String(row.id),JSON.stringify(row)]));
      if (next.some(row => row && known.get(String(row.id)) !== JSON.stringify(row))) kinds.add(kind);
    }
    if (after?.subtitles && Object.entries(after.subtitles).some(([id,row]) =>
      row?.text && row.text !== before?.subtitles?.[id]?.text)) kinds.add('subtitle');
    return [...kinds];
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
    const drift = .045*Math.sin(angle*2 - t*6 + phase) +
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
    let frame = 0, start, last = -Infinity;
    function tick(now) {
      start ??= now;
      const elapsed = now-start;
      if (elapsed > WAVE_TIME+WAVE_LEAD+WAVE_TAIL+32) return;
      if (now-last>=13) {
        last=now;
        elastic.track((elapsed-WAVE_LEAD)/WAVE_TIME);
        for (const [i,{delay,phase,group,shade,light}] of fronts.entries()) {
          const t=(elapsed-WAVE_LEAD-delay)/WAVE_TIME;
          const alpha=t>0&&t<1 ? smooth(t/.105)*(1-smooth((t-.72)/.28)) * [1,.68,.44][i] : 0;
          group.setAttribute('opacity',alpha.toFixed(3));
          if (i===0) glass.style.opacity=(alpha*.86).toFixed(3);
          if (!alpha) continue;
          const samples=waveSamples(radius,t,phase);
          light.setAttribute('d',contour(x,y,samples,.13));
          shade.setAttribute('d',contour(x,y,samples,-.22));
          if (i===0) {
            footprint.setAttribute('d',contour(x,y,samples,1.14)+contour(x,y,samples,-1.14));
          }
        }
      }
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return () => {cancelAnimationFrame(frame);elastic.stop();};
  }

  function elasticCards(defs,uid,x,y,radiusForCards,limited=false) {
    const visible = [];
    const nodes = new Set(document.querySelectorAll?.(cards) || []);
    for (const card of nodes) {
      const rect = card.getBoundingClientRect();
      if (rect.width < 85 || rect.height < 45 || rect.right < 0 || rect.bottom < 0 ||
          rect.left > innerWidth || rect.top > innerHeight || !card.style ||
          rect.height > innerHeight*(limited ? .68 : 1.55) ||
          rect.width*rect.height > innerWidth*innerHeight*(limited ? .55 : 1.2)) continue;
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
    function deform(e,crest,t) {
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
      e.bend.setAttribute('scale',((limited?14:17)*smooth(t/.12)*(1-smooth((t-.86)/.14))).toFixed(2));
    }
    return {
      track(t) {
        let best,bestCrest,bestScore=Infinity;
        for(const e of visible) {
          if(!e.card.isConnected)continue;
          const crest=liquidRadius(e.angle,clamp(t),radiusForCards,0)-e.distance;
          if(t<=0 || t>=1 || Math.abs(crest)>e.reach+e.half+8) {release(e);continue;}
          if(!limited) {deform(e,crest,t);continue;}
          // Keep one stable optical surface instead of refiltering a stack of cards.
          const score=Math.abs(crest)/(e.reach+e.half)-(e.engaged ? .34 : 0);
          if(score<bestScore){best=e;bestCrest=crest;bestScore=score;}
        }
        if(limited) {
          for(const e of visible) if(e!==best) release(e);
          if(best)deform(best,bestCrest,t);
        }
      },
      stop(){for(const e of visible)release(e);}
    };
  }

  // Draw the transparent surface cheaply; bend only the card meeting the front.
  const PHONE_LIFE = 1740;
  const PHONE_TIME = 1440;
  function mobileLiquid(layer,x,y,radius) {
    const w=innerWidth,h=innerHeight,pixels=Math.min(1.25,window.devicePixelRatio || 1);
    const canvas=document.createElement('canvas');
    canvas.className='study-transfer-lite';
    canvas.width=Math.round(w*pixels);canvas.height=Math.round(h*pixels);
    const ctx=canvas.getContext?.('2d');
    if (!ctx) return () => {};
    ctx.setTransform(pixels,0,0,pixels,0,0);
    const svg=svgNode('svg',{class:'study-transfer-mobile-defs',width:0,height:0});
    const defs=svgNode('defs');svg.append(defs);
    const elastic=elasticCards(defs,'eco-liquid-phone-'+(++surfaceId),x,y,radius,true);
    layer.append(canvas,svg);
    const dark=document.documentElement.classList.contains('dark');
    const cardMask = typeof Path2D === 'function' ? new Path2D() : null;
    if (cardMask) {
      for(const card of document.querySelectorAll(cards)) {
        const b=card.getBoundingClientRect();
        if(b.width<85||b.height<45||b.right<0||b.left>w||b.bottom<0||b.top>h||
          b.height>h*1.5)continue;
        if(cardMask.roundRect)cardMask.roundRect(b.left,b.top,b.width,b.height,12);
        else cardMask.rect(b.left,b.top,b.width,b.height);
      }
    }
    const ax=new Float32Array(POINTS), ay=new Float32Array(POINTS);
    let frame=0,start,last=-Infinity,previous,missed=0,optics=true;
    function path(t,phase) {
      for(let i=0;i<POINTS;i++) {
        const r=liquidRadius(angles[i],t,radius,phase);
        ax[i]=x+cos[i]*r;ay[i]=y+sin[i]*r;
      }
      ctx.beginPath();
      ctx.moveTo((ax[POINTS-1]+ax[0])*.5,(ay[POINTS-1]+ay[0])*.5);
      for(let i=0;i<POINTS;i++) {
        const j=(i+1)%POINTS;
        ctx.quadraticCurveTo(ax[i],ay[i],(ax[i]+ax[j])*.5,(ay[i]+ay[j])*.5);
      }
      ctx.closePath();
    }
    function tick(now) {
      start??=now;
      if(previous!=null && now-start>100) {
        missed=now-previous>=38 ? missed+1 : Math.max(0,missed-.4);
        if(optics && missed>=3){optics=false;elastic.stop();}
      }
      previous=now;
      if(now-last>=13) {
        last=now;
        const elapsed=now-start;
        ctx.clearRect(0,0,w,h);
        const t=elapsed/PHONE_TIME;
        if(optics)elastic.track(t);
        const echo=(elapsed-290)/PHONE_TIME;
        if(echo>0 && echo<1) {
          path(echo,1.53);
          ctx.globalAlpha=.16*smooth(echo/.13)*(1-smooth((echo-.59)/.41));
          ctx.lineWidth=.95;ctx.strokeStyle=dark?'#eee':'#6d6d6d';ctx.stroke();
        }
        const behind=(elapsed-135)/PHONE_TIME;
        if(behind>0 && behind<1) {
          path(behind,.88);
          ctx.globalAlpha=.38*smooth(behind/.12)*(1-smooth((behind-.66)/.34));
          ctx.lineWidth=1.05;ctx.strokeStyle=dark?'#fff':'#636363';ctx.stroke();
        }
        if(t>0&&t<1) {
          const opacity=smooth(t/.095)*(1-smooth((t-.72)/.28));
          path(t,0);
          ctx.globalAlpha=.12*opacity;ctx.lineWidth=12;ctx.strokeStyle=dark?'#fff':'#8b8b8b';ctx.stroke();
          ctx.globalAlpha=.23*opacity;ctx.lineWidth=4;ctx.strokeStyle=dark?'#070707':'#3e3e3e';ctx.stroke();
          ctx.globalAlpha=.76*opacity;ctx.lineWidth=1.3;ctx.strokeStyle='#fff';ctx.stroke();
          if(cardMask) {
            ctx.save();
            ctx.clip(cardMask);
            ctx.globalAlpha=.15*opacity;ctx.lineWidth=15;ctx.strokeStyle='#fff';ctx.stroke();
            ctx.globalAlpha=.24*opacity;ctx.lineWidth=3;ctx.strokeStyle=dark?'#fff':'#777';ctx.stroke();
            ctx.restore();
          }
        }
      }
      if(now-start<PHONE_LIFE)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return () => {cancelAnimationFrame(frame);elastic.stop();};
  }

  function phoneOrigin() {
    return document.querySelector('#phone-tabs [data-link-indicator]');
  }

  function paint() {
    const button = phone ? phoneOrigin() : document.getElementById('wifi-link');
    if (!button || document.hidden) return Promise.resolve();
    const bar = phone ? document.getElementById('phone-tabs') : null;
    if (bar?.classList.contains('phone-tucked')) bar.dataset.ecoWave = '';
    const {left,top,width,height} = button.getBoundingClientRect();
    const anchorX = width ? Math.max(6,Math.min(innerWidth-6,left+width/2)) : innerWidth * .83;
    const anchorY = height ? Math.max(6,Math.min(innerHeight-6,top+height/2)) : 48;
    const radius = Math.hypot(Math.max(anchorX,innerWidth-anchorX),
      Math.max(anchorY,innerHeight-anchorY)) * 1.22;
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
    } else endLiquid = phone ? mobileLiquid(layer,anchorX,anchorY,radius) : liquidSurface(layer,anchorX,anchorY,radius);
    document.body.append(layer);
    try { layer.showPopover?.(); } catch { layer.removeAttribute('popover'); }
    return new Promise(resolve => setTimeout(() => {
      endLiquid();
      layer.remove();
      if (bar) delete bar.dataset.ecoWave;
      resolve();
    },reduce ? 340 : phone ? PHONE_LIFE : WAVE_LIFE));
  }

  async function play() {
    if (playing || document.hidden || !receivedKinds.size) return;
    if (phone && (document.getElementById('app-root')?.getAttribute('aria-busy') === 'true' ||
        !phoneOrigin()?.getClientRects().length)) {
      clearTimeout(phoneReadyTimer);
      phoneReadyTimer = setTimeout(play,300);
      return;
    }
    playing = true;
    try {
      while (receivedKinds.size && !document.hidden) {
        activeKinds = new Set(receivedKinds);
        receivedKinds.clear();
        playingVisibility = visibility;
        await paint();
        if (!document.hidden && (phone || playingVisibility === visibility)) {
          const names = Object.keys(labels).filter(kind => activeKinds.has(kind)).map(kind => labels[kind]);
          const title = names.length ? names.map((name,index) => index ? name.toLowerCase() : name).join(', ') : 'Ma’lumot';
          if (typeof showToast === 'function') showToast(title+' qo‘shildi.', 'success');
        } else if (phone) {
          for (const kind of activeKinds) receivedKinds.add(kind);
        }
        activeKinds = null;
      }
    } finally { activeKinds = null; playing = false; }
  }

  function receive(kinds) {
    const target = activeKinds && playingVisibility === visibility ? activeKinds : receivedKinds;
    for (const kind of kinds) target.add(kind);
    play();
  }

  if (phone) {
    try { lastReceipt = sessionStorage.getItem('deutsch-eco-video-receipt'); } catch {}
    window.studyTransferFeedback = {
      profileKinds, receive,
      videoReceipt(receipt) {
        if (typeof receipt !== 'string' || !/^[a-f0-9-]{36}:[0-9]+$/.test(receipt) || receipt === lastReceipt) return;
        lastReceipt = receipt;
        try { sessionStorage.setItem('deutsch-eco-video-receipt',receipt); } catch {}
        if (!receipt.endsWith(':0')) receive(['video']);
      }
    };
    document.addEventListener('visibilitychange',play);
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
