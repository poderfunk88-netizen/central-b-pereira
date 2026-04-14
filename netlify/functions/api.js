const crypto = require('crypto');
const { getStore } = require('@netlify/blobs');

const ADMIN_LOGIN = 'B. pereira';
const ADMIN_PASSWORD = '160402';
const ADMIN_NAME = 'B. Pereira';

const json = (statusCode, body) => ({
  statusCode,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  },
  body: JSON.stringify(body),
});

const bad = (msg, statusCode = 400) => json(statusCode, { ok: false, error: msg });

const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const id = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const now = () => new Date().toISOString();

function parseBody(event) {
  if (!event.body) return {};
  try {
    return JSON.parse(event.body);
  } catch {
    return {};
  }
}

async function getDb() {
  return {
    users: getStore('users'),
    sessions: getStore('sessions'),
    cadastros: getStore('cadastros'),
    meta: getStore('meta'),
  };
}

async function ensureBootstrap(db) {
  const existing = await db.users.get('admin', { type: 'json' });
  if (existing) return existing;

  const admin = {
    id: 'admin',
    role: 'admin',
    name: ADMIN_NAME,
    login: ADMIN_LOGIN,
    passwordHash: hash(ADMIN_PASSWORD),
    active: true,
    createdAt: now(),
  };
  await db.users.setJSON('admin', admin);
  return admin;
}

async function listUsers(db) {
  const { blobs } = await db.users.list();
  const items = [];
  for (const blob of blobs) {
    const user = await db.users.get(blob.key, { type: 'json' });
    if (user) items.push(user);
  }
  return items.sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
}

async function listCadastros(db) {
  const { blobs } = await db.cadastros.list();
  const items = [];
  for (const blob of blobs) {
    const cadastro = await db.cadastros.get(blob.key, { type: 'json' });
    if (cadastro) items.push(cadastro);
  }
  return items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function getCurrentUser(db, event) {
  const auth = event.headers.authorization || event.headers.Authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  const session = await db.sessions.get(token, { type: 'json' });
  if (!session) return null;
  const user = await db.users.get(session.userId, { type: 'json' });
  if (!user || !user.active) return null;
  return user;
}

function requireFields(obj, fields) {
  for (const field of fields) {
    if (!obj[field] || !String(obj[field]).trim()) return field;
  }
  return null;
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function normalizeText(text) {
  return String(text || '').trim().toLowerCase();
}

function cadastroView(cadastro, usersMap) {
  const user = usersMap.get(cadastro.leaderId);
  return {
    ...cadastro,
    leaderName: user?.name || cadastro.leaderName || 'Não informado',
  };
}

exports.handler = async (event) => {
  const db = await getDb();
  await ensureBootstrap(db);

  const path = (event.path || '').replace(/^.*\/api\/?/, '').replace(/^\/?/, '');
  const method = event.httpMethod || 'GET';
  const body = parseBody(event);
  const currentUser = await getCurrentUser(db, event);

  try {
    if (path === 'health') return json(200, { ok: true, status: 'online' });

    if (path === 'login' && method === 'POST') {
      const login = String(body.login || '');
      const password = String(body.password || '');
      const users = await listUsers(db);
      const user = users.find((u) => u.login === login && u.passwordHash === hash(password) && u.active);
      if (!user) return bad('Login ou senha inválidos', 401);
      const token = crypto.randomBytes(24).toString('hex');
      await db.sessions.setJSON(token, { userId: user.id, createdAt: now() });
      return json(200, { ok: true, token, user: { id: user.id, role: user.role, name: user.name, login: user.login } });
    }

    if (path === 'me' && method === 'GET') {
      if (!currentUser) return bad('Sessão inválida', 401);
      return json(200, { ok: true, user: { id: currentUser.id, role: currentUser.role, name: currentUser.name, login: currentUser.login } });
    }

    if (path === 'logout' && method === 'POST') {
      const auth = event.headers.authorization || event.headers.Authorization || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
      if (token) await db.sessions.delete(token);
      return json(200, { ok: true });
    }

    if (!currentUser) return bad('Faça login para continuar', 401);

    if (path === 'dashboard' && method === 'GET') {
      const users = await listUsers(db);
      const leaders = users.filter((u) => u.role === 'leader');
      const usersMap = new Map(users.map((u) => [u.id, u]));
      const cadastros = await listCadastros(db);
      const filteredCadastros = currentUser.role === 'admin'
        ? cadastros
        : cadastros.filter((c) => c.leaderId === currentUser.id);

      const ranking = leaders
        .map((leader) => ({
          id: leader.id,
          name: leader.name,
          login: leader.login,
          total: cadastros.filter((c) => c.leaderId === leader.id).length,
        }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));

      return json(200, {
        ok: true,
        user: { id: currentUser.id, role: currentUser.role, name: currentUser.name, login: currentUser.login },
        leaders: currentUser.role === 'admin'
          ? leaders.map((l) => ({ id: l.id, name: l.name, login: l.login, active: l.active, createdAt: l.createdAt }))
          : [],
        cadastros: filteredCadastros.map((c) => cadastroView(c, usersMap)),
        ranking,
        stats: {
          totalCadastros: filteredCadastros.length,
          totalLeaders: leaders.length,
        },
      });
    }

    if (path === 'leaders' && method === 'POST') {
      if (currentUser.role !== 'admin') return bad('Apenas o administrador pode cadastrar líderes', 403);
      const missing = requireFields(body, ['name', 'login', 'password']);
      if (missing) return bad(`Campo obrigatório: ${missing}`);
      const users = await listUsers(db);
      if (users.some((u) => u.login === body.login)) return bad('Esse login já foi cadastrado');
      const leader = {
        id: id('leader'),
        role: 'leader',
        name: String(body.name).trim(),
        login: String(body.login).trim(),
        passwordHash: hash(body.password),
        active: true,
        createdAt: now(),
      };
      await db.users.setJSON(leader.id, leader);
      return json(200, { ok: true });
    }

    if (path.startsWith('leaders/') && method === 'PUT') {
      if (currentUser.role !== 'admin') return bad('Apenas o administrador pode editar líderes', 403);
      const leaderId = path.split('/')[1];
      const leader = await db.users.get(leaderId, { type: 'json' });
      if (!leader || leader.role !== 'leader') return bad('Líder não encontrado', 404);
      const users = await listUsers(db);
      if (body.login && users.some((u) => u.id !== leaderId && u.login === body.login)) return bad('Esse login já foi cadastrado');
      leader.name = body.name ? String(body.name).trim() : leader.name;
      leader.login = body.login ? String(body.login).trim() : leader.login;
      if (body.password) leader.passwordHash = hash(body.password);
      leader.active = typeof body.active === 'boolean' ? body.active : leader.active;
      leader.updatedAt = now();
      await db.users.setJSON(leader.id, leader);
      return json(200, { ok: true });
    }

    if (path.startsWith('leaders/') && method === 'DELETE') {
      if (currentUser.role !== 'admin') return bad('Apenas o administrador pode excluir líderes', 403);
      const leaderId = path.split('/')[1];
      const leader = await db.users.get(leaderId, { type: 'json' });
      if (!leader || leader.role !== 'leader') return bad('Líder não encontrado', 404);
      const cadastros = await listCadastros(db);
      if (cadastros.some((c) => c.leaderId === leaderId)) return bad('Esse líder possui cadastros vinculados e não pode ser excluído agora');
      await db.users.delete(leaderId);
      return json(200, { ok: true });
    }

    if (path === 'cadastros' && method === 'POST') {
      const missing = requireFields(body, ['name', 'phone', 'municipio', 'bairro', 'rua']);
      if (missing) return bad(`Campo obrigatório: ${missing}`);
      const cadastros = await listCadastros(db);
      const phone = normalizePhone(body.phone);
      if (cadastros.some((c) => normalizePhone(c.phone) === phone)) return bad('Esse telefone já foi cadastrado');
      const sig = [body.name, body.municipio, body.bairro, body.rua, body.number || '']
        .map(normalizeText)
        .join('|');
      if (cadastros.some((c) => c.signature === sig)) return bad('Cadastro duplicado');

      const cadastro = {
        id: id('cad'),
        name: String(body.name).trim(),
        phone: String(body.phone).trim(),
        municipio: String(body.municipio).trim(),
        bairro: String(body.bairro).trim(),
        rua: String(body.rua).trim(),
        number: String(body.number || '').trim(),
        observacao: String(body.observacao || '').trim(),
        lat: body.lat !== undefined && body.lat !== null && body.lat !== '' ? Number(body.lat) : null,
        lng: body.lng !== undefined && body.lng !== null && body.lng !== '' ? Number(body.lng) : null,
        leaderId: currentUser.id,
        leaderName: currentUser.name,
        signature: sig,
        createdAt: now(),
        updatedAt: now(),
      };
      await db.cadastros.setJSON(cadastro.id, cadastro);
      return json(200, { ok: true });
    }

    if (path.startsWith('cadastros/') && method === 'PUT') {
      const cadastroId = path.split('/')[1];
      const cadastro = await db.cadastros.get(cadastroId, { type: 'json' });
      if (!cadastro) return bad('Cadastro não encontrado', 404);
      if (currentUser.role !== 'admin' && cadastro.leaderId !== currentUser.id) return bad('Sem permissão', 403);
      const candidate = {
        ...cadastro,
        ...body,
      };
      const missing = requireFields(candidate, ['name', 'phone', 'municipio', 'bairro', 'rua']);
      if (missing) return bad(`Campo obrigatório: ${missing}`);
      const cadastros = await listCadastros(db);
      const phone = normalizePhone(candidate.phone);
      if (cadastros.some((c) => c.id !== cadastroId && normalizePhone(c.phone) === phone)) return bad('Esse telefone já foi cadastrado');
      const sig = [candidate.name, candidate.municipio, candidate.bairro, candidate.rua, candidate.number || '']
        .map(normalizeText)
        .join('|');
      if (cadastros.some((c) => c.id !== cadastroId && c.signature === sig)) return bad('Cadastro duplicado');

      cadastro.name = String(candidate.name).trim();
      cadastro.phone = String(candidate.phone).trim();
      cadastro.municipio = String(candidate.municipio).trim();
      cadastro.bairro = String(candidate.bairro).trim();
      cadastro.rua = String(candidate.rua).trim();
      cadastro.number = String(candidate.number || '').trim();
      cadastro.observacao = String(candidate.observacao || '').trim();
      cadastro.lat = candidate.lat !== undefined && candidate.lat !== null && candidate.lat !== '' ? Number(candidate.lat) : null;
      cadastro.lng = candidate.lng !== undefined && candidate.lng !== null && candidate.lng !== '' ? Number(candidate.lng) : null;
      cadastro.signature = sig;
      cadastro.updatedAt = now();
      await db.cadastros.setJSON(cadastro.id, cadastro);
      return json(200, { ok: true });
    }

    if (path.startsWith('cadastros/') && method === 'DELETE') {
      if (currentUser.role !== 'admin') return bad('Somente o administrador pode excluir cadastro', 403);
      const cadastroId = path.split('/')[1];
      const cadastro = await db.cadastros.get(cadastroId, { type: 'json' });
      if (!cadastro) return bad('Cadastro não encontrado', 404);
      await db.cadastros.delete(cadastroId);
      return json(200, { ok: true });
    }

    return bad('Rota não encontrada', 404);
  } catch (error) {
    console.error(error);
    return bad('Erro interno do sistema', 500);
  }
};
