// ─── STATE ─────────────────────────────────────────────────────────────────
let currentUser = null;
let photos = [];
let materialList = []; // [{name, artnr, einheit}]

// Default users – stored in localStorage so Admin can add/change
function defaultUsers() {
  return [
    { username: 'admin',    password: 'admin123',    role: 'admin' },
    { username: 'techniker',password: 'tech123',     role: 'techniker' },
    { username: 'material', password: 'material123', role: 'material' },
  ];
}

function getUsers() {
  const stored = localStorage.getItem('btb_users');
  return stored ? JSON.parse(stored) : defaultUsers();
}
function saveUsers(users) {
  localStorage.setItem('btb_users', JSON.stringify(users));
}

// ─── NC SETTINGS ───────────────────────────────────────────────────────────
function getNCSetting(key, fallback = '') {
  return localStorage.getItem('btb_nc_' + key) || fallback;
}
function setNCSetting(key, val) {
  localStorage.setItem('btb_nc_' + key, val);
}

function getProxy() { return getNCSetting('proxy', ''); }
function getNCUrl() { return getNCSetting('url', ''); }
function getNCUser() { return getNCSetting('user', ''); }
function getNCPass() { return getNCSetting('pass', ''); }
function getNCBase() { return getNCSetting('base', '/Bautagebuch/'); }

// ─── NEXTCLOUD WEBDAV via PROXY ─────────────────────────────────────────────
// The Cloudflare Worker proxy forwards requests to Nextcloud with correct headers.
// This solves the CORS problem — browsers cannot call WebDAV directly.
async function ncRequest(method, path, body = null, binary = false) {
  const proxy = getProxy();
  const ncUrl = getNCUrl();
  const ncUser = getNCUser();
  const ncPass = getNCPass();

  if (!proxy || !ncUrl || !ncUser || !ncPass) {
    throw new Error('Nextcloud-Konfiguration unvollständig. Bitte Einstellungen prüfen.');
  }

  const targetUrl = ncUrl.replace(/\/$/, '') + '/remote.php/dav/files/' + ncUser + path;
  const headers = {
    'X-NC-URL': targetUrl,
    'X-NC-Auth': 'Basic ' + btoa(ncUser + ':' + ncPass),
  };
  if (!binary) headers['Content-Type'] = 'application/xml; charset=utf-8';

  const res = await fetch(proxy, {
    method: method,
    headers,
    body: body,
  });

  if (!res.ok && res.status !== 207 && res.status !== 201 && res.status !== 204) {
    const txt = await res.text().catch(() => '');
    throw new Error(`WebDAV ${method} ${path}: HTTP ${res.status} — ${txt.slice(0,200)}`);
  }
  return res;
}

async function ncMKCOL(path) {
  try { await ncRequest('MKCOL', path); } catch(e) { /* folder may already exist */ }
}

async function ncPUT(path, data) {
  return await ncRequest('PUT', path, data, true);
}

async function ncPROPFIND(path) {
  const body = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:">
  <d:prop><d:displayname/><d:resourcetype/></d:prop>
</d:propfind>`;
  const res = await ncRequest('PROPFIND', path, body);
  const text = await res.text();
  return text;
}

// Parse folder names from PROPFIND XML
function parseFolders(xml, basePath) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const responses = doc.querySelectorAll('response');
  const folders = [];
  responses.forEach(r => {
    const href = r.querySelector('href')?.textContent || '';
    const isCol = r.querySelector('collection') !== null;
    if (!isCol) return;
    // extract folder name from href
    const encoded = href.split('/files/' + getNCUser())[1] || '';
    const decoded = decodeURIComponent(encoded);
    const base = getNCBase().replace(/\/$/, '');
    if (decoded !== base + '/' && decoded !== base && decoded.startsWith(base)) {
      const name = decoded.replace(base + '/', '').replace(/\//g, '');
      if (name) folders.push({ name, path: decoded });
    }
  });
  return folders;
}

// Load project folders from Nextcloud
async function loadProjects() {
  const sel = document.getElementById('f-projekt');
  sel.innerHTML = '<option value="">— Lade Projekte... —</option>';
  try {
    const xml = await ncPROPFIND(getNCBase());
    const folders = parseFolders(xml, getNCBase());
    sel.innerHTML = '<option value="">— Projekt wählen —</option>';
    folders.forEach(f => {
      const o = document.createElement('option');
      o.value = f.path;
      o.textContent = f.name;
      sel.appendChild(o);
    });
    // Auswertung filter
    const fp = document.getElementById('filter-projekt');
    fp.innerHTML = '<option value="">Alle Projekte</option>';
    folders.forEach(f => {
      const o = document.createElement('option');
      o.value = f.path;
      o.textContent = f.name;
      fp.appendChild(o);
    });
    updateNCStatus(true);
  } catch(e) {
    sel.innerHTML = '<option value="">— Fehler beim Laden —</option>';
    updateNCStatus(false);
    toast('Nextcloud: ' + e.message, 'err');
  }
}

// Load material.xlsx from project folder
async function loadMaterial(projectPath) {
  const info = document.getElementById('mat-info');
  const loading = document.getElementById('mat-loading');
  const table = document.getElementById('mat-table');
  const empty = document.getElementById('mat-empty');
  info.style.display = 'none';
  loading.style.display = 'block';
  table.style.display = 'none';
  empty.style.display = 'none';
  materialList = [];

  try {
    const res = await ncRequest('GET', projectPath + '/material.xlsx');
    const buf = await res.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
    // Expect columns: Position Name | Artikelnummer | Einheit
    const tbody = document.getElementById('mat-tbody');
    tbody.innerHTML = '';
    materialList = [];
    // Skip header row
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || !row[0]) continue;
      const item = {
        name: row[0] || '',
        artnr: row[1] || '',
        einheit: row[2] || 'ST',
      };
      materialList.push(item);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${item.name}</td>
        <td style="font-family:var(--mono);color:var(--text2)">${item.artnr}</td>
        <td><span class="unit-badge">${item.einheit}</span></td>
        <td style="text-align:center">
          <input type="number" min="0" step="1" value="0"
            id="mat_${i}" data-idx="${i-1}"
            style="width:80px">
        </td>`;
      tbody.appendChild(tr);
    }
    loading.style.display = 'none';
    if (materialList.length > 0) {
      table.style.display = 'table';
    } else {
      empty.style.display = 'block';
    }
  } catch(e) {
    loading.style.display = 'none';
    empty.style.display = 'block';
  }
}

// ─── UPLOAD ─────────────────────────────────────────────────────────────────
async function uploadToNextcloud() {
  const projekt = document.getElementById('f-projekt').value;
  const datum = document.getElementById('f-datum').value;
  const ort = document.getElementById('f-ort').value;
  const taetigkeit = document.getElementById('f-taetigkeit').value;
  const anmerkung = document.getElementById('f-anmerkung').value;

  if (!projekt) return toast('Bitte ein Projekt wählen', 'err');
  if (!datum) return toast('Bitte Datum angeben', 'err');
  if (!ort) return toast('Bitte Ort angeben', 'err');
  if (!taetigkeit) return toast('Bitte Tätigkeit wählen', 'err');

  // Collect material entries
  const matEntries = [];
  materialList.forEach((item, i) => {
    const inp = document.getElementById('mat_' + (i + 1));
    const val = inp ? parseInt(inp.value) || 0 : 0;
    matEntries.push({ ...item, menge: val });
  });

  const btn = document.getElementById('upload-btn');
  btn.disabled = true;

  showProgress('Vorbereitung...', 0);

  try {
    // Build folder path: /Bautagebuch/Projektname/JJJJ-MM-TT/
    const dayFolder = projekt.replace(/\/$/, '') + '/' + datum + '/';

    // Ensure day folder exists
    await ncMKCOL(dayFolder);
    showProgress('Ordner erstellt...', 10);

    // 1. Build and upload JSON report
    const report = {
      datum, ort, taetigkeit, anmerkung,
      techniker: currentUser.username,
      material: matEntries,
      erstellt: new Date().toISOString(),
    };
    const jsonBlob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    await ncPUT(dayFolder + 'bericht.json', jsonBlob);
    showProgress('Bericht hochgeladen...', 30);

    // 2. Upload photos
    const total = photos.length;
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      const resp = await fetch(p.url);
      const blob = await resp.blob();
      const ext = p.name.split('.').pop() || 'jpg';
      await ncPUT(dayFolder + `foto_${String(i+1).padStart(2,'0')}.${ext}`, blob);
      const pct = 30 + Math.round(((i + 1) / Math.max(total, 1)) * 60);
      showProgress(`Foto ${i+1} von ${total} hochgeladen...`, pct);
    }

    showProgress('Abgeschlossen!', 100);
    setTimeout(() => hideProgress(), 1500);

    toast(`Erfolgreich hochgeladen in: ${dayFolder}`, 'ok');
    clearForm();
  } catch(e) {
    hideProgress();
    toast('Fehler: ' + e.message, 'err');
  }

  btn.disabled = false;
}

function showProgress(lbl, pct) {
  const el = document.getElementById('upload-progress');
  el.style.display = 'flex';
  document.getElementById('progress-lbl').textContent = lbl;
  document.getElementById('progress-fill').style.width = pct + '%';
}
function hideProgress() {
  document.getElementById('upload-progress').style.display = 'none';
}

// ─── MATERIALAUSWERTUNG ─────────────────────────────────────────────────────
// Reads all bericht.json files from Nextcloud and aggregates material
async function loadAuswertung() {
  const filterProjekt = document.getElementById('filter-projekt').value;
  const von = document.getElementById('filter-von').value;
  const bis = document.getElementById('filter-bis').value;

  document.getElementById('auswertung-loading').style.display = 'block';
  document.getElementById('auswertung-table').style.display = 'none';

  try {
    // Get all projects to scan
    const xml = await ncPROPFIND(getNCBase());
    const folders = parseFolders(xml, getNCBase());
    const toScan = filterProjekt ? folders.filter(f => f.path === filterProjekt) : folders;

    const allEntries = [];
    for (const proj of toScan) {
      // Get day folders
      const dayXml = await ncPROPFIND(proj.path + '/').catch(() => '');
      if (!dayXml) continue;
      const dayFolders = parseDayFolders(dayXml, proj.path);
      for (const day of dayFolders) {
        if (von && day < von) continue;
        if (bis && day > bis) continue;
        // Try to read bericht.json
        try {
          const res = await ncRequest('GET', proj.path + '/' + day + '/bericht.json');
          const data = await res.json();
          allEntries.push({ projekt: proj.name, datum: day, ...data });
        } catch(e) { /* no bericht.json */ }
      }
    }

    // Aggregate material
    const aggr = {}; // artnr -> {name, einheit, total}
    allEntries.forEach(e => {
      (e.material || []).forEach(m => {
        if (!m.menge || m.menge === 0) return;
        const key = m.artnr || m.name;
        if (!aggr[key]) aggr[key] = { name: m.name, artnr: m.artnr, einheit: m.einheit, total: 0 };
        aggr[key].total += parseInt(m.menge) || 0;
      });
    });

    const rows = Object.values(aggr).sort((a,b) => b.total - a.total);
    const tbody = document.getElementById('auswertung-tbody');
    tbody.innerHTML = '';

    document.getElementById('stat-eintraege').textContent = allEntries.length;
    document.getElementById('stat-positionen').textContent = rows.length;
    document.getElementById('stat-fehl').textContent = rows.filter(r => r.total > 0).length;

    rows.forEach(r => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${r.name}</td>
        <td style="font-family:var(--mono);color:var(--text2)">${r.artnr}</td>
        <td style="text-align:center;font-family:var(--mono);font-weight:600">${r.total}</td>
        <td><span class="unit-badge">${r.einheit}</span></td>
        <td>${r.total > 0 ? '<span class="fehl-badge">Bedarf vorhanden</span>' : '<span style="color:var(--text2);font-size:11px">–</span>'}</td>`;
      tbody.appendChild(tr);
    });

    document.getElementById('auswertung-loading').style.display = 'none';
    document.getElementById('auswertung-table').style.display = 'table';

    // Store for export
    window._auswertungRows = rows;
    window._auswertungEntries = allEntries;

  } catch(e) {
    document.getElementById('auswertung-loading').textContent = 'Fehler: ' + e.message;
  }
}

function parseDayFolders(xml, basePath) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const responses = doc.querySelectorAll('response');
  const days = [];
  responses.forEach(r => {
    const href = r.querySelector('href')?.textContent || '';
    const isCol = r.querySelector('collection') !== null;
    if (!isCol) return;
    const decoded = decodeURIComponent(href.split('/files/' + getNCUser())[1] || '');
    const base = basePath.replace(/\/$/, '') + '/';
    const rel = decoded.replace(base, '').replace(/\//g, '');
    // Day folders are YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(rel)) days.push(rel);
  });
  return days;
}

function exportFehlmengen() {
  const rows = window._auswertungRows || [];
  const filtered = rows.filter(r => r.total > 0);
  const ws = XLSX.utils.json_to_sheet(filtered.map(r => ({
    'Position': r.name,
    'Artikelnummer': r.artnr,
    'Menge gesamt': r.total,
    'Einheit': r.einheit,
  })));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Fehlmengen');
  XLSX.writeFile(wb, 'Fehlmengen_' + new Date().toISOString().split('T')[0] + '.xlsx');
  toast('Excel-Datei wird heruntergeladen', 'ok');
}

function copyFehlmengen() {
  const rows = window._auswertungRows || [];
  const lines = rows.filter(r => r.total > 0).map(r =>
    `${r.name}\t${r.artnr}\t${r.total}\t${r.einheit}`
  );
  const header = 'Position\tArtikelnummer\tMenge\tEinheit';
  navigator.clipboard.writeText([header, ...lines].join('\n'))
    .then(() => toast('In Zwischenablage kopiert', 'ok'))
    .catch(() => toast('Kopieren fehlgeschlagen', 'err'));
}

// ─── PHOTOS ─────────────────────────────────────────────────────────────────
function handleDrop(e) {
  e.preventDefault();
  document.getElementById('drop-zone').classList.remove('drag');
  addFiles(e.dataTransfer.files);
}
function addFiles(files) {
  const grid = document.getElementById('thumb-grid');
  Array.from(files).slice(0, 10 - photos.length).forEach(file => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const id = Date.now() + Math.random();
    photos.push({ id, url, name: file.name, file });
    const div = document.createElement('div');
    div.className = 'thumb';
    div.id = 'thumb_' + id;
    div.innerHTML = `<img src="${url}" alt="Foto">
      <button class="del-btn" onclick="removePhoto('${id}')"><i class="fas fa-times"></i></button>`;
    grid.appendChild(div);
  });
}
function removePhoto(id) {
  photos = photos.filter(p => p.id != id);
  const el = document.getElementById('thumb_' + id);
  if (el) el.remove();
}

// ─── LOGIN ──────────────────────────────────────────────────────────────────
function doLogin() {
  const user = document.getElementById('login-user').value.trim();
  const pw = document.getElementById('login-pw').value;
  const users = getUsers();
  const found = users.find(u => u.username === user && u.password === pw);
  if (!found) {
    const err = document.getElementById('login-err');
    err.style.display = 'block';
    err.textContent = 'Benutzername oder Passwort falsch.';
    return;
  }
  currentUser = found;
  startApp();
}

document.getElementById('login-pw').addEventListener('keydown', e => {
  if (e.key === 'Enter') doLogin();
});

function startApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('user-name').textContent = currentUser.username;
  document.getElementById('user-avatar').textContent = currentUser.username[0].toUpperCase();

  // Role-based nav
  if (currentUser.role === 'material' || currentUser.role === 'admin') {
    document.getElementById('nav-auswertung').style.display = '';
  }
  if (currentUser.role === 'admin') {
    document.getElementById('nav-settings').style.display = '';
    document.getElementById('admin-user-card').style.display = 'block';
    renderUserTable();
  }

  // Set today's date
  document.getElementById('f-datum').value = todayISO();

  // Load NC settings into fields
  document.getElementById('nc-url').value = getNCUrl();
  document.getElementById('nc-username').value = getNCUser();
  document.getElementById('nc-apppassword').value = getNCPass();
  document.getElementById('nc-basepath').value = getNCBase();
  document.getElementById('proxy-url').value = getProxy();

  // Load projects if NC is configured
  if (getNCUrl() && getNCUser() && getNCPass() && getProxy()) {
    loadProjects();
  } else {
    updateNCStatus(false);
    document.getElementById('f-projekt').innerHTML = '<option value="">— Nextcloud nicht konfiguriert —</option>';
  }

  // React to project selection
  document.getElementById('f-projekt').addEventListener('change', function() {
    if (this.value) loadMaterial(this.value);
    else {
      document.getElementById('mat-info').style.display = 'block';
      document.getElementById('mat-table').style.display = 'none';
      document.getElementById('mat-empty').style.display = 'none';
    }
  });
}

function doLogout() {
  currentUser = null;
  photos = [];
  materialList = [];
  document.getElementById('app').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('login-user').value = '';
  document.getElementById('login-pw').value = '';
  document.getElementById('login-err').style.display = 'none';
}

// ─── SETTINGS ───────────────────────────────────────────────────────────────
function saveNCSettings() {
  setNCSetting('url', document.getElementById('nc-url').value.replace(/\/$/, ''));
  setNCSetting('user', document.getElementById('nc-username').value);
  setNCSetting('pass', document.getElementById('nc-apppassword').value);
  setNCSetting('base', document.getElementById('nc-basepath').value);
  setNCSetting('proxy', document.getElementById('proxy-url').value.replace(/\/$/, ''));
  toast('Einstellungen gespeichert', 'ok');
  loadProjects();
}

async function testNC() {
  saveNCSettings();
  try {
    await loadProjects();
    toast('Verbindung erfolgreich!', 'ok');
  } catch(e) {
    toast('Verbindungsfehler: ' + e.message, 'err');
  }
}

// ─── USERS ──────────────────────────────────────────────────────────────────
function renderUserTable() {
  const tbody = document.getElementById('user-tbody');
  tbody.innerHTML = '';
  getUsers().forEach((u, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${u.username}</strong></td>
      <td><span class="unit-badge">${u.role}</span></td>
      <td style="font-family:var(--mono);color:var(--text2)">••••••••</td>
      <td><button class="btn danger small" onclick="deleteUser(${i})"><i class="fas fa-trash"></i></button></td>`;
    tbody.appendChild(tr);
  });
}

function openAddUser() {
  document.getElementById('modal-user').classList.add('open');
}
function closeModal() {
  document.getElementById('modal-user').classList.remove('open');
}
function addUser() {
  const username = document.getElementById('new-user').value.trim();
  const password = document.getElementById('new-pw').value;
  const role = document.getElementById('new-role').value;
  if (!username || !password) return toast('Bitte alle Felder ausfüllen', 'err');
  const users = getUsers();
  if (users.find(u => u.username === username)) return toast('Benutzername bereits vorhanden', 'err');
  users.push({ username, password, role });
  saveUsers(users);
  renderUserTable();
  closeModal();
  toast('Benutzer erstellt', 'ok');
}
function deleteUser(idx) {
  const users = getUsers();
  if (users[idx].username === currentUser.username) return toast('Eigenen Account nicht löschbar', 'err');
  users.splice(idx, 1);
  saveUsers(users);
  renderUserTable();
  toast('Benutzer gelöscht', 'ok');
}

// ─── UI HELPERS ─────────────────────────────────────────────────────────────
function showSection(id, btn) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.getElementById('sec-' + id).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (id === 'auswertung') loadAuswertung();
}

function updateNCStatus(ok) {
  const dot = document.getElementById('nc-dot');
  const lbl = document.getElementById('nc-label');
  dot.className = 'nc-dot ' + (ok ? 'ok' : 'err');
  lbl.textContent = ok ? 'Nextcloud ✓' : 'Nextcloud ✗';
}

function clearForm() {
  document.getElementById('f-datum').value = todayISO();
  document.getElementById('f-ort').value = '';
  document.getElementById('f-anmerkung').value = '';
  document.getElementById('f-taetigkeit').value = '';
  document.getElementById('f-projekt').value = '';
  document.getElementById('mat-info').style.display = 'block';
  document.getElementById('mat-table').style.display = 'none';
  document.getElementById('mat-tbody').innerHTML = '';
  document.getElementById('thumb-grid').innerHTML = '';
  photos = [];
  materialList = [];
}

function todayISO() {
  return new Date().toLocaleDateString('sv-SE');
}

let toastTimer;
function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  const icon = el.querySelector('i');
  el.className = type;
  icon.className = type === 'ok' ? 'fas fa-check-circle' : 'fas fa-exclamation-circle';
  el.style.color = type === 'ok' ? 'var(--accent)' : 'var(--danger)';
  document.getElementById('toast-msg').textContent = msg;
  el.style.display = 'flex';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.style.display = 'none', 4000);
}
