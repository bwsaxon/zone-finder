(async function(){
  const status0 = document.getElementById('status');
  status0.textContent = 'Loading zone and geoid data…';
  const load = f => fetch(f).then(r => { if(!r.ok) throw new Error(f); return r.json(); });
  let ZONES, GEOIDS, G22, S22, SAF={}, LDP={}, MNC={}, OHC={};
  try{
    [ZONES, GEOIDS, G22, S22] = await Promise.all([load('data/zones.json'), load('data/geoid18.json'), load('data/geoid2022.json'), load('data/spcs2022.json')]);
    try{ SAF=await load('data/txdot-saf.json'); }catch(_){ SAF={}; }
    try{ LDP=await load('data/state-ldp.json'); }catch(_){ LDP={}; }
    try{ MNC=await load('data/mn-county.json'); }catch(_){ MNC={}; }
    try{ OHC=await load('data/oh-occs.json'); }catch(_){ OHC={}; }
  }catch(e){ status0.textContent = 'Couldn’t load the app data. Check your connection and reload.'; status0.classList.add('err'); return; }
  status0.textContent = '';
  ZONES.forEach(z => { z.bbox = bboxOf(z.geom); });

  function geoidGrid(g){
    if(!g.arr){ const bin=atob(g.b64); const u8=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i); g.arr=new Uint16Array(u8.buffer); }
    return g.arr;
  }
  // geoid height N (m) by bilinear interpolation; null outside the grid
  function geoidAt(g,lon,lat){
    if(g.lon0>0 && lon<0) lon+=360;
    const x=(lon-g.lon0)/g.d, y=(g.lat0-lat)/g.d, i=Math.floor(x), j=Math.floor(y);
    if(i<0||j<0||i>=g.nx-1||j>=g.ny-1) return null;
    const a=geoidGrid(g), fx=x-i, fy=y-j, k=j*g.nx+i;
    const v=[a[k],a[k+1],a[k+g.nx],a[k+g.nx+1]]; if(v.some(q=>q===0)) return null;
    const m=v.map(q=>q/500-100);
    return m[0]*(1-fx)*(1-fy)+m[1]*fx*(1-fy)+m[2]*(1-fx)*fy+m[3]*fx*fy;
  }
  let vstate=null; // {N, foot, model}
  const $ = id => document.getElementById(id);
  const statusEl = $('status');
  function setStatus(msg, err){ statusEl.textContent = msg || ''; statusEl.classList.toggle('err', !!err); }

  // ---------- geometry ----------
  function polys(g){ return g.type === 'Polygon' ? [g.coordinates] : g.coordinates; }
  function bboxOf(g){
    let a=[180,90,-180,-90];
    polys(g).forEach(p => p[0].forEach(([x,y]) => { if(x<a[0])a[0]=x; if(y<a[1])a[1]=y; if(x>a[2])a[2]=x; if(y>a[3])a[3]=y; }));
    return a;
  }
  function inRing(x,y,r){
    let inside=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++){
      const xi=r[i][0],yi=r[i][1],xj=r[j][0],yj=r[j][1];
      if(((yi>y)!==(yj>y)) && (x < (xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
    }
    return inside;
  }
  function inZone(z,lon,lat){
    const b=z.bbox; if(lon<b[0]||lon>b[2]||lat<b[1]||lat>b[3]) return false;
    return polys(z.geom).some(p => inRing(lon,lat,p[0]) && !p.slice(1).some(h => inRing(lon,lat,h)));
  }
  // approximate km from point to a zone's boundary
  function distKm(z,lon,lat){
    const kx=111.32*Math.cos(lat*Math.PI/180), ky=110.57; let best=Infinity;
    polys(z.geom).forEach(p => p.forEach(r => {
      for(let i=1;i<r.length;i++){
        const ax=(r[i-1][0]-lon)*kx, ay=(r[i-1][1]-lat)*ky, bx=(r[i][0]-lon)*kx, by=(r[i][1]-lat)*ky;
        const dx=bx-ax, dy=by-ay, L=dx*dx+dy*dy; let t=L? -(ax*dx+ay*dy)/L : 0; t=Math.max(0,Math.min(1,t));
        const d=Math.hypot(ax+t*dx, ay+t*dy); if(d<best) best=d;
      }
    }));
    return best;
  }
  function locate(lon,lat){
    const hit = ZONES.find(z => inZone(z,lon,lat));
    // nearby zones (for boundary warning or coastline gaps)
    const near = ZONES.filter(z => z!==hit && lon>z.bbox[0]-0.5 && lon<z.bbox[2]+0.5 && lat>z.bbox[1]-0.5 && lat<z.bbox[3]+0.5)
      .map(z => ({z, d:distKm(z,lon,lat)})).sort((a,b)=>a.d-b.d);
    if(hit) return {zone:hit, inside:true, edgeKm:distKm(hit,lon,lat), neighbor:near[0]};
    if(near.length && near[0].d < 30) return {zone:near[0].z, inside:false, offKm:near[0].d, neighbor:near[1]};
    return null;
  }

  // ---------- rendering ----------
  const fmt = (n,d) => n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
  const UKEY={sft:'ftUS',ift:'ft',m:'m'}, UNAME={sft:'US survey ft',ift:'Intl ft',m:'meters'};
  function epsgRows(z,u){
    const isHI = z.zone.startsWith('HI_');
    const cur = isHI ? (z.pa11||{}) : (z.n11||{}), k=UKEY[u];
    const curLabel = isHI ? 'NAD83(PA11)' : 'NAD83(2011)';
    return [[curLabel+', '+UNAME[u], cur[k]||null, true], ['NAD83, '+UNAME[u], z.n83[k]||null]];
  }
  // a table of EPSG codes (tap to copy); a missing code shows as not published
  function codeTable(id,rows){
    const tb=$(id).tBodies[0]; tb.textContent='';
    rows.forEach(([lab,code,rec]) => {
      const tr=document.createElement('tr'); if(rec) tr.className='rec';
      const th=document.createElement('th'); th.textContent=lab; th.scope='row';
      const td=document.createElement('td'); td.className='code';
      if(code){
        const b=document.createElement('button'); b.type='button'; b.className='copy'; b.textContent=code;
        b.setAttribute('aria-label','Copy EPSG '+code); b.addEventListener('click',()=>copy(b,'EPSG:'+code,code));
        td.appendChild(b);
      } else { td.textContent='not published'; td.classList.add('none'); }
      tr.append(th,td); tb.appendChild(tr);
    });
  }
  function render(lon,lat,label,approx){
    const r = locate(lon,lat);
    if(!r){ $('result').hidden=true; $('empty').hidden=false;
      $('empty').textContent = 'That point ('+fmt(lat,5)+', '+fmt(lon,5)+') is outside U.S. state plane coverage in this app.'; return; }
    const z=r.zone;
    $('empty').hidden=true; const res=$('result'); res.hidden=false;
    res.classList.remove('fresh'); void res.offsetWidth; res.classList.add('fresh');
    $('place').textContent = label;

    const w=$('warn'); let msg='';
    if(!r.inside) msg = 'This point falls just outside the generalized zone outline (about '+fmt(r.offKm,1)+' km), likely at a coastline or border. Nearest zone shown.';
    else if(r.neighbor && r.neighbor.d < 8) msg = 'Close to the '+r.neighbor.z.name+' zone line (about '+fmt(r.neighbor.d,1)+' km). Zone lines follow county boundaries, so confirm the county before using this zone.';
    if(approx) msg = (msg? msg+' ' : '') + 'The location came from a place search and may be approximate.';
    w.hidden=!msg; w.textContent=msg;

    lastR={z,lon,lat,inside:r.inside};
    hEllSet(hM); // relabel the height box for this mode
    renderMode();
  }

  // ---------- units ----------
  const UNIT={sft:{f:1200/3937,s:'sft',name:'US survey ft'}, ift:{f:0.3048,s:'ift',name:'Intl ft'}, m:{f:1,s:'m',name:'Meters'}};
  const UORDER={navd:['sft','m','ift'], napgd:['m','sft','ift']};
  let units={napgd:'ift', navdByState:{}};
  try{ const u=JSON.parse(localStorage.getItem('units')||'{}'); if(UNIT[u.napgd]) units.napgd=u.napgd; if(u.navdByState) units.navdByState=u.navdByState; }catch(_){}
  // the state's defined SPCS 83 unit, from the EPSG definitions for the zone (NAD83(2011), or NAD83(PA11) in Hawaii)
  function legal83(z){
    const cur = z.zone.startsWith('HI_') ? (z.pa11||{}) : (z.n11||{});
    const ref = (cur.ftUS||cur.ft) ? cur : z.n83;
    return ref.ftUS ? 'sft' : ref.ft ? 'ift' : 'm';
  }
  const st83 = () => lastR && S22 ? S22.map83[lastR.z.zone].st : null;
  function navdUnit(){
    if(!lastR) return 'sft';
    const o=units.navdByState[st83()];
    return UNIT[o] ? o : legal83(lastR.z);
  }
  const unitKey=()=> vmode==='napgd' ? units.napgd : navdUnit();
  const cu=()=>UNIT[unitKey()];
  const dist=(m,dp)=>{ const u=cu(); return fmt(m/u.f, dp==null ? (u.s==='m'?3:2) : dp)+' '+u.s; };
  let hM=NaN; // ellipsoid height, always kept in meters
  function hEllSet(v){ hM=v; const u=cu(); $('hEll').value = isFinite(v) ? (v/u.f).toFixed(3) : '';
    $('hEllLabel').textContent='Ellipsoid height, '+(vmode==='napgd'?'ITRF2020':'NAD83(2011)')+' ('+u.s+')'; }
  function renderUnits(){
    const box=$('ut'); box.textContent='';
    const legal = (vmode==='navd' && lastR) ? legal83(lastR.z) : null;
    UORDER[vmode].forEach(k=>{ const b=document.createElement('button'); b.type='button'; b.textContent=UNIT[k].name;
      if(k===legal){ const sm=document.createElement('small'); sm.textContent='State unit'; b.appendChild(sm); }
      b.setAttribute('aria-pressed', String(unitKey()===k));
      b.addEventListener('click',()=>{
        if(vmode==='napgd') units.napgd=k;
        else if(lastR){ const st=st83(); if(k===legal) delete units.navdByState[st]; else units.navdByState[st]=k; }
        try{ localStorage.setItem('units',JSON.stringify(units)); }catch(_){}
        hEllSet(hM); if(lastR) renderMode(); else renderUnits(); });
      box.appendChild(b); });
  }
  // point scale factor (k) and convergence by finite differences along the meridian; GRS 80 ellipsoid
  function gridFactors(P,lon,lat){
    const a=6378137, f=1/298.257222101, e2=f*(2-f), d=1e-4;
    const s=Math.sin(lat*Math.PI/180), w=1-e2*s*s, M=a*(1-e2)/Math.pow(w,1.5);
    const [e1,n1]=P([lon,lat-d]), [e2_,n2]=P([lon,lat+d]);
    const k=Math.hypot(e2_-e1,n2-n1)/(M*2*d*Math.PI/180);
    const conv=-Math.atan2(e2_-e1,n2-n1)*180/Math.PI;
    const R=a*Math.sqrt(1-e2)/w;
    return {k,conv,R};
  }
  function addFactorRows(add,P,lon,lat){
    const {k,conv,R}=gridFactors(P,lon,lat);
    add('Convergence', dmsStr(conv));
    add('Point scale factor (k)', k.toFixed(8));
    if(isFinite(hM)){
      const hf=R/(R+hM), cf=k*hf;
      add('Height factor', hf.toFixed(8)); add('Combined factor', cf.toFixed(8));
      add('Linear distortion', ((cf-1)*1e6>=0?'+':'')+fmt((cf-1)*1e6,1)+' ppm');
    }
  }
  function renderCoords83(){
    const {z,lon,lat,inside}=lastR;
    codeTable('codes', epsgRows(z, unitKey()));
    const dl=$('coords'); dl.textContent='';
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;dl.append(dt,dd);};
    add('Latitude', fmt(lat,6)+'°'); add('Longitude', fmt(lon,6)+'°');
    if(window.proj4 && z.proj.m){
      try{
        const P = ll => proj4('+proj=longlat +datum=NAD83 +no_defs', z.proj.m.replace('+type=crs',''), ll);
        const [e,n] = P([lon,lat]);
        add('Northing', dist(n)); add('Easting', dist(e));
        const legal = z.proj.ftUS ? 'sft' : z.proj.ft ? 'ift' : 'm';
        if(legal!==cu().s && legal!=='m') add('Zone’s official unit', legal==='sft'?'US survey feet':'international feet');
        addFactorRows(add,P,lon,lat);
        // TxDOT surface adjustment factor for the county (Texas only)
        const C=countyAt(lon,lat), c=C&&C.state==='done'?C.c:null;
        if(z.zone.startsWith('TX_')){
          const s = c && c.st==='TX' ? SAF[c.n.replace(/ County$/,'').toLowerCase().replace(/\s/g,'')] : null;
          if(s){
            add('TxDOT surface adjustment factor', String(s.saf));
            add('TxDOT SAF county', s.n+' Co. (zone '+s.z+')');
            add('Surface northing (grid × SAF)', dist(n*s.saf)); add('Surface easting (grid × SAF)', dist(e*s.saf));
            if(String(z.fips)!==s.z) add('Note','TxDOT lists this county in zone '+s.z+', not '+z.fips);
          } else add('TxDOT surface adjustment factor', C&&C.state==='pending' ? 'waiting for county…' : 'county not available');
        }
      }catch(_){}
      renderStateLDP(add,z,lon,lat);
    }
  }
  // State / DOT low-distortion systems on NAD83(2011): Oregon OCRS, Iowa IaRCS, Wisconsin WISCRS, Indiana InGCS
  const LDP_ST={OR:41,IA:19,WI:55,IN:18}, LDP_FULL={OCRS:'Oregon Coordinate Reference System (ODOT)',IaRCS:'Iowa Regional Coordinate System (Iowa DOT)',WISCRS:'Wisconsin Coordinate Reference System (WisDOT)',InGCS:'Indiana Geospatial Coordinate System (INDOT)',MnCCS:'Minnesota County Coordinate System (MnDOT)',OCCS:'Ohio County Coordinate System (ODOT)'};
  function ldpFor(z,lon,lat){
    const st=LDP_ST[z.zone.slice(0,2)]; if(!st) return null;
    lookup22(lon,lat);
    const L=hitCache.get(ptKey(lon,lat))||{state:'pending'};
    if(L.state==='done'){
      const h=L.zones.find(q=>q.t==='C' && Math.floor(q.c/10000)===st && LDP[q.c]);
      if(h) return {e:LDP[h.c],how:'ngs'};
    }
    // offline: Wisconsin and Indiana systems are county-based, so the county name is enough
    const C=countyAt(lon,lat);
    if(C.state==='done' && (st===55||st===18)){
      const cn=C.c.n.replace(/ County$/,'').toLowerCase().replace(/[^a-z]/g,'');
      for(const c in LDP){ if(Math.floor(c/10000)!==st) continue;
        const parts=LDP[c].n.replace(/^(WISCRS|InGCS) /,'').split(/ and |-/).map(s=>s.toLowerCase().replace(/[^a-z]/g,''));
        if(parts.includes(cn)) return {e:LDP[c],how:'county'}; }
    }
    return {e:null,how:L.state};
  }
  function renderStateLDP(add,z,lon,lat){
    let list=null, waiting='';
    if(z.zone.startsWith('MN_') || z.zone.startsWith('OH_')){
      // county-based systems chosen by county: Minnesota (MnDOT) and Ohio OCCS (ODOT)
      const sys = z.zone.startsWith('MN_') ? 'MnCCS' : 'OCCS', tbl = sys==='MnCCS' ? MNC : OHC;
      const C=countyAt(lon,lat);
      if(C.state==='done'){ const k=C.c.n.replace(/ County$/,'').toLowerCase().replace(/[^a-z]/g,'');
        list=(tbl[k]||[]).map(m=>({s:sys,n:m.n,e:m.e,p:m.p,g:m.g})); }
      else waiting = C.state==='pending' ? 'looking up county…' : 'county unavailable offline';
      if(list && list.length>1){
        // split county: list the zone with the least distortion here first (most likely the zone covering this spot)
        list.forEach(m=>{ try{ m.k=gridFactors(ll=>proj4(m.g,m.p,ll),lon,lat).k; }catch(_){ m.k=9; } });
        list.sort((a,b)=>Math.abs(a.k-1)-Math.abs(b.k-1));
        add('MnCCS note', C.c.n+' is split into '+list.length+' zones. The first one shown has the least distortion here and is most likely yours; confirm with MnDOT’s zone map.');
      }
    } else {
      const r=ldpFor(z,lon,lat); if(!r) return;
      if(r.e) list=[{s:r.e.s,n:r.e.n,e:r.e.e,p:r.e.p,g:'+proj=longlat +ellps=GRS80 +no_defs'}];
      else waiting = r.how==='pending'?'looking up zone…':'zone unavailable offline';
    }
    if(!list || !list.length){ if(waiting) add('State DOT system', waiting); return; }
    list.forEach(e=>{
      const label = e.s==='MnCCS' ? 'MnCCS '+e.n : e.s;
      add(label+' zone', ((e.s==='MnCCS'||e.s==='OCCS') ? e.n : e.n.replace(/^(WISCRS|InGCS|IaRCS|Oregon) /,'').replace(/ zone$/,''))+' — '+LDP_FULL[e.s]);
      if(e.s==='OCCS') add('OCCS source', 'ODOT L&D Manual Vol. 4, Sec. 2102');
      else { const u=unitKey(), cs=Object.entries(e.e).filter(([c,x])=>x===u).map(([c])=>/^ESRI/.test(c)?c:'EPSG '+c);
        add(label+' code, '+UNAME[u], cs.length ? cs.join(', ') : 'not published'); }
      try{
        const P=ll=>proj4(e.g, e.p, ll), [ee,nn]=P([lon,lat]);
        add(label+' northing', dist(nn)); add(label+' easting', dist(ee));
        const {k,R}=gridFactors(P,lon,lat);
        add(label+' point scale factor', k.toFixed(8));
        if(isFinite(hM)){ const cf=k*R/(R+hM); add(label+' combined factor', cf.toFixed(8)); add(label+' linear distortion', ((cf-1)*1e6>=0?'+':'')+fmt((cf-1)*1e6,1)+' ppm'); }
      }catch(_){}
    });
  }

  const NOTE83 = 'Zone outlines are generalized, and grid coordinates and heights come straight from the phone (WGS 84 treated as NAD83), so they are good to a few meters at best. The geoid grids are thinned from the NGS models and match them to a few centimeters. Not for setting control.';
  const NOTE22 = 'NATRF2022, SPCS2022 and NAPGD2022 are NGS beta products and not yet official. The phone position is treated as NATRF2022 (it differs by roughly 0.1 to 0.2 m from plate motion since 2020), so grid coordinates are good to a few meters at best. Zone selection uses NGS’s online SPCS2022 zone map, which needs a connection; offline, pick your zone from the list. GEOID2022 here is the static beta model without its small time-dependent part. Not for setting control.';
  let lastR=null;
  function renderMode(){
    const {z,lon,lat}=lastR, modern = vmode==='napgd';
    document.querySelectorAll('.vt button').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.mode===vmode)));
    $('h83').hidden=modern; $('h22').hidden=!modern; $('mapcap').hidden=!modern;
    renderUnits(); hEllSet(hM);
    if(!modern) renderCoords83();
    if(modern) renderH22(z,lon,lat);
    else {
      $('zname').textContent = z.name;
      $('zsub').textContent = 'SPCS 83, FIPS zone ' + String(z.fips).padStart(4,'0');
      drawMap(z,lon,lat);
    }
    renderVertical(z,lon,lat);
    $('note').textContent = modern ? NOTE22 : NOTE83;
  }

  // ---------- SPCS2022 ----------
  const A=6378137, RF=298.257222101, F=1/RF, E2=F*(2-F);
  const GEO22='+proj=longlat +a=6378137 +rf=298.257222101 +no_defs';
  const IFT=0.3048;
  function def22(q){
    const e='+a=6378137 +rf=298.257222101 +units=m +no_defs';
    if(q.p==='LC1') return '+proj=lcc +lat_1='+q.lat+' +lat_0='+q.lat+' +lon_0='+q.lon+' +k_0='+q.k+' +x_0='+q.fe+' +y_0='+q.fn+' '+e;
    if(q.p==='TM') return '+proj=tmerc +lat_0='+q.lat+' +lon_0='+q.lon+' +k_0='+q.k+' +x_0='+q.fe+' +y_0='+q.fn+' '+e;
    // Hotine Oblique Mercator, centered and rectified (grid north = geodetic north at the center origin)
    return '+proj=omerc +lat_0='+q.lat+' +lonc='+q.lon+' +alpha='+q.az+' +gamma='+q.az+' +k_0='+q.k+' +x_0='+q.fe+' +y_0='+q.fn+' '+e;
  }
  const PNAME={LC1:'Lambert Conformal Conic (1 parallel)',TM:'Transverse Mercator',OMC:'Oblique Mercator (centered)'};
  const TNAME={S:'Statewide',C:'Multizone, complete coverage',P:'Multizone, partial coverage',U:'Special use'};
  let picks={}; try{ picks=JSON.parse(localStorage.getItem('pick22')||'{}'); }catch(_){}
  function dmsStr(deg){
    const s=deg<0?'−':'+', a=Math.abs(deg)*3600, d=Math.floor(a/3600), m=Math.floor((a-d*3600)/60), sec=a-d*3600-m*60;
    return s+d+'° '+String(m).padStart(2,'0')+'′ '+sec.toFixed(2).padStart(5,'0')+'″';
  }
  function zonesForState(st){
    const order={S:0,C:1,P:2,U:3};
    return S22.zones.filter(q => (q.c>=10000 && Math.floor(q.c/10000)===st) || (q.sts && q.sts.includes(st)))
      .sort((a,b)=>order[a.t]-order[b.t] || a.n.localeCompare(b.n));
  }
  // ---- live zone lookup from NGS's public SPCS2022 zone layers (ArcGIS Online) ----
  const SVC='https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/';
  const LAYERS=[['S','Alpha_SPCS2022_Statewide_Zones_Feature_Layer_View'],['C','Alpha_SPCS2022_Multizone_Complete_Zones_Feature_Layer_View'],
                ['P','Alpha_SPCS2022_Multizone_Partial_Zones_Feature_Layer_View'],['U','Alpha_SPCS2022_Special_Use_Zones_Feature_Layer_View']];
  const FIELDS='ZoneCode,AbrvFull,NameFull,ProjAbrv,Lat0_deg,Lon0_W_deg,ProjScale,SkewAz_deg,FalseN_m,FalseE_m,Ref_frame';
  const hitCache=new Map();
  function ptKey(lon,lat){ return lon.toFixed(5)+','+lat.toFixed(5); }
  async function queryLayer(svc,lon,lat){
    const p=new URLSearchParams({geometry:lon+','+lat,geometryType:'esriGeometryPoint',inSR:'4326',spatialRel:'esriSpatialRelIntersects',
      outFields:FIELDS,returnGeometry:'false',f:'json'});
    const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),9000);
    try{
      const r=await fetch(SVC+svc+'/FeatureServer/0/query?'+p.toString(),{signal:ctl.signal});
      if(!r.ok) throw new Error('HTTP '+r.status);
      const j=await r.json(); if(j.error) throw new Error(j.error.message||'query error');
      return (j.features||[]).map(f=>f.attributes);
    } finally { clearTimeout(tm); }
  }
  function zoneFromAttrs(a,t){
    // zone missing from the bundled table: build it from the layer's own parameters
    const c=parseInt(a.ZoneCode,10);
    const known=S22.zones.find(x=>x.c===c); if(known) return known;
    const p=String(a.ProjAbrv||'').toUpperCase().startsWith('TM')?'TM':String(a.ProjAbrv||'').toUpperCase().startsWith('LC')?'LC1':'OMC';
    const lonW=a.Lon0_W_deg; const lon = lonW>0 ? -lonW : lonW;
    return {c,a:a.AbrvFull,n:a.NameFull,t,p,lat:a.Lat0_deg,lon,k:a.ProjScale,az:a.SkewAz_deg,fn:a.FalseN_m,fe:a.FalseE_m,fr:a.Ref_frame||'NATRF2022',live:true};
  }
  function lookup22(lon,lat){
    const key=ptKey(lon,lat);
    if(hitCache.has(key)) return;
    hitCache.set(key,{state:'pending'});
    Promise.allSettled(LAYERS.map(([t,svc])=>queryLayer(svc,lon,lat).then(rows=>rows.map(a=>zoneFromAttrs(a,t)))))
      .then(res=>{
        const ok=res.filter(x=>x.status==='fulfilled');
        if(!ok.length){ hitCache.set(key,{state:'failed'}); }
        else hitCache.set(key,{state:'done',zones:ok.flatMap(x=>x.value),partial:ok.length<res.length});
        if(lastR && ptKey(lastR.lon,lastR.lat)===key){ if(vmode==='napgd') renderH22(lastR.z,lastR.lon,lastR.lat); else renderCoords83(); }
      });
  }

  // ---- SPCS2022 zone outlines from NGS (selected zone plus the rest of its layer in that state) ----
  const geoCache=new Map();
  function ringsBbox(rings){ const a=[180,90,-180,-90]; rings.forEach(r=>r.forEach(([x,y])=>{ if(x<a[0])a[0]=x; if(y<a[1])a[1]=y; if(x>a[2])a[2]=x; if(y>a[3])a[3]=y; })); return a; }
  function geoKey(q){ const c=String(q.c).padStart(6,'0'); return q.t+':'+(q.t==='U'||q.t==='S' ? c : c.slice(0,3)); }
  function zoneShapes(q){
    const key=geoKey(q);
    if(geoCache.has(key)) return geoCache.get(key);
    let saved=null; try{ saved=JSON.parse(localStorage.getItem('g22:'+key)||'null'); }catch(_){}
    if(saved){ const v={state:'done',zones:saved.map(s=>({...s,bbox:ringsBbox(s.geom.coordinates)}))}; geoCache.set(key,v); return v; }
    geoCache.set(key,{state:'pending'});
    const c=String(q.c).padStart(6,'0');
    const svc=(LAYERS.find(l=>l[0]===q.t)||LAYERS[0])[1];
    const where = (q.t==='U'||q.t==='S') ? "ZoneCode='"+c+"'" : "ZoneCode LIKE '"+c.slice(0,3)+"%'";
    const p=new URLSearchParams({where,outFields:'ZoneCode,AbrvFull',returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.003',geometryPrecision:'4',f:'json'});
    const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),12000);
    fetch(SVC+svc+'/FeatureServer/0/query?'+p.toString(),{signal:ctl.signal})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(j=>{ if(j.error) throw new Error('query');
        const zs=(j.features||[]).filter(f=>f.geometry&&f.geometry.rings).map(f=>({c:parseInt(f.attributes.ZoneCode,10),a:f.attributes.AbrvFull,geom:{type:'Polygon',coordinates:f.geometry.rings}}));
        try{ localStorage.setItem('g22:'+key, JSON.stringify(zs)); }catch(_){}
        zs.forEach(s=>s.bbox=ringsBbox(s.geom.coordinates));
        geoCache.set(key,{state:'done',zones:zs}); })
      .catch(()=>geoCache.set(key,{state:'failed'}))
      .finally(()=>{ clearTimeout(tm); if(lastR && vmode==='napgd') renderH22(lastR.z,lastR.lon,lastR.lat); });
    return geoCache.get(key);
  }

  function renderH22(z,lon,lat){
    const info=S22.map83[z.zone]; const st=info.st;
    const list=zonesForState(st);
    const sw=list.find(q=>q.t==='S');
    const stateName = sw ? sw.n : z.name;
    lookup22(lon,lat);
    const L=hitCache.get(ptKey(lon,lat))||{state:'pending'};
    const hits = L.state==='done' ? L.zones : null;
    const hitCodes = hits ? hits.map(h=>h.c) : [];
    hits && hits.forEach(h=>{ if(!list.some(x=>x.c===h.c)) list.push(h); });
    const savedOk = picks[st] && list.some(q=>q.c===picks[st]) && (!hits || hitCodes.includes(picks[st]));
    const pickHit = t => hits && (hits.find(h=>h.t===t)||{}).c;
    let code, how;
    if(lastR.manual && list.some(q=>q.c===lastR.manual)){ code=lastR.manual; how='manual'; }
    else if(savedOk){ code=picks[st]; how='saved'; }
    else if(hits && hits.length){ code=pickHit('C')||pickHit('S')||hits[0].c; how='live'; }
    else if(info.m){ code=info.m; how='match'; }
    else { code=sw && sw.c; how='statewide'; }
    const q = list.find(x=>x.c===code);
    // zone picker: zones at this spot first, then everything else in the state
    const sel=$('z22'); sel.textContent='';
    const addGroup=(label,items)=>{ if(!items.length) return;
      const g=document.createElement('optgroup'); g.label=label;
      items.forEach(x=>{ const o=document.createElement('option'); o.value=x.c; o.textContent=x.n+' ('+x.a+')'; if(x.c===code) o.selected=true; g.appendChild(o); });
      sel.appendChild(g); };
    if(hits && hits.length) addGroup('Zones at this location', hits.slice().sort((a,b)=>'SCPU'.indexOf(a.t)-'SCPU'.indexOf(b.t)));
    ['S','C','P','U'].forEach(t=>addGroup(TNAME[t], list.filter(x=>x.t===t && !hitCodes.includes(x.c))));
    let msg;
    const atSpot = hits && hits.length ? ' Zones covering this spot: '+hits.slice().sort((a,b)=>'SCPU'.indexOf(a.t)-'SCPU'.indexOf(b.t)).map(h=>h.a+' ('+TNAME[h.t].toLowerCase()+')').join(', ')+'.' : '';
    if(how==='manual') msg='Your choice.'+(hits && !hitCodes.includes(code) ? ' Note: NGS’s zone map doesn’t place this point in that zone.' : '')+atSpot;
    else if(how==='saved') msg='Your saved zone for '+stateName+'.'+atSpot;
    else if(how==='live') msg='Picked from NGS’s SPCS2022 zone map.'+atSpot;
    else {
      const pre = L.state==='pending' ? 'Checking NGS’s zone map… ' : L.state==='failed' ? 'Couldn’t reach NGS’s zone map (no signal?). ' : '';
      const others=list.length-1;
      if(how==='match') msg=pre+'This SPCS2022 zone keeps the layout of the SPCS 83 '+z.name+' zone. Confirm its extents before relying on it.';
      else if(others===0) msg=pre+stateName+' has a single SPCS2022 zone.';
      else msg=pre+'Showing the statewide zone. '+others+' other SPCS2022 zone'+(others===1?'':'s')+' cover parts of '+stateName+'; pick yours from the list.';
    }
    if(L.state==='done' && L.partial) msg+=' (Some zone layers didn’t respond.)';
    $('z22info').textContent=msg;
    $('zname').textContent = q.n;
    $('zsub').textContent = 'SPCS2022 zone '+String(q.c).padStart(6,'0')+', '+q.a+', '+q.fr;
    const stZones=ZONES.filter(o=>S22.map83[o.zone] && S22.map83[o.zone].st===st);
    const G=zoneShapes(q), cap=$('mapcap');
    const shape = G.state==='done' && G.zones.find(x=>x.c===q.c);
    if(shape){
      const sib=G.zones.filter(x=>x!==shape);
      drawMap([shape], lon, lat, sib, []);
      cap.textContent='Shaded: '+q.a+(sib.length?'. Dashed: the other '+TNAME[q.t].toLowerCase()+' zones in '+stateName:'')+'. Outlines from NGS, simplified.';
    } else {
      drawMap(code===info.m ? z : (stZones.length?stZones:z), lon, lat);
      cap.textContent = G.state==='pending' ? 'Loading the SPCS2022 zone outline from NGS…' :
        (code===info.m ? 'Shaded: the SPCS 83 '+z.name+' zone, which this SPCS2022 zone follows.' : 'Shaded: '+stateName+'. Zone outline unavailable offline.');
    }
    // coordinates and factors
    const dl=$('coords22'); dl.textContent='';
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;dl.append(dt,dd);};
    add('Projection', PNAME[q.p]);
    try{
      const def=def22(q), P=ll=>proj4(GEO22,def,ll);
      const [e,n]=P([lon,lat]);
      add('Northing', dist(n)); add('Easting', dist(e));
      addFactorRows(add,P,lon,lat);
    }catch(_){ add('Coordinates','couldn’t compute'); }
  }
  $('z22').addEventListener('change', e => {
    if(!lastR) return;
    const st=S22.map83[lastR.z.zone].st; picks[st]=+e.target.value; lastR.manual=+e.target.value;
    try{ localStorage.setItem('pick22', JSON.stringify(picks)); }catch(_){}
    renderH22(lastR.z,lastR.lon,lastR.lat);
  });

  let vmode='navd'; try{ if(localStorage.getItem('vmode')==='napgd') vmode='napgd'; }catch(_){}
  function renderVertical(z,lon,lat){
    if(vmode==='napgd') renderNAPGD(z,lon,lat); else renderNAVD(z,lon,lat);
  }
  function navdN(z,lon,lat){
    if(z.zone.startsWith('HI_')) return null;
    const g = z.zone.startsWith('AK_') ? GEOIDS.find(x=>x.name.includes('Alaska')) :
      (lat<21 ? GEOIDS.find(x=>x.name.includes('PR')) : GEOIDS.find(x=>x.name==='GEOID18'));
    return g ? geoidAt(g,lon,lat) : null;
  }
  function renderNAPGD(z,lon,lat){
    $('vcodes').tBodies[0].textContent=''; $('vcodes').hidden=true;
    const vg=$('vgeoid'); vg.textContent='';
    let N=null;
    for(const g of G22){ const v=geoidAt(g,lon,lat); if(v!==null){ N=v; break; } }
    $('vinfo').textContent='NAPGD2022 is in beta at NGS and is not yet the official vertical datum. This uses the GEOID2022 beta static model (epoch 2020.0) with ITRF2020 / NATRF2022 ellipsoid heights. There are no EPSG codes for it yet.'+(z.zone.startsWith('HI_')?' Unlike NAVD88, it covers Hawaii.':'');
    $('vcalc').hidden=false;
    $('elevLabel').textContent='NAPGD2022 elevation';
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;vg.append(dt,dd);};
    if(N===null){ add('Geoid height (N)','outside GEOID2022 grid'); vstate=null; }
    else {
      add('Geoid height (N)', dist(N,3));
      const n0=navdN(z,lon,lat);
      if(n0!==null) add('GEOID2022 − '+(z.zone.startsWith('AK_')?'GEOID12B':'GEOID18'), (N-n0>=0?'+':'')+dist(N-n0,3));
      vstate={N, model:'GEOID2022'};
    }
    updateElev();
    if(!vstate) $('elevAlt').textContent='Outside the GEOID2022 grid';
  }
  function renderNAVD(z,lon,lat){
    $('vcodes').hidden=false;
    $('elevLabel').textContent='NAVD88 elevation';
    const tb=$('vcodes').tBodies[0]; tb.textContent='';
    const vg=$('vgeoid'); vg.textContent='';
    if(z.zone.startsWith('HI_')){
      $('vinfo').textContent='Hawaii has no NAVD88. Heights there are tied to local tidal datums (for example, local mean sea level on each island).';
      $('vcalc').hidden=true; vstate=null; return;
    }
    const isAK=z.zone.startsWith('AK_');
    const g = isAK ? GEOIDS.find(x=>x.name.includes('Alaska')) :
      (lat<21 ? GEOIDS.find(x=>x.name.includes('PR')) : GEOIDS.find(x=>x.name==='GEOID18'));
    const N = g ? geoidAt(g,lon,lat) : null;
    const model = isAK ? 'GEOID12B' : 'GEOID18';
    $('vinfo').textContent = 'NAVD88, using '+model+' to convert GNSS ellipsoid heights.';
    const u=unitKey(), hk=UKEY[u];
    const rows=[['NAVD88 height, '+UNAME[u], {sft:6360,m:5703,ift:8228}[u], true]];
    (z.cmp||[]).filter(c=>c.hu===hk).forEach(c=>rows.push([c.h+' grid + NAVD88 height, '+UNAME[u], c.code]));
    if(u==='m') rows.push(['NAD83(2011) lat/lon + NAVD88 height, meters', 6349]);
    codeTable('vcodes', rows);
    $('vcalc').hidden=false;
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;vg.append(dt,dd);};
    if(N===null){ add('Geoid height (N)','outside '+model+' grid'); vstate=null; }
    else { add('Geoid height (N)', dist(N,3)); vstate={N,model}; }
    updateElev();
  }
  function updateElev(){
    const main=$('elevMain'), alt=$('elevAlt');
    if(!vstate || !isFinite(hM)){ main.textContent='–'; alt.textContent = vstate ? 'Enter an ellipsoid height' : ''; return; }
    main.textContent = dist(hM-vstate.N);
    alt.textContent = 'H = h − N';
  }
  $('hEll').addEventListener('input', () => {
    const v=parseFloat(($('hEll').value||'').replace(',','.')); hM = isFinite(v) ? v*cu().f : NaN;
    if(vmode!=='napgd' && lastR) renderCoords83(); updateElev(); if(vmode==='napgd' && lastR) renderH22(lastR.z,lastR.lon,lastR.lat); });
  document.querySelectorAll('.vt button').forEach(b => b.addEventListener('click', () => {
    vmode=b.dataset.mode; try{ localStorage.setItem('vmode',vmode); }catch(_){}
    if(lastR) renderMode();
    else document.querySelectorAll('.vt button').forEach(x=>x.setAttribute('aria-pressed', String(x.dataset.mode===vmode)));
  }));

  // ---------- county (Esri USA Counties - Generalized, from Census Bureau sources) ----------
  const CTY_URL='https://services.arcgis.com/P3ePLMYs2RVChkJx/ArcGIS/rest/services/USA_Counties_Generalized_Boundaries/FeatureServer/0/query';
  const ctyByPt=new Map(); let ctyLoaded={};
  try{ ctyLoaded=JSON.parse(localStorage.getItem('cty')||'{}'); Object.values(ctyLoaded).forEach(c=>c.bbox=bboxOf(c.geom)); }catch(_){ ctyLoaded={}; }
  function saveCounties(){ try{ const o={}; Object.entries(ctyLoaded).slice(-40).forEach(([k,c])=>o[k]={n:c.n,st:c.st,fips:c.fips,geom:c.geom}); localStorage.setItem('cty',JSON.stringify(o)); }catch(_){} }
  function countyAt(lon,lat){
    const key=lon.toFixed(4)+','+lat.toFixed(4);
    if(ctyByPt.has(key)) return ctyByPt.get(key);
    // offline-friendly: a county outline already on the phone that contains the point
    const local=Object.values(ctyLoaded).find(c=>inZone(c,lon,lat));
    if(local){ const v={state:'done',c:local}; ctyByPt.set(key,v); return v; }
    ctyByPt.set(key,{state:'pending'});
    const p=new URLSearchParams({geometry:lon+','+lat,geometryType:'esriGeometryPoint',inSR:'4326',spatialRel:'esriSpatialRelIntersects',
      outFields:'NAME,STATE_ABBR,FIPS',returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.002',geometryPrecision:'4',f:'json'});
    const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),10000);
    fetch(CTY_URL+'?'+p.toString(),{signal:ctl.signal})
      .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(j=>{ if(j.error) throw new Error('query');
        const f=(j.features||[]).find(f=>f.geometry&&f.geometry.rings);
        if(!f){ ctyByPt.set(key,{state:'none'}); return; }
        const a=f.attributes, c={n:a.NAME,st:a.STATE_ABBR,fips:a.FIPS,geom:{type:'Polygon',coordinates:f.geometry.rings}};
        c.bbox=bboxOf(c.geom); ctyLoaded[c.fips]=c; saveCounties();
        ctyByPt.set(key,{state:'done',c}); })
      .catch(()=>ctyByPt.set(key,{state:'failed'}))
      .finally(()=>{ clearTimeout(tm); if(lastR && lastR.lon===lon && lastR.lat===lat) renderMode(); });
    return ctyByPt.get(key);
  }
  function countyName(c){ return /\b(County|Parish|Borough|Census Area|Municipality|city|City)\b/.test(c.n) ? c.n : c.n+(c.st==='LA'?' Parish':c.st==='AK'?' Borough':' County'); }
  function showCounty(lon,lat){
    const C=countyAt(lon,lat), el=$('county');
    el.textContent = C.state==='done' ? countyName(C.c)+', '+C.c.st : C.state==='pending' ? 'Looking up county…' : C.state==='failed' ? 'County unavailable offline' : '';
    return C.state==='done' ? C.c : null;
  }

  function drawMap(hi,lon,lat,sib,ctx){
    const cty=showCounty(lon,lat);
    if(!Array.isArray(hi)) hi=[hi]; sib=sib||[];
    const svg=$('map'); const W=400,H=220,pad=14;
    const b=[180,90,-180,-90]; hi.forEach(q=>{b[0]=Math.min(b[0],q.bbox[0]);b[1]=Math.min(b[1],q.bbox[1]);b[2]=Math.max(b[2],q.bbox[2]);b[3]=Math.max(b[3],q.bbox[3]);}); b[0]=Math.min(b[0],lon); b[2]=Math.max(b[2],lon); b[1]=Math.min(b[1],lat); b[3]=Math.max(b[3],lat);
    const k=Math.cos(((b[1]+b[3])/2)*Math.PI/180);
    let gw=(b[2]-b[0])*k, gh=(b[3]-b[1]);
    const s=Math.min((W-2*pad)/gw,(H-2*pad)/gh);
    const ox=(W-gw*s)/2, oy=(H-gh*s)/2;
    const X=x=>ox+(x-b[0])*k*s, Y=y=>oy+(b[3]-y)*s;
    const path=g=>polys(g).map(p=>p.map(r=>'M'+r.map(([x,y])=>X(x).toFixed(1)+' '+Y(y).toFixed(1)).join('L')+'Z').join('')).join('');
    const vb=[b[0]-(W/s/k),b[1]-(H/s),b[2]+(W/s/k),b[3]+(H/s)];
    const others=(ctx||ZONES).filter(o=>!hi.includes(o) && o.bbox[0]<vb[2] && o.bbox[2]>vb[0] && o.bbox[1]<vb[3] && o.bbox[3]>vb[1]);
    const sibs=sib.filter(o=>o.bbox[0]<vb[2] && o.bbox[2]>vb[0] && o.bbox[1]<vb[3] && o.bbox[3]>vb[1]);
    const cs=getComputedStyle(document.documentElement);
    svg.innerHTML =
      others.map(o=>'<path d="'+path(o.geom)+'" fill="none" stroke="var(--other)" stroke-width="1"/>').join('') +
      sibs.map(o=>'<path d="'+path(o.geom)+'" fill="none" fill-rule="evenodd" stroke="var(--zone)" stroke-opacity=".45" stroke-width="1" stroke-dasharray="4 3"/>').join('') +
      hi.map(q=>'<path d="'+path(q.geom)+'" fill="var(--zone-fill)" fill-rule="evenodd" stroke="var(--zone)" stroke-width="2" stroke-linejoin="round"/>').join('') +
      (cty ? '<path d="'+path(cty.geom)+'" fill="var(--county-fill)" fill-rule="evenodd" stroke="var(--county)" stroke-width="1.5" stroke-dasharray="5 2" stroke-linejoin="round"/>' : '') +
      '<circle cx="'+X(lon).toFixed(1)+'" cy="'+Y(lat).toFixed(1)+'" r="9" fill="var(--signal)" fill-opacity=".35"/>' +
      '<circle cx="'+X(lon).toFixed(1)+'" cy="'+Y(lat).toFixed(1)+'" r="4.5" fill="var(--signal)" stroke="var(--ink)" stroke-width="1.5"/>' +
      (cty ? countyLabel(cty,X,Y,lon,lat) : '');
  }
  function countyLabel(c,X,Y,lon,lat){
    // label just beside the point, flipped to stay inside the 400 x 220 map
    const px=X(lon), py=Y(lat), txt=countyName(c).replace(/&/g,'&amp;').replace(/</g,'&lt;');
    const right = px < 240, x = right ? px+12 : px-12, y = py < 30 ? py+18 : py-10;
    return '<text x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" text-anchor="'+(right?'start':'end')+'" font-size="12" font-weight="600" fill="var(--county)" stroke="var(--paper)" stroke-width="3" paint-order="stroke">'+txt+'</text>';
  }

  async function copy(btn,text,code){
    try{ await navigator.clipboard.writeText(text); btn.textContent='Copied'; btn.classList.add('done');
      setTimeout(()=>{btn.textContent=code;btn.classList.remove('done');},1300);
    }catch(_){ setStatus('Copy isn’t allowed here. Long-press the number instead.', true); }
  }

  // ---------- GPS ----------
  $('gps').addEventListener('click', () => {
    if(!('geolocation' in navigator)){ setStatus('This browser can’t share location. Search a place instead.', true); return; }
    const btn=$('gps'); btn.disabled=true; setStatus('Getting your position…');
    navigator.geolocation.getCurrentPosition(p => {
      btn.disabled=false;
      const {latitude:lat, longitude:lon, accuracy, altitude, altitudeAccuracy} = p.coords;
      let s='GPS fix, ±'+Math.round(accuracy)+' m';
      if(typeof altitude==='number'){ hEllSet(altitude); s+=', height '+(typeof altitudeAccuracy==='number'?'±'+Math.round(altitudeAccuracy)+' m':'accuracy unknown'); }
      else s+=', phone gave no height';
      setStatus(s);
      render(lon,lat,'Your location',false);
    }, e => {
      btn.disabled=false;
      setStatus(e.code===1 ? 'Location permission is off. Allow location for this page, or search a place below.' :
                'Couldn’t get a position ('+e.message+'). Try again outside, or search a place.', true);
    }, {enableHighAccuracy:true, timeout:20000, maximumAge:0});
  });

  // ---------- search ----------
  function parseLatLon(s){
    const m = s.trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if(!m) return null; let a=+m[1], b=+m[2];
    if(Math.abs(a)>90 && Math.abs(b)<=90) [a,b]=[b,a];
    if(Math.abs(a)>90||Math.abs(b)>180) return null;
    if(b>0 && a>15) b=-b; // US convenience: "32.8, 96.8" means west longitude
    return {lat:a, lon:b};
  }
  async function find(){
    const q=$('q').value.trim(); if(!q){ $('q').focus(); return; }
    const ll=parseLatLon(q);
    if(ll){ setStatus(''); render(ll.lon,ll.lat,fmt(ll.lat,6)+', '+fmt(ll.lon,6),false); return; }
    const btn=$('find'); btn.disabled=true; setStatus('Looking up “'+q+'”…');
    try{
      // OpenStreetMap Nominatim geocoder (free; keep to about one search per second)
      const url='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us,pr,vi&q='+encodeURIComponent(q);
      const r=await fetch(url,{headers:{'Accept':'application/json'}});
      if(r.status===429){ setStatus('Too many searches just now. Wait a moment and try again.', true); return; }
      if(!r.ok) throw new Error('HTTP '+r.status);
      const a=await r.json();
      if(!a.length){ setStatus('Couldn’t place “'+q+'”. Add a city and state, or enter coordinates.', true); return; }
      const v=a[0], lat=parseFloat(v.lat), lon=parseFloat(v.lon);
      const label=v.display_name.replace(/, United States$/,'');
      setStatus('Found: '+label);
      render(lon,lat,label,v.addresstype!=='house' && v.addresstype!=='building');
    }catch(e){
      setStatus(navigator.onLine===false ? 'You’re offline. Enter coordinates like 32.7767, -96.7970.' :
                'Place search failed. Enter coordinates like 32.7767, -96.7970.', true);
    }finally{ btn.disabled=false; }
  }
  // ---------- predictive search (Photon by komoot, OpenStreetMap data; built for search-as-you-type) ----------
  const ST={Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Connecticut:'CT',Delaware:'DE','District of Columbia':'DC',Florida:'FL',Georgia:'GA',Hawaii:'HI',Idaho:'ID',Illinois:'IL',Indiana:'IN',Iowa:'IA',Kansas:'KS',Kentucky:'KY',Louisiana:'LA',Maine:'ME',Maryland:'MD',Massachusetts:'MA',Michigan:'MI',Minnesota:'MN',Mississippi:'MS',Missouri:'MO',Montana:'MT',Nebraska:'NE',Nevada:'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND',Ohio:'OH',Oklahoma:'OK',Oregon:'OR',Pennsylvania:'PA','Rhode Island':'RI','South Carolina':'SC','South Dakota':'SD',Tennessee:'TN',Texas:'TX',Utah:'UT',Vermont:'VT',Virginia:'VA',Washington:'WA','West Virginia':'WV',Wisconsin:'WI',Wyoming:'WY','Puerto Rico':'PR','United States Virgin Islands':'VI'};
  const KIND={house:'Address',street:'Street',city:'City',locality:'Place',district:'Area',county:'County',other:'Place'};
  const qEl=$('q'), list=$('sugg');
  let sugg=[], active=-1, sTimer=null, sCtl=null, lastQ='';
  function sLabel(p){
    const st=ST[p.state]||p.state||'', cc=(p.countrycode||'').toUpperCase();
    const tail=[p.city&&p.type!=='city'?p.city:null, st, p.type==='house'?p.postcode:null].filter(Boolean).join(', ').replace(/, (\d{5})$/,' $1');
    let main;
    if(p.type==='house') main=[p.housenumber,p.street||p.name].filter(Boolean).join(' ');
    else if(p.type==='county') main=/County|Parish|Borough/.test(p.name)?p.name:p.name+' County';
    else main=p.name||p.street||'';
    if(p.type==='house' && p.name && p.street && p.name!==p.street) main=p.name+', '+main;
    return {main, sub: tail || (cc!=='US'?p.country:'')};
  }
  function closeSugg(){ list.hidden=true; list.textContent=''; active=-1; qEl.setAttribute('aria-expanded','false'); qEl.removeAttribute('aria-activedescendant'); }
  function showSugg(){
    list.textContent='';
    if(!sugg.length){ closeSugg(); return; }
    sugg.forEach((s,i)=>{
      const li=document.createElement('li'); li.id='sg'+i; li.setAttribute('role','option'); li.setAttribute('aria-selected',String(i===active));
      const m=document.createElement('span'); m.className='sm'; m.textContent=s.main;
      const k=document.createElement('span'); k.className='sk'; k.textContent=s.kind;
      const sub=document.createElement('span'); sub.className='ss'; sub.textContent=s.sub;
      li.append(m,k,sub);
      li.addEventListener('pointerdown',e=>{ e.preventDefault(); pick(i); });
      list.appendChild(li);
    });
    list.hidden=false; qEl.setAttribute('aria-expanded','true');
    if(active>=0) qEl.setAttribute('aria-activedescendant','sg'+active); else qEl.removeAttribute('aria-activedescendant');
  }
  function pick(i){
    const s=sugg[i]; if(!s) return;
    const label=s.main+(s.sub?', '+s.sub:'');
    qEl.value=label; closeSugg();
    setStatus('Found: '+label+(s.type!=='house'?' ('+s.kind.toLowerCase()+' center)':''));
    render(s.lon,s.lat,label,s.type!=='house');
  }
  async function suggest(q){
    if(sCtl) sCtl.abort(); sCtl=new AbortController();
    const p=new URLSearchParams({q,limit:'8',lang:'en',bbox:'-180,17,-64,72'});
    ['house','street','city','locality','district','county'].forEach(l=>p.append('layer',l));
    if(lastR){ p.set('lat',lastR.lat.toFixed(3)); p.set('lon',lastR.lon.toFixed(3)); }
    try{
      const r=await fetch('https://photon.komoot.io/api/?'+p.toString(),{signal:sCtl.signal});
      if(!r.ok) throw new Error('HTTP '+r.status);
      const j=await r.json(); if(qEl.value.trim()!==q) return;
      const seen=new Set();
      sugg=(j.features||[]).filter(f=>['US','PR','VI'].includes((f.properties.countrycode||'').toUpperCase()) && f.geometry && f.geometry.coordinates)
        .map(f=>{ const p=f.properties, l=sLabel(p); return {...l, type:p.type, kind:KIND[p.type]||'Place', lon:f.geometry.coordinates[0], lat:f.geometry.coordinates[1]}; })
        .filter(s=>{ const k=s.main+'|'+s.sub; if(seen.has(k)) return false; seen.add(k); return !!s.main; }).slice(0,6);
      active=-1; showSugg();
    }catch(e){ if(e.name!=='AbortError'){ sugg=[]; closeSugg(); } }
  }
  qEl.addEventListener('input',()=>{
    const q=qEl.value.trim(); clearTimeout(sTimer);
    if(q.length<3 || parseLatLon(q) || q===lastQ){ if(q.length<3||parseLatLon(q)){ sugg=[]; closeSugg(); } return; }
    sTimer=setTimeout(()=>{ lastQ=q; suggest(q); },300);   // wait for a pause in typing: fair use of the free service
  });
  qEl.addEventListener('keydown', e => {
    if(!list.hidden && sugg.length){
      if(e.key==='ArrowDown'){ e.preventDefault(); active=(active+1)%sugg.length; showSugg(); return; }
      if(e.key==='ArrowUp'){ e.preventDefault(); active=(active-1+sugg.length)%sugg.length; showSugg(); return; }
      if(e.key==='Escape'){ closeSugg(); return; }
      if(e.key==='Enter' && active>=0){ e.preventDefault(); pick(active); return; }
    }
    if(e.key==='Enter'){ e.preventDefault(); closeSugg(); find(); }
  });
  qEl.addEventListener('blur',()=>setTimeout(closeSugg,150));
  $('find').addEventListener('click', ()=>{ closeSugg(); find(); });
})();

if('serviceWorker' in navigator && location.protocol==='https:' && location.hostname!=='localhost'){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
