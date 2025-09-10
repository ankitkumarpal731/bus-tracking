// app.js - simple client connecting to server routes + socket.io
(() => {
  const SOCKET_URL = location.origin; // same origin -> server serves socket.io
  const HEALTH = '/health';
  const EXAMPLE_API = '/api/example';

  const serviceBadge = document.getElementById('serviceBadge');
  const liveCount = document.getElementById('liveCount');
  const fleetList = document.getElementById('fleetList');
  const alerts = document.getElementById('alerts');
  const overlayBus = document.getElementById('overlayBus');
  const etaInfo = document.getElementById('etaInfo');
  const requestSnapshotBtn = document.getElementById('requestSnapshot');
  const clearAlertsBtn = document.getElementById('clearAlerts');

  let state = { buses: {} };

  // fetch health
  async function checkHealth() {
    try {
      const r = await fetch(HEALTH, { cache:'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      serviceBadge.textContent = 'Online • DB: ' + (j.db || 'unknown');
      serviceBadge.style.color = '#9fffb6';
    } catch (e) {
      serviceBadge.textContent = 'Offline';
      serviceBadge.style.color = '#fca5a5';
    }
  }

  // socket.io
  const socket = io(SOCKET_URL, { transports:['websocket'] });
  socket.on('connect', () => {
    addAlert({type:'info', message:'Socket connected'});
    socket.emit('join_fleet', 'fleet_all');
    socket.emit('request_snapshot');
  });

  socket.on('disconnect', () => addAlert({type:'warn', message:'Socket disconnected'}));
  socket.on('fleet', (fleet) => Array.isArray(fleet) && fleet.forEach(processLocation));
  socket.on('location', (loc) => processLocation(loc));
  socket.on('alert', (a) => addAlert(a));

  function processLocation(loc) {
    if (!loc || !loc.busId) return;
    state.buses[loc.busId] = {
      id: loc.busId,
      lat: loc.latitude,
      lon: loc.longitude,
      occupancy: loc.occupancy,
      capacity: loc.capacity,
      updatedAt: loc.updatedAt || new Date().toISOString()
    };
    renderFleet();
  }

  function renderFleet() {
    fleetList.innerHTML = '';
    const ids = Object.keys(state.buses).sort();
    liveCount.textContent = ids.length;
    ids.forEach(id => {
      const b = state.buses[id];
      const template = document.getElementById('bus-item').content.cloneNode(true);
      const root = template.querySelector('.bus');
      template.querySelector('.id').textContent = id;
      template.querySelector('.muted').textContent = `${b.occupancy ?? '-'} / ${b.capacity ?? '-'}`;
      template.querySelector('.view').addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectBus(id);
      });
      root.addEventListener('click', () => selectBus(id));
      fleetList.appendChild(template);
    });
  }

  function selectBus(id) {
    overlayBus.textContent = id;
    const b = state.buses[id];
    if (!b) return;
    etaInfo.textContent = `Lat: ${b.lat?.toFixed(5)} Lon: ${b.lon?.toFixed(5)} • Occupancy: ${b.occupancy ?? '-'} / ${b.capacity ?? '-'}`;
    addAlert({ type:'info', message:`Selected ${id}` });
  }

  // alerts UI
  function addAlert(a) {
    const el = document.createElement('div');
    el.className = 'alert';
    const type = (a.type||'alert').toUpperCase();
    el.innerHTML = `<strong>${type}</strong> — ${a.message || JSON.stringify(a.payload||a)}`;
    alerts.prepend(el);
  }

  // manual controls
  requestSnapshotBtn.addEventListener('click', () => socket.emit('request_snapshot'));
  clearAlertsBtn.addEventListener('click', () => { alerts.innerHTML = ''; });

  // initial load
  checkHealth();
  setInterval(checkHealth, 30_000);
})();
