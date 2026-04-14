const API = '/api';
const MUNICIPIOS = ['Alto Alegre','Amajari','Boa Vista','Bonfim','Cantá','Caracaraí','Caroebe','Iracema','Mucajaí','Normandia','Pacaraima','Rorainópolis','São João da Baliza','São Luiz','Uiramutã'];
const BAIRROS_BOA_VISTA = ['13 de Setembro','31 de Março','Aeroporto','Alvorada','Aparecida','Asa Branca','Buritis','Caimbé','Cambará','Canarinho','Caçari','Caranã','Centenário','Cidade Satélite','Cinturão Verde','Doutor Silvio Botelho','Equatorial','Jardim Caranã','Jardim Equatorial','Liberdade','Mecejana','Murilo Teixeira','Nova Canaã','Operário','Paraviana','Pintolândia','Pricumã','Raiar do Sol','Santa Cecília','São Bento','São Francisco','São Pedro','São Vicente','Senador Hélio Campos','Tancredo Neves','União','Jóquei Clube'];

const state = {
  token: localStorage.getItem('cbp_token') || '',
  user: null,
  dashboard: null,
  tab: 'painel',
  editingCadastro: null,
  editingLeader: null,
  map: null,
  markers: [],
  notice: null,
};

function setNotice(type, text) {
  state.notice = { type, text };
  render();
  if (text) setTimeout(() => { if (state.notice?.text === text) { state.notice = null; render(); } }, 3500);
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(`${API}/${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || 'Erro');
  return data;
}

async function login(ev) {
  ev.preventDefault();
  const form = new FormData(ev.target);
  try {
    const data = await api('login', { method: 'POST', body: JSON.stringify({ login: form.get('login'), password: form.get('password') }) });
    state.token = data.token;
    localStorage.setItem('cbp_token', state.token);
    await loadDashboard();
  } catch (err) {
    setNotice('error', err.message);
  }
}

async function logout() {
  try { await api('logout', { method: 'POST' }); } catch {}
  state.token = '';
  state.user = null;
  state.dashboard = null;
  localStorage.removeItem('cbp_token');
  render();
}

async function loadDashboard() {
  try {
    const data = await api('dashboard');
    state.user = data.user;
    state.dashboard = data;
    render();
    requestAnimationFrame(initMap);
  } catch (err) {
    state.token = '';
    localStorage.removeItem('cbp_token');
    state.user = null;
    state.dashboard = null;
    render();
  }
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR');
}

function leaderById(id) {
  return (state.dashboard?.leaders || []).find((l) => l.id === id);
}

function cadastroAddress(c) {
  return `${c.rua}${c.number ? ', ' + c.number : ''} - ${c.bairro}, ${c.municipio}`;
}

function googleMapsUrl(c) {
  if (c.lat && c.lng) return `https://www.google.com/maps?q=${c.lat},${c.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cadastroAddress(c))}`;
}

function appHtml() {
  if (!state.token || !state.user || !state.dashboard) return loginHtml();
  const { stats, ranking, leaders = [], cadastros = [] } = state.dashboard;
  const myRank = ranking.findIndex((r) => r.id === state.user.id) + 1;

  return `
    <div class="container">
      <div class="header">
        <div>
          <div class="brand">CENTRAL B. PEREIRA</div>
          <div class="subtitle">Sistema profissional de liderança e cadastros</div>
        </div>
        <div class="toolbar no-print">
          <span class="badge">${state.user.role === 'admin' ? 'Administrador' : 'Líder'}: ${escapeHtml(state.user.name)}</span>
          <button class="btn secondary" onclick="logout()">Sair</button>
        </div>
      </div>

      ${state.notice ? `<div class="notice ${state.notice.type}">${escapeHtml(state.notice.text)}</div>` : ''}

      <div class="grid grid-4">
        <div class="card stat"><h3>Total de cadastros</h3><strong>${stats.totalCadastros}</strong></div>
        <div class="card stat"><h3>Total de líderes</h3><strong>${stats.totalLeaders}</strong></div>
        <div class="card stat"><h3>Seu perfil</h3><strong>${state.user.role === 'admin' ? 'ADMIN' : 'LÍDER'}</strong></div>
        <div class="card stat"><h3>${state.user.role === 'admin' ? 'Melhor líder' : 'Sua posição'}</h3><strong>${state.user.role === 'admin' ? (ranking[0] ? escapeHtml(ranking[0].name) : '-') : (myRank || '-')}</strong></div>
      </div>

      <div class="tabs no-print">
        ${tabButton('painel','Painel')}
        ${tabButton('cadastros','Cadastros')}
        ${state.user.role === 'admin' ? tabButton('lideres','Líderes') : ''}
        ${tabButton('mapa','Mapa Roraima')}
        ${tabButton('relatorios','Relatórios PDF')}
        ${state.user.role === 'admin' ? tabButton('config','Configurações') : ''}
      </div>

      <div class="grid grid-3 ${state.tab === 'painel' ? '' : 'hidden'}">
        <div class="card pad">
          <div class="section-title">Ranking de melhores líderes</div>
          ${ranking.length ? `<table class="table"><thead><tr><th>Posição</th><th>Nome</th><th>Cadastros</th></tr></thead><tbody>${ranking.map((r,i)=>`<tr><td>${i+1}º</td><td>${escapeHtml(r.name)}</td><td>${r.total}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Nenhum líder cadastrado ainda.</div>'}
        </div>
        <div class="card pad">
          <div class="section-title">Resumo</div>
          <div class="list">
            <div class="item"><h4>${cadastros.length}</h4><div class="muted">Cadastros visíveis no seu painel</div></div>
            <div class="item"><h4>${leaders.length}</h4><div class="muted">Líderes ativos</div></div>
            <div class="item"><h4>${cadastros.filter(c=>c.lat&&c.lng).length}</h4><div class="muted">Com localização GPS</div></div>
          </div>
        </div>
        <div class="card pad">
          <div class="section-title">Suporte</div>
          <div class="item">
            <div><strong>Luccas Desenvolvedor de Sistemas</strong></div>
            <div class="muted">95 99166-9204</div>
          </div>
        </div>
      </div>

      <div class="grid grid-2 ${state.tab === 'cadastros' ? '' : 'hidden'}">
        <div class="card pad no-print">${cadastroFormHtml()}</div>
        <div class="card pad">
          <div class="section-title">Lista de cadastros</div>
          <div class="list">${cadastros.map(cadastroItemHtml).join('') || '<div class="muted">Nenhum cadastro ainda.</div>'}</div>
        </div>
      </div>

      <div class="grid grid-2 ${state.tab === 'lideres' ? '' : 'hidden'}">
        <div class="card pad no-print">${state.user.role === 'admin' ? leaderFormHtml() : ''}</div>
        <div class="card pad">
          <div class="section-title">Líderes cadastrados</div>
          ${leaders.length ? `<table class="table"><thead><tr><th>Nome</th><th>Login</th><th>Criado em</th><th class="no-print">Ações</th></tr></thead><tbody>${leaders.map(leaderRowHtml).join('')}</tbody></table>` : '<div class="muted">Nenhum líder cadastrado ainda.</div>'}
        </div>
      </div>

      <div class="card pad ${state.tab === 'mapa' ? '' : 'hidden'}">
        <div class="section-title">Mapa de Roraima</div>
        <div id="map"></div>
      </div>

      <div class="card pad ${state.tab === 'relatorios' ? '' : 'hidden'}">
        <div class="section-title">Relatórios PDF por líder</div>
        ${state.user.role === 'admin'
          ? (leaders.length ? `<div class="toolbar no-print">${leaders.map(l=>`<button class="btn secondary" onclick="generatePdf('${l.id}')">Gerar PDF - ${escapeHtml(l.name)}</button>`).join('')}</div>` : '<div class="muted">Cadastre líderes para gerar relatórios.</div>')
          : '<div class="toolbar no-print"><button class="btn secondary" onclick="generatePdf()">Gerar meu PDF</button></div>'}
        <p class="muted small">O relatório traz todos os cadastros do líder, em padrão profissional no tema do sistema.</p>
      </div>

      <div class="card pad ${state.tab === 'config' ? '' : 'hidden'}">
        <div class="section-title">Configurações do sistema</div>
        <div class="muted">Tema verde escuro ativo. Sem dados de exemplo. Sistema iniciado limpo para seus líderes reais.</div>
      </div>

      <div class="footer">CENTRAL B. PEREIRA • Ambiente pronto para começar os cadastros</div>
    </div>
  `;
}

function tabButton(key, label) {
  return `<button class="tab ${state.tab === key ? 'active' : ''}" onclick="setTab('${key}')">${label}</button>`;
}

function loginHtml() {
  return `
    <div class="login-wrap">
      <div class="card pad login-card">
        <div class="brand">CENTRAL B. PEREIRA</div>
        <div class="subtitle">Acesso protegido</div>
        ${state.notice ? `<div class="notice ${state.notice.type}">${escapeHtml(state.notice.text)}</div>` : ''}
        <form onsubmit="login(event)" class="grid" style="margin-top:16px">
          <div><label>Login</label><input name="login" autocomplete="username" required /></div>
          <div><label>Senha</label><input name="password" type="password" autocomplete="current-password" required /></div>
          <button class="btn" type="submit">Entrar</button>
        </form>
        <div class="footer">Suporte: Luccas Desenvolvedor de Sistemas • 95 99166-9204</div>
      </div>
    </div>
  `;
}

function cadastroFormHtml() {
  const c = state.editingCadastro || {};
  return `
    <div class="section-title">${state.editingCadastro ? 'Editar cadastro' : 'Novo cadastro'}</div>
    <form class="grid" onsubmit="saveCadastro(event)">
      <input type="hidden" name="id" value="${c.id || ''}" />
      <div><label>Nome completo</label><input name="name" value="${escapeAttr(c.name || '')}" required /></div>
      <div><label>Telefone</label><input name="phone" value="${escapeAttr(c.phone || '')}" required /></div>
      <div><label>Município</label><select name="municipio" required>${MUNICIPIOS.map(m=>`<option ${c.municipio===m?'selected':''}>${m}</option>`).join('')}</select></div>
      <div><label>Bairro</label><input name="bairro" list="bairros" value="${escapeAttr(c.bairro || '')}" required /></div>
      <datalist id="bairros">${BAIRROS_BOA_VISTA.map(b=>`<option value="${escapeAttr(b)}"></option>`).join('')}</datalist>
      <div><label>Rua</label><input name="rua" value="${escapeAttr(c.rua || '')}" required /></div>
      <div><label>Número</label><input name="number" value="${escapeAttr(c.number || '')}" /></div>
      <div><label>Observação</label><textarea name="observacao">${escapeHtml(c.observacao || '')}</textarea></div>
      <div class="grid grid-2">
        <div><label>Latitude</label><input name="lat" value="${c.lat ?? ''}" /></div>
        <div><label>Longitude</label><input name="lng" value="${c.lng ?? ''}" /></div>
      </div>
      <div class="toolbar">
        <button class="btn" type="submit">${state.editingCadastro ? 'Salvar alterações' : 'Cadastrar pessoa'}</button>
        <button class="btn secondary" type="button" onclick="fillGps(this.form)">Capturar GPS</button>
        ${state.editingCadastro ? '<button class="btn ghost" type="button" onclick="cancelCadastroEdit()">Cancelar</button>' : ''}
      </div>
    </form>
  `;
}

function leaderFormHtml() {
  const l = state.editingLeader || {};
  return `
    <div class="section-title">${state.editingLeader ? 'Editar líder' : 'Novo líder'}</div>
    <form class="grid" onsubmit="saveLeader(event)">
      <input type="hidden" name="id" value="${l.id || ''}" />
      <div><label>Nome do líder</label><input name="name" value="${escapeAttr(l.name || '')}" required /></div>
      <div><label>Login</label><input name="login" value="${escapeAttr(l.login || '')}" required /></div>
      <div><label>Senha ${state.editingLeader ? '(deixe vazio para manter)' : ''}</label><input name="password" type="password" ${state.editingLeader ? '' : 'required'} /></div>
      ${state.editingLeader ? `<div><label>Status</label><select name="active"><option value="true" ${l.active !== false ? 'selected' : ''}>Ativo</option><option value="false" ${l.active === false ? 'selected' : ''}>Inativo</option></select></div>` : ''}
      <div class="toolbar">
        <button class="btn" type="submit">${state.editingLeader ? 'Salvar líder' : 'Cadastrar líder'}</button>
        ${state.editingLeader ? '<button class="btn ghost" type="button" onclick="cancelLeaderEdit()">Cancelar</button>' : ''}
      </div>
    </form>
  `;
}

function cadastroItemHtml(c) {
  return `
    <div class="item">
      <h4>${escapeHtml(c.name)}</h4>
      <div class="meta">
        <div>📍 ${escapeHtml(c.municipio)} – ${escapeHtml(c.bairro)}</div>
        <div>📞 ${escapeHtml(c.phone)}</div>
        <div>🏠 ${escapeHtml(cadastroAddress(c))}</div>
        <div>📝 ${escapeHtml(c.observacao || 'Sem observação')}</div>
        <div>👤 Responsável: ${escapeHtml(c.leaderName)}</div>
      </div>
      <div class="toolbar no-print" style="margin-top:10px;">
        <button class="btn secondary" onclick="editCadastro('${c.id}')">Editar</button>
        <a class="btn ghost" href="${googleMapsUrl(c)}" target="_blank" rel="noopener">Abrir no Google Maps</a>
        <a class="btn ghost" href="tel:${c.phone.replace(/\D/g,'')}">Ligar</a>
        ${state.user.role === 'admin' ? `<button class="btn danger" onclick="deleteCadastro('${c.id}')">Excluir</button>` : ''}
      </div>
    </div>
  `;
}

function leaderRowHtml(l) {
  return `<tr>
    <td>${escapeHtml(l.name)}</td>
    <td>${escapeHtml(l.login)}</td>
    <td>${formatDate(l.createdAt)}</td>
    <td class="no-print">
      <div class="toolbar">
        <button class="btn secondary" onclick="editLeader('${l.id}')">Editar</button>
        <button class="btn danger" onclick="deleteLeader('${l.id}')">Excluir</button>
      </div>
    </td>
  </tr>`;
}

async function saveCadastro(ev) {
  ev.preventDefault();
  const form = new FormData(ev.target);
  const payload = Object.fromEntries(form.entries());
  try {
    if (payload.id) {
      await api(`cadastros/${payload.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      setNotice('success', 'Cadastro atualizado com sucesso');
    } else {
      delete payload.id;
      await api('cadastros', { method: 'POST', body: JSON.stringify(payload) });
      ev.target.reset();
      setNotice('success', 'Cadastro realizado com sucesso');
    }
    state.editingCadastro = null;
    await loadDashboard();
    state.tab = 'cadastros';
  } catch (err) {
    setNotice('error', err.message);
  }
}

async function saveLeader(ev) {
  ev.preventDefault();
  const form = new FormData(ev.target);
  const payload = Object.fromEntries(form.entries());
  if ('active' in payload) payload.active = payload.active === 'true';
  try {
    if (payload.id) {
      const id = payload.id;
      delete payload.id;
      if (!payload.password) delete payload.password;
      await api(`leaders/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      setNotice('success', 'Líder atualizado com sucesso');
    } else {
      delete payload.id;
      await api('leaders', { method: 'POST', body: JSON.stringify(payload) });
      ev.target.reset();
      setNotice('success', 'Líder cadastrado com sucesso');
    }
    state.editingLeader = null;
    await loadDashboard();
    state.tab = 'lideres';
  } catch (err) {
    setNotice('error', err.message);
  }
}

function editCadastro(id) {
  state.editingCadastro = state.dashboard.cadastros.find((c) => c.id === id) || null;
  state.tab = 'cadastros';
  render();
}

function cancelCadastroEdit() {
  state.editingCadastro = null;
  render();
}

function editLeader(id) {
  state.editingLeader = state.dashboard.leaders.find((l) => l.id === id) || null;
  state.tab = 'lideres';
  render();
}

function cancelLeaderEdit() {
  state.editingLeader = null;
  render();
}

async function deleteCadastro(id) {
  if (!confirm('Tem certeza que deseja excluir este cadastro?')) return;
  try {
    await api(`cadastros/${id}`, { method: 'DELETE' });
    setNotice('success', 'Cadastro excluído com sucesso');
    await loadDashboard();
  } catch (err) {
    setNotice('error', err.message);
  }
}

async function deleteLeader(id) {
  if (!confirm('Tem certeza que deseja excluir este líder?')) return;
  try {
    await api(`leaders/${id}`, { method: 'DELETE' });
    setNotice('success', 'Líder excluído com sucesso');
    await loadDashboard();
  } catch (err) {
    setNotice('error', err.message);
  }
}

function setTab(tab) {
  state.tab = tab;
  render();
  if (tab === 'mapa') requestAnimationFrame(initMap);
}

async function fillGps(form) {
  if (!navigator.geolocation) return setNotice('error', 'Geolocalização não suportada neste aparelho');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      form.querySelector('[name="lat"]').value = pos.coords.latitude.toFixed(7);
      form.querySelector('[name="lng"]').value = pos.coords.longitude.toFixed(7);
      setNotice('success', 'Localização capturada com sucesso');
    },
    () => setNotice('error', 'Não foi possível obter a localização'),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function initMap() {
  if (state.tab !== 'mapa') return;
  const el = document.getElementById('map');
  if (!el || !window.L) return;
  if (!state.map) {
    state.map = L.map('map').setView([2.8235, -60.6758], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(state.map);
  }
  state.markers.forEach((m) => m.remove());
  state.markers = [];
  const points = state.dashboard.cadastros.filter((c) => c.lat && c.lng);
  points.forEach((c) => {
    const marker = L.marker([c.lat, c.lng]).addTo(state.map);
    marker.bindPopup(`<strong>${escapeHtml(c.name)}</strong><br>${escapeHtml(c.phone)}<br>${escapeHtml(cadastroAddress(c))}<br>Responsável: ${escapeHtml(c.leaderName)}`);
    state.markers.push(marker);
  });
}

function generatePdf(leaderId) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const all = state.dashboard.cadastros;
  let selectedLeader = state.user;
  let rows = all;

  if (state.user.role === 'admin' && leaderId) {
    selectedLeader = leaderById(leaderId) || { name: 'Líder' };
    rows = all.filter((c) => c.leaderId === leaderId);
  }
  if (state.user.role !== 'admin') rows = all.filter((c) => c.leaderId === state.user.id);

  doc.setFillColor(6, 42, 29);
  doc.rect(0, 0, 595, 842, 'F');
  doc.setTextColor(231, 255, 242);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('CENTRAL B. PEREIRA', 40, 50);
  doc.setFontSize(13);
  doc.text(`Relatório de cadastros - ${selectedLeader.name}`, 40, 75);
  doc.setFont('helvetica', 'normal');
  doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, 40, 95);
  doc.text(`Total de cadastrados: ${rows.length}`, 40, 113);

  let y = 145;
  rows.forEach((c, index) => {
    if (y > 760) {
      doc.addPage();
      doc.setFillColor(6, 42, 29);
      doc.rect(0, 0, 595, 842, 'F');
      doc.setTextColor(231, 255, 242);
      y = 50;
    }
    doc.setDrawColor(30, 102, 75);
    doc.roundedRect(40, y, 515, 82, 8, 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`${index + 1}. ${c.name}`, 52, y + 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Telefone: ${c.phone}`, 52, y + 35);
    doc.text(`Município/Bairro: ${c.municipio} - ${c.bairro}`, 52, y + 49);
    doc.text(`Endereço: ${cadastroAddress(c)}`, 52, y + 63, { maxWidth: 490 });
    doc.text(`Observação: ${c.observacao || 'Sem observação'}`, 52, y + 77, { maxWidth: 490 });
    y += 94;
  });

  const clean = selectedLeader.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  doc.save(`relatorio-${clean || 'lider'}.pdf`);
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
}
function escapeAttr(text) { return escapeHtml(text).replace(/'/g, '&#39;'); }

function render() {
  document.getElementById('app').innerHTML = appHtml();
}

window.login = login;
window.logout = logout;
window.setTab = setTab;
window.saveCadastro = saveCadastro;
window.editCadastro = editCadastro;
window.cancelCadastroEdit = cancelCadastroEdit;
window.fillGps = fillGps;
window.saveLeader = saveLeader;
window.editLeader = editLeader;
window.cancelLeaderEdit = cancelLeaderEdit;
window.deleteCadastro = deleteCadastro;
window.deleteLeader = deleteLeader;
window.generatePdf = generatePdf;

render();
if (state.token) loadDashboard();
