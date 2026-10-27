import { neon } from '@neondatabase/serverless';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const identifier = /^[a-z_][a-z0-9_]*$/;
const rpcTypes = {
  billing_create_account: ['uuid','text','text','text','text','text'],
  billing_reserve_usage: ['uuid','uuid','timestamptz','integer','integer'],
  billing_settle_usage: ['uuid','uuid','integer','numeric','boolean'],
  billing_save_subscription: ['uuid','text','text','jsonb'],
  billing_invite: ['uuid','uuid','text','text','text','integer'],
  billing_accept_invite: ['uuid','text','text','integer'],
  billing_add_location: ['uuid','uuid','text','integer'],
  billing_claim_checkout: ['uuid','uuid'],
  reserve_business_turn: ['uuid','integer'],
};

export function createNeonStore({ environment = process.env, fetcher = fetch } = {}) {
  let sql;
  function connection() {
    if (!environment.DATABASE_URL) throw Object.assign(new Error('Neon is not connected. Add the Neon pooled connection string as DATABASE_URL.'), { status: 503 });
    return sql ||= neon(environment.DATABASE_URL, { fetchFunction: fetcher });
  }
  async function query(text, values = []) { return connection().query(text, values); }
  const table = name => {
    if (!identifier.test(name)) throw new Error('Invalid database table.');
    return `public.${name}`;
  };
  async function db(path, { method = 'GET', body } = {}) {
    const [name, search = ''] = path.split('?');
    const target = table(name);
    const params = new URLSearchParams(search);
    const filters = [];
    const values = [];
    for (const [column, raw] of params) {
      if (column === 'select') continue;
      if (!identifier.test(column)) throw new Error('Invalid database filter.');
      if (raw.startsWith('eq.')) { values.push(raw.slice(3)); filters.push(`${column} = $${values.length}`); }
      else if (raw.startsWith('is.')) {
        const value = raw.slice(3);
        if (value === 'null') filters.push(`${column} IS NULL`);
        else if (value === 'true' || value === 'false') filters.push(`${column} IS ${value.toUpperCase()}`);
        else throw new Error('Invalid database filter.');
      } else if (raw.startsWith('in.(') && raw.endsWith(')')) {
        const list = raw.slice(4, -1).split(',');
        if (!list.length || list.length > 20) throw new Error('Invalid database filter.');
        const slots = list.map(value => { values.push(value); return `$${values.length}`; });
        filters.push(`${column} IN (${slots.join(',')})`);
      } else throw new Error('Invalid database filter.');
    }
    const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
    if (method === 'GET') {
      const fields = (params.get('select') || '*').split(',');
      if (fields.some(field => field !== '*' && !identifier.test(field))) throw new Error('Invalid database projection.');
      return query(`SELECT ${fields.join(',')} FROM ${target}${where}`, values);
    }
    if (method === 'POST') {
      const row = body || {};
      const columns = Object.keys(row);
      if (!columns.length || columns.some(column => !identifier.test(column))) throw new Error('Invalid database record.');
      const slots = columns.map((column, index) => { values.push(row[column]); return `$${values.length}`; });
      return query(`INSERT INTO ${target} (${columns.join(',')}) VALUES (${slots.join(',')}) RETURNING *`, values);
    }
    if (method === 'PATCH') {
      const columns = Object.keys(body || {});
      if (!columns.length || columns.some(column => !identifier.test(column))) throw new Error('Invalid database update.');
      const assignments = columns.map(column => { values.push(body[column]); return `${column} = $${values.length}`; });
      return query(`UPDATE ${target} SET ${assignments.join(',')}${where} RETURNING *`, values);
    }
    throw new Error('Unsupported database operation.');
  }
  async function rpc(name, body) {
    const types = rpcTypes[name];
    if (!types) throw new Error('Unknown Neon database function.');
    const keys = Object.keys(body || {});
    if (keys.length !== types.length) throw new Error('Invalid database function parameters.');
    const args = keys.map((key, index) => `$${index + 1}::${types[index]}`).join(',');
    const rows = await query(`SELECT public.${name}(${args}) AS result`, keys.map(key => body[key]));
    return rows[0]?.result;
  }
  return { query, db, rpc };
}

const digest = value => createHash('sha256').update(value).digest('hex');
export function createNeonIdentity(store, { now = () => Date.now() } = {}) {
  async function issue(user, native, res, secure) {
    const access = randomBytes(32).toString('base64url');
    const refresh = randomBytes(48).toString('base64url');
    await store.query('INSERT INTO public.avello_sessions(user_id,access_hash,refresh_hash,access_expires_at,refresh_expires_at) VALUES($1,$2,$3,$4,$5)', [user.id,digest(access),digest(refresh),new Date(now()+3600000),new Date(now()+2592000000)]);
    if (!native) res.setHeader('Set-Cookie', [`avello_biz_access=${encodeURIComponent(access)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${secure?'; Secure':''}`,`avello_biz_refresh=${encodeURIComponent(refresh)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure?'; Secure':''}`]);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: 'bearer', user: { id: user.id, email: user.email } };
  }
  async function signUp(email, password) {
    const salt = randomBytes(16).toString('hex');
    const hash = Buffer.from(await scrypt(password, salt, 64)).toString('hex');
    try {
      const rows = await store.query('INSERT INTO public.avello_users(email,password_hash) VALUES($1,$2) RETURNING id,email', [email,`scrypt$${salt}$${hash}`]);
      return rows[0];
    } catch (error) { if (error.code === '23505') throw Object.assign(new Error('An account already exists for this email. Sign in instead.'), { status: 409 }); throw error; }
  }
  async function signIn(email, password) {
    const rows = await store.query('SELECT id,email,password_hash FROM public.avello_users WHERE email=$1', [email]);
    const user = rows[0];
    if (!user || !user.password_hash?.startsWith('scrypt$')) throw Object.assign(new Error('Please check your email and password.'), { status: 401 });
    const [,salt,expected] = user.password_hash.split('$');
    const actual = Buffer.from(await scrypt(password, salt, 64)).toString('hex');
    if (actual.length !== expected.length || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) throw Object.assign(new Error('Please check your email and password.'), { status: 401 });
    return user;
  }
  async function identify(token) {
    if (!token || token.length > 256) throw Object.assign(new Error('Please sign in.'), { status: 401 });
    const rows = await store.query('SELECT u.id,u.email,u.email_verified_at FROM public.avello_sessions s JOIN public.avello_users u ON u.id=s.user_id WHERE s.access_hash=$1 AND s.revoked_at IS NULL AND s.access_expires_at>now() AND s.refresh_expires_at>now()', [digest(token)]);
    if (!rows[0]) throw Object.assign(new Error('Sign in again.'), { status: 401 });
    return rows[0];
  }
  async function refresh(token, native, res, secure) {
    if (!token || token.length > 256) throw Object.assign(new Error('Sign in again.'), { status: 401 });
    const rows = await store.query('SELECT u.id,u.email,s.id AS session_id FROM public.avello_sessions s JOIN public.avello_users u ON u.id=s.user_id WHERE s.refresh_hash=$1 AND s.revoked_at IS NULL AND s.refresh_expires_at>now()', [digest(token)]);
    if (!rows[0]) throw Object.assign(new Error('Sign in again.'), { status: 401 });
    await store.query('UPDATE public.avello_sessions SET revoked_at=now() WHERE id=$1', [rows[0].session_id]);
    return issue(rows[0], native, res, secure);
  }
  async function signOut(accessToken, refreshToken) {
    if (accessToken && refreshToken) await store.query('UPDATE public.avello_sessions SET revoked_at=now() WHERE access_hash=$1 OR refresh_hash=$2', [digest(accessToken),digest(refreshToken)]);
    else if (accessToken) await store.query('UPDATE public.avello_sessions SET revoked_at=now() WHERE access_hash=$1', [digest(accessToken)]);
  }
  function clear(res, secure) { res.setHeader('Set-Cookie',['avello_biz_access','avello_biz_refresh'].map(n=>`${n}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure?'; Secure':''}`)); }
  return { issue, signUp, signIn, identify, refresh, signOut, clear };
}
