import { CONFIG } from './config.js';
import { db } from './data.js';
import { controlerSemaine, niveauMax } from './rules.js';
import {
  JOURS, JOURS_COURTS, addDays, mondayOf, today, weekDays, fmtDay, fmtDayLong, fmtWeek,
  fmtH, fmtHeure, shiftMinutes, shiftSpan,
} from './dates.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLES = { cuisine: 'Cuisine', salle: 'Salle', direction: 'Direction', autre: 'Autre' };
const CONTRATS = { CDI: 'CDI', CDD: 'CDD', extra: 'Extra', apprenti: 'Apprenti' };

const state = {
  week: mondayOf(today()),
  employees: [],
  shifts: [],
  published: null,
  session: null,
  edit: null,
};

// ---------------------------------------------------------------- Démarrage
init();

async function init() {
  $('#etab').textContent = CONFIG.etablissement;
  $('#login-etab').textContent = CONFIG.etablissement;
  if (db.mode === 'local') $('#badge-mode').innerHTML = '<span class="mode-essai" title="Les données restent sur cet appareil">Mode essai</span>';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  bindUI();
  try {
    state.session = await db.session();
  } catch (e) { toast(e.message); }
  db.onAuth(s => { const etait = !!state.session; state.session = s; if (!!s !== etait) route(); });
  route();
}

async function route() {
  const connecte = !!state.session;
  $('#ecran-login').hidden = connecte;
  $('#ecran-app').hidden = !connecte;
  if (connecte) {
    $('#compte-email').textContent = db.mode === 'local' ? 'Mode essai : les données restent dans ce navigateur.' : `Connecté : ${state.session.user.email}`;
    $('#btn-logout').hidden = db.mode === 'local';
    await charger();
  }
}

async function charger() {
  try {
    const from = addDays(state.week, -84), to = addDays(state.week, 13);
    const [emps, shifts, pubs] = await Promise.all([db.employees(), db.shifts(from, to), db.published(addDays(state.week, -7), addDays(state.week, 7))]);
    state.employees = emps;
    state.shifts = shifts;
    state.published = pubs.find(p => p.week_start === state.week) || null;
    renderPlanning();
    renderEquipe();
  } catch (e) {
    toast(`Erreur de chargement : ${e.message}`);
  }
}

// ---------------------------------------------------------------- Interface
function bindUI() {
  $('#form-login').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    $('#login-erreur').textContent = '';
    try { await db.signIn(f.get('email').trim(), f.get('password')); state.session = await db.session(); route(); }
    catch (e) { $('#login-erreur').textContent = e.message; }
  });
  $('#btn-signup').addEventListener('click', async () => {
    const f = new FormData($('#form-login'));
    const email = String(f.get('email') || '').trim(), pw = String(f.get('password') || '');
    if (!email || pw.length < 8) { $('#login-erreur').textContent = 'Saisis ton e-mail et un mot de passe de 8 caractères minimum.'; return; }
    try {
      const r = await db.signUp(email, pw);
      if (r && r.session) { state.session = r.session; route(); }
      else $('#login-erreur').textContent = 'Compte créé. Si un e-mail de confirmation arrive, ouvre le lien puis connecte-toi.';
    } catch (e) { $('#login-erreur').textContent = e.message; }
  });

  $$('.tabbar button').forEach(b => b.addEventListener('click', () => {
    $$('.tabbar button').forEach(x => x.classList.toggle('active', x === b));
    $$('.vue').forEach(v => { v.hidden = v.id !== `vue-${b.dataset.vue}`; });
    window.scrollTo(0, 0);
  }));

  $('#sem-prev').addEventListener('click', () => changerSemaine(-7));
  $('#sem-next').addEventListener('click', () => changerSemaine(7));
  $('#btn-today').addEventListener('click', () => { state.week = mondayOf(today()); charger(); });
  $('#btn-copier').addEventListener('click', copierSemaine);
  $('#btn-publier').addEventListener('click', basculerPublication);
  $('#btn-imprimer').addEventListener('click', imprimer);
  $('#btn-add-emp').addEventListener('click', () => ouvrirEmp(null));
  $('#btn-logout').addEventListener('click', async () => { await db.signOut(); state.session = null; route(); });
  $('#btn-export').addEventListener('click', exporter);

  $$('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  // Formulaire créneau
  const fs = $('#form-shift');
  fs.addEventListener('input', majDuree);
  fs.repeter.addEventListener('change', () => { $('#jours-repeat').hidden = !fs.repeter.checked; });
  fs.addEventListener('submit', enregistrerShift);
  $('#shift-del').addEventListener('click', supprimerShift);

  // Formulaire salarié
  $('#form-emp').addEventListener('submit', enregistrerEmp);
  $('#emp-del').addEventListener('click', supprimerEmp);
}

function changerSemaine(n) { state.week = addDays(state.week, n); charger(); }

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------------------------------------------------------------- Planning
function actifs() { return state.employees.filter(e => e.active); }

function analyser() {
  const res = {};
  for (const e of state.employees) {
    const sh = state.shifts.filter(s => s.employee_id === e.id);
    res[e.id] = controlerSemaine(e, sh, state.week);
  }
  return res;
}

function renderPlanning() {
  const jours = weekDays(state.week);
  const fin = jours[6];
  $('#sem-titre').textContent = `Semaine ${fmtWeek(state.week)}`;
  const st = $('#sem-statut');
  if (state.published) {
    const d = new Date(state.published.published_at);
    st.className = 'statut publie';
    st.textContent = `Publiée le ${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    $('#btn-publier').textContent = 'Republier';
  } else {
    st.className = 'statut brouillon';
    st.textContent = 'Brouillon : pas encore visible par l\'équipe';
    $('#btn-publier').textContent = 'Publier';
  }
  const alerte = $('#alerte-publiee');
  alerte.hidden = !state.published;
  alerte.textContent = 'Cette semaine est publiée : tes modifications sont visibles tout de suite par l\'équipe. Préviens les salariés concernés de tout changement d\'horaire et respecte les délais de prévenance de leur contrat (7 jours ouvrés pour un temps partiel, sauf accord prévoyant moins).';

  const emps = state.employees.filter(e => e.active || state.shifts.some(s => s.employee_id === e.id && s.day >= state.week && s.day <= fin));
  const analyse = analyser();
  const t = $('#grille');
  if (!emps.length) {
    t.innerHTML = `<tbody><tr><td class="vide">Commence par ajouter ton équipe dans l'onglet <strong>Équipe</strong>.</td></tr></tbody>`;
    $('#controles').innerHTML = '';
    return;
  }
  const auj = today();
  let html = '<thead><tr><th class="emp">Équipe</th>';
  jours.forEach((d, i) => { html += `<th class="${d === auj ? 'today' : ''}">${JOURS_COURTS[i]}<br>${fmtDay(d)}</th>`; });
  html += '<th>Total</th></tr></thead><tbody>';

  for (const e of emps) {
    const a = analyse[e.id];
    html += `<tr><th class="emp"><div class="emp-nom"><span class="pastille" style="background:${esc(e.color)}"></span>${esc(e.first_name)} ${esc((e.last_name || '').slice(0, 1))}${e.last_name ? '.' : ''}</div><div class="emp-meta">${ROLES[e.role] || ''} · ${CONTRATS[e.contract] || e.contract}${e.contract !== 'extra' && e.weekly_hours ? ` ${Number(e.weekly_hours)}h` : ''}${e.is_minor ? ' · mineur' : ''}</div></th>`;
    for (const d of jours) {
      const sh = state.shifts.filter(s => s.employee_id === e.id && s.day === d).sort((x, y) => shiftSpan(x).start - shiftSpan(y).start);
      const niv = niveauMax(a.issues.filter(i => i.day === d));
      html += `<td class="cell ${niv !== 'ok' ? niv === 'error' ? 'err' : 'warn' : ''}" data-emp="${e.id}" data-day="${d}">`;
      if (!sh.length) html += '<div class="add" aria-label="Ajouter">+</div>';
      for (const s of sh) {
        html += `<span class="chip" data-shift="${s.id}" style="background:${esc(e.color)}">${fmtHeure(s.start)}–${fmtHeure(s.end)}<small>${fmtH(shiftMinutes(s))}${s.pause ? ` · pause ${s.pause}′` : ''}${s.note ? ` · ${esc(s.note)}` : ''}</small></span>`;
      }
      html += '</td>';
    }
    const niv = niveauMax(a.issues);
    let detail = '';
    if (e.contract !== 'extra' && a.hs.contrat) {
      if (a.hs.sup10 + a.hs.sup20 + a.hs.sup50) detail = `<div class="muted">HS : ${[a.hs.sup10 && `${fmtH(a.hs.sup10)} à 10 %`, a.hs.sup20 && `${fmtH(a.hs.sup20)} à 20 %`, a.hs.sup50 && `${fmtH(a.hs.sup50)} à 50 %`].filter(Boolean).join(', ')}</div>`;
      else if (a.hs.complementaires) detail = `<div class="muted">${fmtH(a.hs.complementaires)} compl.</div>`;
    }
    html += `<td class="total"><span class="etat ${niv}"></span><strong>${fmtH(a.total)}</strong>${e.contract !== 'extra' && a.hs.contrat ? ` / ${fmtH(a.hs.contrat)}` : ''}${detail}</td></tr>`;
  }
  html += '</tbody><tfoot><tr><th class="emp">Présents</th>';
  for (const d of jours) {
    const parRole = {};
    for (const s of state.shifts.filter(x => x.day === d)) {
      const e = state.employees.find(x => x.id === s.employee_id);
      if (e) parRole[e.role] = (parRole[e.role] || new Set()).add(e.id);
    }
    const txt = Object.entries(parRole).map(([r, set]) => `${ROLES[r]} ${set.size}`).join('<br>');
    html += `<td>${txt || '—'}</td>`;
  }
  const totalSem = state.shifts.filter(s => s.day >= state.week && s.day <= fin).reduce((t, s) => t + shiftMinutes(s), 0);
  html += `<td><strong>${fmtH(totalSem)}</strong></td></tr></tfoot>`;
  t.innerHTML = html;

  t.querySelectorAll('td.cell').forEach(td => td.addEventListener('click', ev => {
    const chip = ev.target.closest('.chip');
    if (chip) ouvrirShift(state.shifts.find(s => s.id === chip.dataset.shift));
    else ouvrirShift({ employee_id: td.dataset.emp, day: td.dataset.day });
  }));

  // Contrôles détaillés
  const blocs = emps.map(e => {
    const a = analyse[e.id];
    if (!a.issues.length) return '';
    return `<div class="ctrl-card"><h4><span class="etat ${niveauMax(a.issues)}"></span>${esc(e.first_name)} ${esc(e.last_name || '')}</h4><ul>${a.issues.map(i => `<li class="${i.level}">${esc(i.msg)}</li>`).join('')}</ul></div>`;
  }).join('');
  $('#controles').innerHTML = blocs || '<p class="ctrl-ok">✓ Aucun problème détecté sur cette semaine (durées, repos, pauses).</p>';
}

// ---------------------------------------------------------------- Créneaux
function ouvrirShift(s) {
  state.edit = s;
  const e = state.employees.find(x => x.id === s.employee_id);
  const f = $('#form-shift');
  $('#shift-titre').textContent = s.id ? 'Modifier le créneau' : 'Nouveau créneau';
  $('#shift-sous-titre').textContent = `${e ? e.first_name : ''} · ${fmtDayLong(s.day)}`;
  const dernier = JSON.parse(sessionStorage.getItem('dernier-creneau') || 'null');
  const base = s.id ? s : (dernier || CONFIG.creneaux[0]);
  f.start.value = base.start; f.end.value = base.end; f.pause.value = base.pause || 0; f.note.value = s.note || '';
  f.repeter.checked = false; f.repeter.closest('label').hidden = !!s.id;
  $('#jours-repeat').hidden = true;
  $('#jours-repeat').innerHTML = weekDays(state.week).map((d, i) => d === s.day ? '' : `<label><input type="checkbox" value="${d}">${JOURS_COURTS[i]}</label>`).join('');
  $('#shift-del').hidden = !s.id;
  $('#presets').innerHTML = CONFIG.creneaux.map((c, i) => `<button type="button" data-i="${i}">${esc(c.label)} ${fmtHeure(c.start)}–${fmtHeure(c.end)}</button>`).join('');
  $$('#presets button').forEach(b => b.addEventListener('click', () => {
    const c = CONFIG.creneaux[b.dataset.i]; f.start.value = c.start; f.end.value = c.end; f.pause.value = c.pause; majDuree();
  }));
  majDuree();
  $('#dlg-shift').showModal();
}

function majDuree() {
  const f = $('#form-shift');
  if (!f.start.value || !f.end.value) return;
  const s = { day: state.edit?.day || today(), start: f.start.value, end: f.end.value, pause: Number(f.pause.value) || 0 };
  const nuit = shiftSpan(s).end - shiftSpan(s).start;
  $('#shift-duree').textContent = `Temps de travail : ${fmtH(shiftMinutes(s))}${f.end.value <= f.start.value ? ' (finit après minuit)' : ''}${nuit > 6 * 60 && s.pause < 20 ? ' · une pause de 20 min est obligatoire dès 6 h' : ''}`;
}

async function enregistrerShift(ev) {
  ev.preventDefault();
  const f = ev.target;
  const s = { ...state.edit, start: f.start.value, end: f.end.value, pause: Number(f.pause.value) || 0, note: f.note.value.trim() };
  if (s.start === s.end) { toast('Le début et la fin sont identiques.'); return; }
  try {
    sessionStorage.setItem('dernier-creneau', JSON.stringify({ start: s.start, end: s.end, pause: s.pause }));
    const saved = await db.saveShift(s);
    const i = state.shifts.findIndex(x => x.id === saved.id);
    if (i >= 0) state.shifts[i] = saved; else state.shifts.push(saved);
    if (f.repeter.checked) {
      const jours = $$('#jours-repeat input:checked').map(i => i.value);
      const copies = await db.insertShifts(jours.map(day => ({ employee_id: s.employee_id, day, start: s.start, end: s.end, pause: s.pause, note: s.note })));
      state.shifts.push(...copies);
    }
    $('#dlg-shift').close();
    renderPlanning();
  } catch (e) { toast(e.message); }
}

async function supprimerShift() {
  if (!state.edit?.id) return;
  try {
    await db.deleteShift(state.edit.id);
    state.shifts = state.shifts.filter(s => s.id !== state.edit.id);
    $('#dlg-shift').close();
    renderPlanning();
  } catch (e) { toast(e.message); }
}

async function copierSemaine() {
  const prev = addDays(state.week, -7), fin = addDays(state.week, 6);
  const source = state.shifts.filter(s => s.day >= prev && s.day < state.week && state.employees.find(e => e.id === s.employee_id)?.active);
  if (!source.length) { toast('La semaine précédente est vide.'); return; }
  const existants = state.shifts.filter(s => s.day >= state.week && s.day <= fin);
  if (existants.length && !confirm(`Cette semaine contient déjà ${existants.length} créneau(x). Les remplacer par ceux de la semaine précédente ?`)) return;
  try {
    if (existants.length) {
      await db.deleteShiftsRange(state.week, fin);
      state.shifts = state.shifts.filter(s => s.day < state.week || s.day > fin);
    }
    const copies = await db.insertShifts(source.map(s => ({ employee_id: s.employee_id, day: addDays(s.day, 7), start: s.start, end: s.end, pause: s.pause, note: s.note })));
    state.shifts.push(...copies);
    renderPlanning();
    toast(`${copies.length} créneaux copiés. Pense à vérifier les jours fériés et les congés.`);
  } catch (e) { toast(e.message); }
}

async function basculerPublication() {
  const analyse = analyser();
  const erreurs = actifs().reduce((n, e) => n + analyse[e.id].issues.filter(i => i.level === 'error').length, 0);
  if (erreurs && !confirm(`${erreurs} point(s) bloquant(s) au regard du droit du travail sur cette semaine. Publier quand même ?`)) return;
  try {
    state.published = await db.publish(state.week);
    renderPlanning();
    toast('Semaine publiée : l\'équipe la voit avec son lien personnel.');
  } catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------- Équipe
function lienSalarie(e) {
  const u = new URL('voir.html', location.href);
  u.search = `?t=${e.share_token}`;
  return u.toString();
}

function renderEquipe() {
  const ul = $('#liste-emp');
  if (!state.employees.length) { ul.innerHTML = '<li class="vide">Aucun salarié pour l\'instant.</li>'; return; }
  ul.innerHTML = state.employees.map(e => `
    <li class="${e.active ? '' : 'inactif'}">
      <div class="info"><strong><span class="pastille" style="background:${esc(e.color)}"></span>${esc(e.first_name)} ${esc(e.last_name || '')}</strong>
        <span class="muted small">${ROLES[e.role]} · ${CONTRATS[e.contract] || e.contract}${e.contract !== 'extra' ? ` · ${Number(e.weekly_hours)} h/sem.` : ''}${e.is_minor ? ' · mineur' : ''}${e.active ? '' : ' · inactif'}</span></div>
      <div class="boutons">
        <button class="btn" data-act="copier" data-id="${e.id}">Copier son lien</button>
        ${e.phone ? `<a class="btn" href="sms:${esc(e.phone)}?&body=${encodeURIComponent(`Bonjour ${e.first_name}, voici ton lien pour consulter tes horaires ${CONFIG.etablissement} : ${lienSalarie(e)}`)}">Envoyer par SMS</a>` : ''}
        <button class="btn" data-act="token" data-id="${e.id}">Nouveau lien</button>
        <button class="btn" data-act="edit" data-id="${e.id}">Modifier</button>
      </div>
    </li>`).join('');
  ul.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
    const e = state.employees.find(x => x.id === b.dataset.id);
    if (b.dataset.act === 'edit') ouvrirEmp(e);
    if (b.dataset.act === 'copier') {
      try { await navigator.clipboard.writeText(lienSalarie(e)); toast('Lien copié.'); }
      catch { prompt('Lien à copier :', lienSalarie(e)); }
    }
    if (b.dataset.act === 'token') {
      if (!confirm(`Créer un nouveau lien pour ${e.first_name} ? L'ancien ne fonctionnera plus.`)) return;
      try { const n = await db.newToken(e.id); Object.assign(e, n); renderEquipe(); toast('Nouveau lien créé.'); } catch (err) { toast(err.message); }
    }
  }));
}

function ouvrirEmp(e) {
  state.editEmp = e;
  const f = $('#form-emp');
  f.reset();
  $('#emp-titre').textContent = e ? `Modifier ${e.first_name}` : 'Nouveau salarié';
  const v = e || { role: 'salle', contract: 'CDI', weekly_hours: 39, active: true, color: couleurLibre() };
  for (const k of ['first_name', 'last_name', 'role', 'contract', 'weekly_hours', 'color', 'phone']) f[k].value = v[k] ?? '';
  f.is_minor.checked = !!v.is_minor; f.active.checked = v.active !== false;
  $('#emp-del').hidden = !e;
  $('#dlg-emp').showModal();
}

function couleurLibre() {
  const pal = ['#2f6f4f', '#c4622d', '#3b6ea8', '#8a4f9e', '#b7791f', '#2a8a8a', '#a33b5c', '#5a6b2f'];
  return pal.find(c => !state.employees.some(e => e.color === c)) || pal[state.employees.length % pal.length];
}

async function enregistrerEmp(ev) {
  ev.preventDefault();
  const f = ev.target;
  const e = {
    ...(state.editEmp || {}),
    first_name: f.first_name.value.trim(), last_name: f.last_name.value.trim(), role: f.role.value, contract: f.contract.value,
    weekly_hours: Number(f.weekly_hours.value) || 0, phone: f.phone.value.trim(), is_minor: f.is_minor.checked, active: f.active.checked, color: f.color.value,
  };
  try {
    const saved = await db.saveEmployee(e);
    const i = state.employees.findIndex(x => x.id === saved.id);
    if (i >= 0) state.employees[i] = saved; else state.employees.push(saved);
    $('#dlg-emp').close();
    renderEquipe(); renderPlanning();
  } catch (err) { toast(err.message); }
}

async function supprimerEmp() {
  const e = state.editEmp;
  if (!e) return;
  if (!confirm(`Supprimer définitivement ${e.first_name} et tous ses horaires ?\nPour un salarié qui part, tu peux plutôt le passer en « inactif » afin de garder l'historique (décomptes à conserver 1 an).`)) return;
  try {
    await db.deleteEmployee(e.id);
    state.employees = state.employees.filter(x => x.id !== e.id);
    state.shifts = state.shifts.filter(s => s.employee_id !== e.id);
    $('#dlg-emp').close();
    renderEquipe(); renderPlanning();
  } catch (err) { toast(err.message); }
}

// ---------------------------------------------------------------- Impression
function imprimer() {
  const jours = weekDays(state.week), fin = jours[6];
  const emps = state.employees.filter(e => state.shifts.some(s => s.employee_id === e.id && s.day >= state.week && s.day <= fin));
  if (!emps.length) { toast('Rien à imprimer cette semaine.'); return; }
  const analyse = analyser();
  const ligne = (e, d) => state.shifts.filter(s => s.employee_id === e.id && s.day === d).sort((a, b) => shiftSpan(a).start - shiftSpan(b).start);
  let h = `<h1>${esc(CONFIG.etablissement)} · Horaires de travail, semaine ${fmtWeek(state.week)}</h1>
    <p>Horaires collectifs affichés (art. L3171-1 du Code du travail).${state.published ? ` Publié le ${new Date(state.published.published_at).toLocaleDateString('fr-FR')}.` : ''}</p>
    <table><thead><tr><th>Salarié</th>${jours.map((d, i) => `<th>${JOURS[i]} ${fmtDay(d)}</th>`).join('')}<th>Total</th></tr></thead><tbody>`;
  for (const e of emps) {
    h += `<tr><td><strong>${esc(e.first_name)} ${esc(e.last_name || '')}</strong><br>${ROLES[e.role]}</td>`;
    for (const d of jours) h += `<td>${ligne(e, d).map(s => `${fmtHeure(s.start)}–${fmtHeure(s.end)}${s.pause ? ` (pause ${s.pause} min)` : ''}`).join('<br>') || 'Repos'}</td>`;
    h += `<td>${fmtH(analyse[e.id].total)}</td></tr>`;
  }
  h += '</tbody></table>';
  // Feuille de décompte hebdomadaire à émarger (HCR art. 21-6)
  h += `<div class="saut"></div><h1>Décompte hebdomadaire de la durée du travail, semaine ${fmtWeek(state.week)}</h1>
    <p>À compléter avec les heures réellement effectuées et à faire signer par chaque salarié (convention collective HCR). À conserver au moins 1 an.</p>
    <table><thead><tr><th>Salarié</th>${jours.map((d, i) => `<th>${JOURS_COURTS[i]} ${fmtDay(d)}<br>prévu / réel</th>`).join('')}<th>Total prévu</th><th>Total réel</th><th class="sign">Signature</th></tr></thead><tbody>`;
  for (const e of emps) {
    h += `<tr><td>${esc(e.first_name)} ${esc(e.last_name || '')}</td>`;
    for (const d of jours) { const m = ligne(e, d).reduce((t, s) => t + shiftMinutes(s), 0); h += `<td>${m ? fmtH(m) : '—'} / ______</td>`; }
    h += `<td>${fmtH(analyse[e.id].total)}</td><td></td><td class="sign"></td></tr>`;
  }
  h += '</tbody></table>';
  $('#print').innerHTML = h;
  window.print();
}

// ---------------------------------------------------------------- Export
async function exporter() {
  try {
    const emps = await db.employees();
    const shifts = await db.shifts('2000-01-01', '2100-12-31');
    const blob = new Blob([JSON.stringify({ exporte_le: new Date().toISOString(), etablissement: CONFIG.etablissement, employes: emps, creneaux: shifts }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `schedule-sauvegarde-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { toast(e.message); }
}

