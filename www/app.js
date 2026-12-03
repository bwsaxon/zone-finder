(async function(){
  const status0 = document.getElementById('status');
  status0.textContent = 'Loading zone and geoid data…';
  const load = f => fetch(f).then(r => { if(!r.ok) throw new Error(f); return r.json(); });
  let ZONES, GEOIDS, G22;
  try{
    [ZONES, GEOIDS, G22] = await Promise.all([load('data/zones.json'), load('data/geoid18.json'), load('data/geoid2022.json')]);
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
  function epsgRows(z){
    const rows=[];
    const isHI = z.zone.startsWith('HI_');
    const cur = isHI ? (z.pa11||{}) : (z.n11||{});
    const curLabel = isHI ? 'NAD83(PA11)' : 'NAD83(2011)';
    const footKey = o => o.ftUS ? 'ftUS' : (o.ft ? 'ft' : null);
    const unitName = k => k==='ftUS' ? 'US survey ft' : k==='ft' ? 'Intl ft' : 'meters';
    const fk = footKey(cur), fk0 = footKey(z.n83);
    if(fk) rows.push([curLabel+', '+unitName(fk), cur[fk], true]);
    if(cur.m) rows.push([curLabel+', meters', cur.m, !fk]);
    if(fk0) rows.push(['NAD83, '+unitName(fk0), z.n83[fk0]]);
    if(z.n83.ft && z.n83.ftUS) rows.push(['NAD83, Intl ft', z.n83.ft]);
    if(z.n83.m) rows.push(['NAD83, meters', z.n83.m]);
    return rows;
  }
  function render(lon,lat,label,approx){
    const r = locate(lon,lat);
    if(!r){ $('result').hidden=true; $('empty').hidden=false;
      $('empty').textContent = 'That point ('+fmt(lat,5)+', '+fmt(lon,5)+') is outside U.S. state plane coverage in this app.'; return; }
    const z=r.zone;
    $('empty').hidden=true; const res=$('result'); res.hidden=false;
    res.classList.remove('fresh'); void res.offsetWidth; res.classList.add('fresh');
    $('place').textContent = label;
    $('zname').textContent = z.name;
    $('zsub').textContent = 'FIPS zone ' + String(z.fips).padStart(4,'0');

    const w=$('warn'); let msg='';
    if(!r.inside) msg = 'This point falls just outside the generalized zone outline (about '+fmt(r.offKm,1)+' km), likely at a coastline or border. Nearest zone shown.';
    else if(r.neighbor && r.neighbor.d < 8) msg = 'Close to the '+r.neighbor.z.name+' zone line (about '+fmt(r.neighbor.d,1)+' km). Zone lines follow county boundaries, so confirm the county before using this zone.';
    if(approx) msg = (msg? msg+' ' : '') + 'The location came from a place search and may be approximate.';
    w.hidden=!msg; w.textContent=msg;

    const tb=$('codes').tBodies[0]; tb.textContent='';
    epsgRows(z).forEach(([lab,code,rec]) => {
      const tr=document.createElement('tr'); if(rec) tr.className='rec';
      const th=document.createElement('th'); th.textContent=lab; th.scope='row';
      const td=document.createElement('td'); td.className='code';
      const b=document.createElement('button'); b.type='button'; b.className='copy'; b.textContent=code;
      b.setAttribute('aria-label','Copy EPSG '+code);
      b.addEventListener('click',()=>copy(b,'EPSG:'+code,code));
      td.appendChild(b); tr.append(th,td); tb.appendChild(tr);
    });

    const dl=$('coords'); dl.textContent='';
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;dl.append(dt,dd);};
    add('Latitude', fmt(lat,6)+'°'); add('Longitude', fmt(lon,6)+'°');
    const pk = z.proj.ftUS ? 'ftUS' : z.proj.ft ? 'ft' : 'm';
    if(window.proj4 && z.proj[pk] && r.inside){
      try{
        const def = z.proj[pk].replace('+type=crs','');
        const [e,n] = proj4('+proj=longlat +datum=NAD83 +no_defs', def, [lon,lat]);
        const u = pk==='m' ? ' m' : pk==='ftUS' ? ' sft' : ' ift';
        add('Northing', fmt(n,2)+u); add('Easting', fmt(e,2)+u);
      }catch(_){}
    }
    renderVertical(z,lon,lat);
    $('note').textContent = 'Zone outlines are generalized, and grid coordinates and heights come straight from the phone (WGS 84 treated as NAD83), so they are good to a few meters at best. The geoid grids are thinned from the NGS models and match them to a few centimeters. GEOID2022 here is the static beta model without its small time-dependent part, and NAPGD2022 elevations are shown in international feet, the unit of the modernized system. Not for setting control.';
    drawMap(z,lon,lat);
  }

  let vmode='navd'; try{ if(localStorage.getItem('vmode')==='napgd') vmode='napgd'; }catch(_){}
  let lastV=null;
  function renderVertical(z,lon,lat){
    lastV=[z,lon,lat];
    document.querySelectorAll('.vt button').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.mode===vmode)));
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
    $('hEllLabel').textContent='Ellipsoid height, ITRF2020 (m)';
    $('elevLabel').textContent='NAPGD2022 elevation';
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;vg.append(dt,dd);};
    if(N===null){ add('Geoid height (N)','outside GEOID2022 grid'); vstate=null; }
    else {
      add('Geoid height (N)', fmt(N,3)+' m');
      add('Geoid height (N)', fmt(N/FT.ftUS,3)+' sft');
      const n0=navdN(z,lon,lat);
      if(n0!==null) add('GEOID2022 − '+(z.zone.startsWith('AK_')?'GEOID12B':'GEOID18'), (N-n0>=0?'+':'')+fmt(N-n0,3)+' m');
      add('GEOID2022 − '+(z.zone.startsWith('AK_')?'GEOID12B':'GEOID18'), (N-n0>=0?'+':'')+fmt((N-n0)/FT.ftUS,3)+' sft');
      vstate={N, foot:'ft', model:'GEOID2022'};
    }
    updateElev();
    if(!vstate) $('elevAlt').textContent='Outside the GEOID2022 grid';
  }
  function renderNAVD(z,lon,lat){
    $('vcodes').hidden=false;
    $('hEllLabel').textContent='Ellipsoid height, NAD83(2011) (m)';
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
    const cur = z.n11 || {};
    const foot = cur.ftUS ? 'ftUS' : (cur.ft ? 'ft' : (z.n83.ftUS ? 'ftUS' : 'ft'));
    const model = isAK ? 'GEOID12B' : 'GEOID18';
    $('vinfo').textContent = 'NAVD88, using '+model+' to convert GNSS ellipsoid heights.';
    const rows=[];
    rows.push(['NAVD88 height, '+(foot==='ft'?'Intl ft':'US survey ft'), foot==='ft'?8228:6360, true]);
    rows.push(['NAVD88 height, meters', 5703]);
    (z.cmp||[]).forEach(c=>rows.push([c.h+' grid ('+(c.hu==='m'?'m':c.hu==='ftUS'?'sft':'ift')+') + NAVD88 height', c.code]));
    rows.push(['NAD83(2011) lat/lon + NAVD88', 6349]);
    rows.forEach(([lab,code,rec])=>{
      const tr=document.createElement('tr'); if(rec) tr.className='rec';
      const th=document.createElement('th'); th.textContent=lab; th.scope='row';
      const td=document.createElement('td'); td.className='code';
      const b=document.createElement('button'); b.type='button'; b.className='copy'; b.textContent=code;
      b.setAttribute('aria-label','Copy EPSG '+code); b.addEventListener('click',()=>copy(b,'EPSG:'+code,code));
      td.appendChild(b); tr.append(th,td); tb.appendChild(tr);
    });
    $('vcalc').hidden=false;
    const add=(k,v)=>{const dt=document.createElement('dt');dt.textContent=k;const dd=document.createElement('dd');dd.textContent=v;vg.append(dt,dd);};
    if(N===null){ add('Geoid height (N)','outside '+model+' grid'); vstate=null; }
    else { add('Geoid height (N)', fmt(N,3)+' m'); add('Geoid height (N)', fmt(N/FT.ftUS,3)+' sft'); vstate={N,foot,model}; }
    updateElev();
  }
  const FT = {ftUS:1200/3937, ft:0.3048};
  function updateElev(){
    const main=$('elevMain'), alt=$('elevAlt');
    const h=parseFloat(($('hEll').value||'').replace(',','.'));
    if(!vstate || !isFinite(h)){ main.textContent='–'; alt.textContent = vstate ? 'Enter an ellipsoid height' : ''; return; }
    const H=h-vstate.N, f=FT[vstate.foot];
    main.textContent = fmt(H/f,2)+(vstate.foot==='ft'?' ift':' sft');
    alt.textContent = fmt(H,3)+' m  (H = h − N)';
  }
  $('hEll').addEventListener('input', updateElev);
  document.querySelectorAll('.vt button').forEach(b => b.addEventListener('click', () => {
    vmode=b.dataset.mode; try{ localStorage.setItem('vmode',vmode); }catch(_){}
    if(lastV) renderVertical(...lastV);
    else document.querySelectorAll('.vt button').forEach(x=>x.setAttribute('aria-pressed', String(x.dataset.mode===vmode)));
  }));

  function drawMap(z,lon,lat){
    const svg=$('map'); const W=400,H=220,pad=14;
    const b=z.bbox.slice(); b[0]=Math.min(b[0],lon); b[2]=Math.max(b[2],lon); b[1]=Math.min(b[1],lat); b[3]=Math.max(b[3],lat);
    const k=Math.cos(((b[1]+b[3])/2)*Math.PI/180);
    let gw=(b[2]-b[0])*k, gh=(b[3]-b[1]);
    const s=Math.min((W-2*pad)/gw,(H-2*pad)/gh);
    const ox=(W-gw*s)/2, oy=(H-gh*s)/2;
    const X=x=>ox+(x-b[0])*k*s, Y=y=>oy+(b[3]-y)*s;
    const path=g=>polys(g).map(p=>p.map(r=>'M'+r.map(([x,y])=>X(x).toFixed(1)+' '+Y(y).toFixed(1)).join('L')+'Z').join('')).join('');
    const vb=[b[0]-(W/s/k),b[1]-(H/s),b[2]+(W/s/k),b[3]+(H/s)];
    const others=ZONES.filter(o=>o!==z && o.bbox[0]<vb[2] && o.bbox[2]>vb[0] && o.bbox[1]<vb[3] && o.bbox[3]>vb[1]);
    const cs=getComputedStyle(document.documentElement);
    svg.innerHTML =
      others.map(o=>'<path d="'+path(o.geom)+'" fill="none" stroke="var(--other)" stroke-width="1"/>').join('') +
      '<path d="'+path(z.geom)+'" fill="var(--zone-fill)" stroke="var(--zone)" stroke-width="2" stroke-linejoin="round"/>' +
      '<circle cx="'+X(lon).toFixed(1)+'" cy="'+Y(lat).toFixed(1)+'" r="9" fill="var(--signal)" fill-opacity=".35"/>' +
      '<circle cx="'+X(lon).toFixed(1)+'" cy="'+Y(lat).toFixed(1)+'" r="4.5" fill="var(--signal)" stroke="var(--ink)" stroke-width="1.5"/>';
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
      if(typeof altitude==='number'){ $('hEll').value=altitude.toFixed(2); s+=', height '+(typeof altitudeAccuracy==='number'?'±'+Math.round(altitudeAccuracy)+' m':'accuracy unknown'); }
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
  $('find').addEventListener('click', find);
  $('q').addEventListener('keydown', e => { if(e.key==='Enter'){ e.preventDefault(); find(); } });
})();

if('serviceWorker' in navigator && location.protocol==='https:' && location.hostname!=='localhost'){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
