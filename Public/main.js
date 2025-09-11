// app.js - modern, small client
(() => {
  const HEALTH = '/health';
  const socket = io(); // assumes same-origin socket.io
  const serviceBadge = document.getElementById('serviceBadge');
  const liveCount = document.getElementById('liveCount');
  const fleetList = document.getElementById('fleetList');
  const alerts = document.getElementById('alerts');
  const overlay = document.getElementById('overlayBus');
  const etaInfo = document.getElementById('etaInfo');
  const requestSnapshotBtn = document.getElementById('requestSnapshot');
  const clearAlertsBtn = document.getElementById('clearAlerts');
  const yearEl = document.getElementById('year');

  yearEl && (yearEl.textContent = new Date().getFullYear());

  let buses = {}; // id -> {lat,lng,route,status,...}

  // health check
  async function checkHealth() {
    try {
      const r = await fetch(HEALTH, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      serviceBadge.textContent = 'Online • DB: ' + (j.db || 'ok');
      serviceBadge.style.color = '#9fffb6';
    } catch (e) {
      serviceBadge.textContent = 'Offline';
      serviceBadge.style.color = '#fca5a5';
    }
  }
  checkHealth();
  setInterval(checkHealth, 30_000);

  // render fleet list
  function renderFleet() {
    fleetList.innerHTML = '';
    const entries = Object.values(buses).sort((a,b)=> (b.lastSeen||0)-(a.lastSeen||0));
    liveCount.textContent = entries.length;
    if (entries.length === 0) {
      fleetList.innerHTML = '<li class="muted">No vehicles online</li>';
      return;
    }
    for (const bus of entries) {
      const li = document.createElement('li');
      li.innerHTML = `<div>
                        <div style="font-weight:700">${escapeHtml(bus.name||bus.id)}</div>
                        <div class="muted" style="font-size:.85rem">${escapeHtml(bus.route||'—')}</div>
                      </div>
                      <div style="text-align:right">
                        <div class="muted" style="font-size:.85rem">${bus.speed? (Math.round(bus.speed)+' km/h') : ''}</div>
                        <div style="font-size:.8rem;color:var(--muted)">${timeAgo(bus.lastSeen)}</div>
                      </div>`;
      li.addEventListener('click', ()=> showOverlay(bus));
      fleetList.appendChild(li);
    }
  }

  function showOverlay(bus) {
    overlay.classList.remove('hidden');
    etaInfo.innerHTML = `<strong>${escapeHtml(bus.name||bus.id)}</strong>
      <div class="muted">${escapeHtml(bus.route||'—')}</div>
      <div style="margin-top:8px">Lat: ${bus.lat?.toFixed(5) || '—'}, Lng: ${bus.lng?.toFixed(5) || '—'}</div>
      ${bus.status? `<div style="margin-top:6px">Status: ${escapeHtml(bus.status)}</div>` : ''}`;
  }
  document.getElementById('closeOverlay')?.addEventListener('click', ()=> overlay.classList.add('hidden'));

  // socket listeners: the server must emit events like "vehicle:update" or "alerts"
  socket.on('connect', ()=> {
    console.log('socket connected', socket.id);
  });

  // example: server sends full snapshot
  socket.on('fleet:snapshot', (payload)=> {
    // payload = { buses: { id: {id, name, lat, lng, route, speed, lastSeen, status} } }
    buses = payload.buses || {};
    renderFleet();
  });

  // example: incremental update for one vehicle
  socket.on('vehicle:update', (v)=>{
    buses[v.id] = Object.assign(buses[v.id] || {}, v);
    renderFleet();
  });

  // example alerts
  socket.on('alerts:update', (arr)=>{
    if (!arr || arr.length === 0) {
      alerts.textContent = 'No alerts';
      return;
    }
    alerts.innerHTML = arr.map(a => `<div style="margin-bottom:6px"><strong>${escapeHtml(a.title)}</strong><div class="muted">${escapeHtml(a.msg)}</div></div>`).join('');
  });

  // manual snapshot request (server should handle 'request:snapshot')
  requestSnapshotBtn?.addEventListener('click', ()=> socket.emit('request:snapshot'));

  clearAlertsBtn?.addEventListener('click', ()=> socket.emit('alerts:clear'));

  // small helpers
  function timeAgo(ts){
    if(!ts) return '';
    const s = Math.floor((Date.now() - ts)/1000);
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s/60)+'m';
    if (s < 86400) return Math.floor(s/3600)+'h';
    return Math.floor(s/86400)+'d';
  }

  function escapeHtml(s){
    if(!s) return '';
    return String(s).replace(/[&<>"']/g, c=>({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  }

  // initial request: try to fetch snapshot if server has an endpoint /api/fleet
  (async ()=>{
    try {
      const r = await fetch('/api/fleet', { cache:'no-store' });
      if (r.ok) {
        const j = await r.json();
        buses = j.buses || buses;
        renderFleet();
      }
    } catch(e){}
  })();

})();
