// Accès aux données : Supabase si configuré, sinon mode essai sur l'appareil.
import { CONFIG } from './config.js';

const enLigne = !!(CONFIG.supabaseUrl && CONFIG.supabaseKey);
let sb = null;

async function client() {
  if (!sb) {
    const { createClient } = await import('./vendor/supabase.js');
    sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, { auth: { persistSession: true } });
  }
  return sb;
}

const hhmm = t => (t ? String(t).slice(0, 5) : t);
const normShift = r => ({ id: r.id, employee_id: r.employee_id, day: r.day, start: hhmm(r.start_time), end: hhmm(r.end_time), pause: r.break_minutes || 0, note: r.note || '' });
const shiftRow = s => ({ employee_id: s.employee_id, day: s.day, start_time: s.start, end_time: s.end, break_minutes: Number(s.pause) || 0, note: s.note || '' });
const EMP_FIELDS = ['first_name', 'last_name', 'role', 'contract', 'weekly_hours', 'is_minor', 'color', 'active', 'phone'];
const empRow = e => Object.fromEntries(EMP_FIELDS.map(k => [k, e[k]]));

function check({ data, error }) {
  if (error) throw new Error(traduire(error.message));
  return data;
}

function traduire(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou mot de passe incorrect.';
  if (/already registered/i.test(msg)) return 'Un compte existe déjà avec cet e-mail.';
  if (/Signups not allowed/i.test(msg)) return 'La création de compte est fermée.';
  if (/Password should be/i.test(msg)) return 'Mot de passe trop court (8 caractères minimum).';
  if (/Email not confirmed/i.test(msg)) return 'E-mail pas encore confirmé : ouvre le lien reçu par e-mail.';
  return msg;
}

// ---------- Mode en ligne (Supabase)
const remote = {
  mode: 'supabase',
  async session() { const c = await client(); return (await c.auth.getSession()).data.session; },
  async onAuth(cb) { const c = await client(); c.auth.onAuthStateChange((_e, s) => cb(s)); },
  async signIn(email, password) { const c = await client(); return check(await c.auth.signInWithPassword({ email, password })); },
  async signUp(email, password) { const c = await client(); return check(await c.auth.signUp({ email, password })); },
  async signOut() { const c = await client(); await c.auth.signOut(); },

  async employees() { const c = await client(); return check(await c.from('employees').select('*').order('active', { ascending: false }).order('role').order('first_name')); },
  async saveEmployee(e) {
    const c = await client();
    if (e.id) return check(await c.from('employees').update(empRow(e)).eq('id', e.id).select().single());
    return check(await c.from('employees').insert(empRow(e)).select().single());
  },
  async deleteEmployee(id) { const c = await client(); check(await c.from('employees').delete().eq('id', id)); },
  async newToken(id) { const c = await client(); return check(await c.from('employees').update({ share_token: crypto.randomUUID() }).eq('id', id).select().single()); },

  async shifts(from, to) { const c = await client(); return check(await c.from('shifts').select('*').gte('day', from).lte('day', to)).map(normShift); },
  async saveShift(s) {
    const c = await client();
    const r = s.id ? await c.from('shifts').update(shiftRow(s)).eq('id', s.id).select().single()
      : await c.from('shifts').insert(shiftRow(s)).select().single();
    return normShift(check(r));
  },
  async insertShifts(list) { if (!list.length) return []; const c = await client(); return check(await c.from('shifts').insert(list.map(shiftRow)).select()).map(normShift); },
  async deleteShift(id) { const c = await client(); check(await c.from('shifts').delete().eq('id', id)); },
  async deleteShiftsRange(from, to) { const c = await client(); check(await c.from('shifts').delete().gte('day', from).lte('day', to)); },

  async published(from, to) { const c = await client(); return check(await c.from('published_weeks').select('*').gte('week_start', from).lte('week_start', to)); },
  async publish(week) { const c = await client(); return check(await c.from('published_weeks').upsert({ week_start: week, published_at: new Date().toISOString() }).select().single()); },
  async unpublish(week) { const c = await client(); check(await c.from('published_weeks').delete().eq('week_start', week)); },

  async publicSchedule(token, from, to) {
    const c = await client();
    const data = check(await c.rpc('planning_salarie', { p_token: token, p_from: from, p_to: to }));
    if (data) data.shifts = (data.shifts || []).map(s => ({ ...s, start: hhmm(s.start), end: hhmm(s.end) }));
    return data;
  },
};

// ---------- Mode essai (données sur cet appareil)
const KEY = 'schedule-essai-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { employees: [], shifts: [], published: [] }; } catch { return { employees: [], shifts: [], published: [] }; } };
const save = db => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* stockage indisponible */ } };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

const local = {
  mode: 'local',
  async session() { return { user: { email: 'essai' } }; },
  async onAuth() {},
  async signIn() {}, async signUp() {}, async signOut() {},
  async employees() { return load().employees.slice().sort((a, b) => (b.active - a.active) || a.role.localeCompare(b.role) || a.first_name.localeCompare(b.first_name)); },
  async saveEmployee(e) {
    const db = load();
    if (e.id) { const i = db.employees.findIndex(x => x.id === e.id); db.employees[i] = { ...db.employees[i], ...empRow(e) }; save(db); return db.employees[i]; }
    const n = { ...empRow(e), id: uid(), share_token: uid() }; db.employees.push(n); save(db); return n;
  },
  async deleteEmployee(id) { const db = load(); db.employees = db.employees.filter(e => e.id !== id); db.shifts = db.shifts.filter(s => s.employee_id !== id); save(db); },
  async newToken(id) { const db = load(); const e = db.employees.find(x => x.id === id); e.share_token = uid(); save(db); return e; },
  async shifts(from, to) { return load().shifts.filter(s => s.day >= from && s.day <= to); },
  async saveShift(s) {
    const db = load();
    if (s.id) { const i = db.shifts.findIndex(x => x.id === s.id); db.shifts[i] = { ...s }; save(db); return db.shifts[i]; }
    const n = { ...s, id: uid() }; db.shifts.push(n); save(db); return n;
  },
  async insertShifts(list) { const db = load(); const n = list.map(s => ({ ...s, id: uid() })); db.shifts.push(...n); save(db); return n; },
  async deleteShift(id) { const db = load(); db.shifts = db.shifts.filter(s => s.id !== id); save(db); },
  async deleteShiftsRange(from, to) { const db = load(); db.shifts = db.shifts.filter(s => s.day < from || s.day > to); save(db); },
  async published(from, to) { return load().published.filter(p => p.week_start >= from && p.week_start <= to); },
  async publish(week) { const db = load(); db.published = db.published.filter(p => p.week_start !== week); const p = { week_start: week, published_at: new Date().toISOString() }; db.published.push(p); save(db); return p; },
  async unpublish(week) { const db = load(); db.published = db.published.filter(p => p.week_start !== week); save(db); },
  async publicSchedule(token, from, to) {
    const db = load();
    const emp = db.employees.find(e => e.share_token === token && e.active);
    if (!emp) return null;
    const pubs = db.published.map(p => p.week_start);
    const inPub = d => pubs.some(w => d >= w && d <= addD(w, 6));
    const shifts = db.shifts.filter(s => s.day >= from && s.day <= to && inPub(s.day)).map(s => {
      const e = db.employees.find(x => x.id === s.employee_id) || {};
      return { prenom: e.first_name, role: e.role, day: s.day, start: s.start, end: s.end, pause: s.pause, moi: s.employee_id === emp.id };
    });
    return { employe: { prenom: emp.first_name, role: emp.role }, semaines: db.published, shifts };
  },
};

function addD(iso, n) { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }

export const db = enLigne ? remote : local;
