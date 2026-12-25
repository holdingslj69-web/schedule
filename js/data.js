// Accès aux données (Supabase). La session est gardée sur l'appareil : on reste connecté.
import { CONFIG } from './config.js';
import { createClient } from './vendor/supabase.js';

export const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  // detectSessionInUrl : liens reçus par e-mail (confirmation d'inscription, nouveau mot de passe du gérant)
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'schedule-session', detectSessionInUrl: true },
});

// Garde la session vivante quand l'appli revient au premier plan (appli installée sur téléphone)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') sb.auth.startAutoRefresh(); else sb.auth.stopAutoRefresh();
});
// Demande au navigateur de ne pas effacer les données de l'appli
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

const hhmm = t => (t ? String(t).slice(0, 5) : t);
const normShift = r => ({ id: r.id, employee_id: r.employee_id, day: r.day, start: hhmm(r.start_time), end: hhmm(r.end_time), pause: r.break_minutes || 0, note: r.note || '' });
const shiftRow = s => ({ employee_id: s.employee_id, day: s.day, start_time: s.start, end_time: s.end, break_minutes: Number(s.pause) || 0, note: s.note || '' });
const EMP_FIELDS = ['first_name', 'last_name', 'role', 'poste', 'access_level', 'contract', 'weekly_hours', 'is_minor', 'color', 'active', 'phone', 'login', 'conges_solde', 'date_entree', 'cp_reference'];
const EMP_COLS = 'id,first_name,last_name,role,poste,access_level,contract,weekly_hours,is_minor,color,active,phone,login,conges_solde,user_id,code_expires,pin_defini,date_entree,cp_reference';
const empRow = e => Object.fromEntries(EMP_FIELDS.map(k => [k, e[k] === '' && k === 'login' ? null : e[k]]));

// Appel d'une fonction serveur (comptes salariés, notifications)
async function fonctionServeur(nom, corps, jeton) {
  const r = await fetch(`${CONFIG.supabaseUrl}/functions/v1/${nom}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey, ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(corps),
  }).catch(() => { throw new Error('Pas de connexion internet.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erreur || 'Service indisponible, réessaie dans un instant.');
  return j;
}

function check({ data, error }) {
  if (error) throw new Error(traduire(error.message || String(error)));
  return data;
}

function traduire(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'Identifiant ou mot de passe incorrect.';
  if (/Signups not allowed/i.test(msg)) return 'La création de compte est fermée.';
  if (/Password should be/i.test(msg)) return 'Mot de passe trop court (8 caractères minimum).';
  if (/employees_login_key|duplicate key.*login/i.test(msg)) return 'Cet identifiant est déjà pris.';
  if (/employees_login_format/i.test(msg)) return 'Identifiant : lettres minuscules, chiffres, point ou tiret (3 à 31 caractères).';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Pas de connexion internet.';
  if (/User already registered/i.test(msg)) return 'Un compte existe déjà avec cette adresse : connecte-toi (ou « mot de passe oublié »).';
  if (/Email not confirmed/i.test(msg)) return 'Confirme d\'abord ton adresse : clique sur le lien reçu par e-mail.';
  if (/rate limit/i.test(msg)) return 'Trop de demandes : réessaie dans quelques minutes.';
  if (/^ABONNEMENT: /.test(msg)) return msg.replace(/^ABONNEMENT: /, '');
  return msg;
}

export const db = {
  // ---- Session
  async session() { return (await sb.auth.getSession()).data.session; },
  onAuth(cb) { sb.auth.onAuthStateChange((_e, s) => cb(s, _e)); },
  // ---- Version commerciale : inscription d'un établissement, abonnement
  async inscription({ nom, email, password, communications }) {
    const r = check(await sb.auth.signUp({ email: email.trim().toLowerCase(), password, options: {
      emailRedirectTo: CONFIG.appUrl,
      // conservé jusqu'à la confirmation de l'adresse, puis repris par etablissement_creer
      data: { inscription: { nom: nom.trim(), cgu: CONFIG.documents.cgu, dpa: CONFIG.documents.dpa, communications: !!communications, le: new Date().toISOString() } },
    } }));
    return { session: r.session, confirmer: !r.session };
  },
  async utilisateur() { return (await sb.auth.getUser()).data.user; },
  async creerEtablissement(nom, communications, cgu = CONFIG.documents.cgu, dpa = CONFIG.documents.dpa) {
    return check(await sb.rpc('etablissement_creer', { p_nom: nom, p_cgu_version: cgu, p_dpa_version: dpa, p_communications: !!communications }));
  },
  async abonnement() { const r = await sb.rpc('mon_abonnement'); return r.error ? null : r.data; },
  async accepterDocuments() { check(await sb.rpc('accepter_documents', { p_cgu_version: CONFIG.documents.cgu, p_dpa_version: CONFIG.documents.dpa })); },
  async communications(oui) { check(await sb.rpc('communications_choisir', { p_oui: !!oui })); },
  async resiliation(oui) { return check(await sb.rpc('resiliation_demander', { p_oui: !!oui })); },
  // ---- Suite : modules, paiement, aide (v30)
  async modules() { const r = await sb.rpc('mes_modules'); return r.error ? [] : r.data; },
  async abonnementStripe(corps) { return fonctionServeur('abonnement-stripe', corps, (await this.session())?.access_token); },
  async aideDemandes() { return check(await sb.rpc('support_mes_demandes')); },
  async aideOuvrir(d) { return check(await sb.rpc('support_ouvrir', { p_module: d.module || 'schedule', p_sujet: d.sujet, p_message: d.message, p_urgence: d.bloquant ? 'bloquant' : 'normale', p_technique: d.technique || {} })); },
  async aideRepondre(id, texte) { return check(await sb.rpc('support_repondre', { p_ticket: id, p_message: texte })); },
  async aideAcces(heures) { return check(await (heures ? sb.rpc('support_acces_ouvrir', { p_heures: heures }) : sb.rpc('support_acces_retirer'))); },
  async exportComplet() { return check(await sb.rpc('etablissement_export')); },
  async motDePasseOublie(email) { check(await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: CONFIG.appUrl })); },
  // Gérant : e-mail + mot de passe. Salarié : identifiant + mot de passe (vérifié par la fonction serveur).
  async signIn(identifiant, password) {
    const id = identifiant.trim();
    if (id.includes('@')) return check(await sb.auth.signInWithPassword({ email: id, password }));
    const { session } = await fonctionServeur('compte-salarie', { action: 'connexion', login: id.toLowerCase(), password });
    return check(await sb.auth.setSession(session));
  },
  async signOut() { await sb.auth.signOut(); },
  async changerMotDePasse(pw) { return check(await sb.auth.updateUser({ password: pw })); },
  async profil() { return check(await sb.rpc('mon_profil')); },
  async activer(login, code, password) {
    const { session } = await fonctionServeur('compte-salarie', { action: 'activer', login, code, password });
    if (!session) throw new Error('Mot de passe enregistré : connecte-toi avec ton identifiant.');
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    return check(await sb.auth.setSession(session));
  },

  // ---- Gérant : équipe
  // Les salaires sont dans une table à part, lisible seulement par les administrateurs
  async employees() {
    const [emps, sal] = await Promise.all([
      sb.from('employees').select(EMP_COLS).order('active', { ascending: false }).order('role').order('first_name').then(check),
      sb.from('salaires').select('employee_id,salaire_brut,taux_horaire').then(r => r.data || []),
    ]);
    return emps.map(e => ({ ...e, ...(sal.find(x => x.employee_id === e.id) || { salaire_brut: 0, taux_horaire: 0 }) }));
  },
  async saveEmployee(e, avecSalaire = false) {
    const q = e.id ? sb.from('employees').update(empRow(e)).eq('id', e.id) : sb.from('employees').insert(empRow(e));
    const saved = check(await q.select(EMP_COLS).single());
    if (avecSalaire) {
      check(await sb.from('salaires').upsert({ employee_id: saved.id, salaire_brut: Number(e.salaire_brut) || 0, taux_horaire: Number(e.taux_horaire) || 0, updated_at: new Date().toISOString() }));
    }
    return { ...saved, salaire_brut: Number(e.salaire_brut) || 0, taux_horaire: Number(e.taux_horaire) || 0 };
  },
  async deleteEmployee(id) {
    const { data: { session } } = await sb.auth.getSession();
    await fonctionServeur('compte-salarie', { action: 'supprimer', employee_id: id }, session.access_token).catch(() => {});
    check(await sb.from('employees').delete().eq('id', id));
  },
  async genererCode(id) { return check(await sb.rpc('generer_code', { p_employee: id })); },

  async reglages() {
    const r = check(await sb.from('reglages').select('*').maybeSingle());
    const defauts = { seuil_retard: 15, taux_charges: 30, valeur_repas: 4.35, charges_fixes: 0, taux_matiere: 30, taux_variables: 5, tva_moyenne: 10, types_salaries: ['conges', 'repos', 'soiree', 'sans_solde', 'formation', 'autre'] };
    return { ...defauts, ...(r || {}) };
  },
  async saveReglages(r) { return check(await sb.from('reglages').upsert({ ...r, updated_at: new Date().toISOString() }).select().single()); },
  async compteursCp() { return check(await sb.rpc('compteurs_cp')) || {}; },
  async feries(annee) { return check(await sb.from('feries_annee').select('*').eq('annee', annee).maybeSingle()); },
  async saveFeries(annee, chomes, champs = {}) {
    return check(await sb.from('feries_annee').upsert({ annee, chomes, updated_at: new Date().toISOString(), ...champs }).select().single());
  },
  async feriesPublies(annee) { return check(await sb.rpc('feries_publies', { p_annee: annee })); },

  // ---- Mutuelle d'entreprise (administrateurs). Avant le script v20 : rien (l'appli continue sans).
  async mutuelle() { const r = await sb.from('mutuelle').select('*').maybeSingle(); return r.error ? null : (r.data || {}); },
  async saveMutuelle(x) {
    const { owner_id, updated_at, ...champs } = x;
    return check(await sb.from('mutuelle').upsert({ ...champs, ...(owner_id ? { owner_id } : {}), updated_at: new Date().toISOString() }).select().single());
  },
  async mutuelleSalaries() { const r = await sb.from('mutuelle_salaries').select('*'); return r.error ? [] : r.data; },
  async saveMutuelleSalarie(x) {
    const { owner_id, updated_at, ...champs } = x;
    return check(await sb.from('mutuelle_salaries').upsert({ ...champs, updated_at: new Date().toISOString() }).select().single());
  },
  async relevesMois(from, to) { const r = await sb.from('releves').select('employee_id,semaine,statut').gte('semaine', from).lte('semaine', to).neq('statut', 'remplace'); return r.error ? [] : r.data; },

  // ---- Registre unique du personnel et DPAE (administrateurs)
  async employeur() { return check(await sb.from('employeur').select('*').maybeSingle()) || {}; },
  async saveEmployeur(x) {
    const { owner_id, updated_at, ...champs } = x;
    return check(await sb.from('employeur').upsert({ ...champs, ...(owner_id ? { owner_id } : {}), updated_at: new Date().toISOString() }).select().single());
  },
  async presences() { return check(await sb.from('registre').select('employee_id,categorie,date_entree,date_sortie').limit(5000)); },
  async registre() { return check(await sb.from('registre').select('*').order('date_entree').order('created_at').limit(5000)); },
  async saveRegistre(r) {
    const { id, owner_id, created_at, updated_at, ...champs } = r;
    return check(id ? await sb.from('registre').update(champs).eq('id', id).select().single() : await sb.from('registre').insert(champs).select().single());
  },
  // ---- Coffre-fort des fiches de paie (administrateurs : tables ; salariés : fonctions)
  async bulletinsAdmin() { return check(await sb.from('bulletins').select('*').order('periode', { ascending: false }).order('depose_le', { ascending: false }).limit(5000)); },
  async deposerBulletin(e, periode, fichier) {
    if (fichier.size > 5 * 1024 * 1024) throw new Error('Fichier trop lourd (5 Mo maximum).');
    if (fichier.type && fichier.type !== 'application/pdf') throw new Error('Dépose la fiche de paie au format PDF.');
    const chemin = `${e.id}/${periode}-${Date.now()}.pdf`;
    check(await sb.storage.from('bulletins').upload(chemin, fichier, { contentType: 'application/pdf', upsert: false }));
    return check(await sb.from('bulletins').insert({ employee_id: e.id, salarie_nom: `${e.first_name} ${e.last_name || ''}`.trim(), periode, chemin }).select().single());
  },
  async lienBulletin(chemin, nom) { return check(await sb.storage.from('bulletins').createSignedUrl(chemin, 300, { download: nom || true })).signedUrl; },
  async fichierBulletin(chemin) { return check(await sb.storage.from('bulletins').download(chemin)); },
  async suiviBulletins() { return check(await sb.from('employees').select('id,bulletin_papier,bulletin_papier_le,bulletins_remis_le')); },
  async marquerBulletinsRemis(id) { check(await sb.from('employees').update({ bulletins_remis_le: new Date().toISOString() }).eq('id', id)); },
  async mesBulletins() { return check(await sb.rpc('mes_bulletins')) || { papier: false, fiches: [] }; },
  async bulletinVu(id) { check(await sb.rpc('bulletin_vu', { p_id: id })); },
  async choixBulletinPapier(papier) { check(await sb.rpc('choix_bulletin_papier', { p_papier: papier })); },

  // Accusé de réception de la DPAE : stockage privé, administrateurs uniquement, jamais supprimé
  async envoyerAccuseDpae(registreId, fichier) {
    if (fichier.size > 5 * 1024 * 1024) throw new Error('Fichier trop lourd (5 Mo maximum).');
    const ext = (fichier.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const chemin = `${registreId}/dpae-${Date.now()}.${ext}`;
    check(await sb.storage.from('registre').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false }));
    return chemin;
  },
  async lienAccuseDpae(chemin, nom) { return check(await sb.storage.from('registre').createSignedUrl(chemin, 300, { download: nom || true })).signedUrl; },
  // ---- Dossier du salarié (documents d'embauche et de départ), réservé aux administrateurs
  async dossier(employeeId) {
    const [docs, etat] = await Promise.all([
      sb.from('dossier_documents').select('*').eq('employee_id', employeeId).then(check),
      sb.from('dossier_salaries').select('*').eq('employee_id', employeeId).maybeSingle().then(r => r.data || {}),
    ]);
    return { docs, etat };
  },
  async dossierTous() { const r = await sb.from('dossier_documents').select('employee_id,code,statut'); return r.error ? null : r.data; },
  async dossierMaj(employeeId, code, phase, champs) {
    return check(await sb.from('dossier_documents').upsert({ employee_id: employeeId, code, phase, ...champs }, { onConflict: 'employee_id,code' }).select().single());
  },
  async dossierDeposer(employeeId, code, phase, fichier) {
    if (fichier.size > 10 * 1024 * 1024) throw new Error('Fichier trop lourd (10 Mo maximum).');
    const ligne = await this.dossierMaj(employeeId, code, phase, {});
    const ext = (fichier.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const chemin = `${ligne.owner_id}/${employeeId}/${code}-${Date.now()}.${ext}`;
    check(await sb.storage.from('dossiers').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false }));
    return this.dossierMaj(employeeId, code, phase, { fichier: chemin, fichier_nom: fichier.name.slice(0, 120) });
  },
  async dossierLien(chemin, nom) { return check(await sb.storage.from('dossiers').createSignedUrl(chemin, 300, { download: nom || true })).signedUrl; },
  async dossierValider(employeeId, phase, oui = true) { return check(await sb.rpc('dossier_valider', { p_employee: employeeId, p_phase: phase, p_oui: oui })); },
  async historiqueRegistre() { return check(await sb.from('registre_historique').select('*').order('modifie_le', { ascending: false }).limit(2000)); },

  // ---- Gérant : planning
  async shifts(from, to) { return check(await sb.from('shifts').select('*').gte('day', from).lte('day', to).limit(5000)).map(normShift); },
  async saveShift(s) {
    const r = s.id ? await sb.from('shifts').update(shiftRow(s)).eq('id', s.id).select().single() : await sb.from('shifts').insert(shiftRow(s)).select().single();
    return normShift(check(r));
  },
  async insertShifts(list) { if (!list.length) return []; return check(await sb.from('shifts').insert(list.map(shiftRow)).select()).map(normShift); },
  async deleteShift(id) { check(await sb.from('shifts').delete().eq('id', id)); },
  async deleteShiftsRange(from, to) { check(await sb.from('shifts').delete().gte('day', from).lte('day', to)); },
  async published(from, to) { return check(await sb.from('published_weeks').select('*').gte('week_start', from).lte('week_start', to)); },
  async publish(week) { return check(await sb.from('published_weeks').upsert({ week_start: week, published_at: new Date().toISOString() }).select().single()); },

  // ---- Gérant : demandes
  async requests(from, to) { return check(await sb.from('requests').select('*').gte('date_to', from).lte('date_from', to).order('date_from')); },
  // À traiter : demandes en attente + absences de droit déclarées mais pas encore vues
  async requestsATraiter() { return check(await sb.from('requests').select('*').or('status.eq.attente,and(status.eq.acceptee,vu.eq.false)').order('date_from')); },
  async decider(id, status, reponse, jours) {
    return check(await sb.from('requests').update({ status, reponse: reponse || '', decided_at: new Date().toISOString(), jours_decomptes: jours || 0, vu: true }).eq('id', id).select().single());
  },
  async majDemande(id, champs) { return check(await sb.from('requests').update(champs).eq('id', id).select().single()); },
  async createRequestGerant(r) { return check(await sb.from('requests').insert({ ...r, status: 'acceptee', vu: true, decided_at: new Date().toISOString() }).select().single()); },

  // ---- Gérant : pointages
  async pointages(from, to) { return check(await sb.from('pointages').select('*').gte('day', from).lte('day', to).order('start_at')); },
  async savePointage(p) {
    const row = { employee_id: p.employee_id, day: p.day, start_at: p.start_at, end_at: p.end_at, pause: Number(p.pause) || 0, modifie_par_gerant: true };
    return check(await (p.id ? sb.from('pointages').update(row).eq('id', p.id) : sb.from('pointages').insert(row)).select().single());
  },
  async deletePointage(id) { check(await sb.from('pointages').delete().eq('id', id)); },
  async effacerCodePointeuse(id) { check(await sb.rpc('effacer_code_pointeuse', { p_employee: id })); },

  // ---- Gérant : tablettes pointeuses
  async pointeuses() { return check(await sb.from('pointeuses').select('id,nom,active,created_at,derniere_utilisation').eq('active', true).order('created_at')); },
  async creerPointeuse(nom) { return check(await sb.rpc('creer_pointeuse', { p_nom: nom })); },
  async retirerPointeuse(id) { check(await sb.from('pointeuses').update({ active: false }).eq('id', id)); },

  // ---- Alertes et notifications (gérant, managers, administrateurs : chacun ne voit que les siennes)
  async alertes() { return check(await sb.from('alertes_equipe').select('id,type,employee_id,titre,corps,vue,created_at,lu_le').order('created_at', { ascending: false }).limit(80)); },
  async nbAlertesNonLues() {
    const { count, error } = await sb.from('alertes_equipe').select('id', { count: 'exact', head: true }).is('lu_le', null);
    if (error) throw new Error(traduire(error.message));
    return count || 0;
  },
  async marquerAlertesLues() { check(await sb.from('alertes_equipe').update({ lu_le: new Date().toISOString() }).is('lu_le', null)); },
  async prefsAlertes() { return check(await sb.from('alertes_prefs').select('prefs').maybeSingle())?.prefs || {}; },
  async savePrefsAlertes(prefs) {
    const { data: { session } } = await sb.auth.getSession();
    check(await sb.from('alertes_prefs').upsert({ user_id: session.user.id, prefs, updated_at: new Date().toISOString() }));
  },
  // Clé publique des notifications : lue dans la base (v18), sinon par la fonction serveur
  async clePush() {
    const { data, error } = await sb.rpc('push_cle');
    if (!error && data) return data;
    return (await fonctionServeur('notifier', { action: 'cle' })).cle;
  },
  // ---- Relevés d'heures signés (v18)
  async relevesSemaine(semaine) { return check(await sb.rpc('releves_semaine', { p_semaine: semaine })) || []; },
  async relevesEnvoyer(semaine) { return check(await sb.rpc('releves_envoyer', { p_semaine: semaine })); },
  async releveContresigner(id) { check(await sb.rpc('releve_contresigner', { p_id: id })); },
  async mesReleves() { return check(await sb.rpc('mes_releves')) || []; },
  async releveSigner(id, accord, empreinte, pin, commentaire, appareil) {
    return check(await sb.rpc('releve_signer', { p_id: id, p_accord: accord, p_empreinte: empreinte, p_pin: pin, p_commentaire: commentaire || '', p_appareil: appareil || '' }));
  },
  async marquerRelevesLus() { await sb.from('alertes_equipe').update({ lu_le: new Date().toISOString() }).eq('type', 'releve').is('lu_le', null); },
  async abonnerPush(abo, appareil) {
    const j = abo.toJSON();
    check(await sb.rpc('push_abonner', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_appareil: appareil || '' }));
  },
  async desabonnerPush(endpoint) { check(await sb.rpc('push_desabonner', { p_endpoint: endpoint })); },
  async testPush() {
    const { data: { session } } = await sb.auth.getSession();
    return fonctionServeur('notifier', { action: 'test' }, session.access_token);
  },

  // ---- Salarié
  async planningEquipe(from, to) {
    const d = check(await sb.rpc('planning_equipe', { p_from: from, p_to: to })) || { shifts: [], semaines: [], absences: [] };
    d.shifts = (d.shifts || []).map(s => ({ ...s, start: hhmm(s.start), end: hhmm(s.end) }));
    return d;
  },
  // Horaires du restaurant et commentaires du jour (v17) ; sans le script v17, renvoient null
  async horairesRestaurant() {
    const r = await sb.from('horaires_restaurant').select('jour_semaine,horaires');
    if (r.error) return null;
    return Object.fromEntries(r.data.map(x => [x.jour_semaine, x.horaires]));
  },
  async planningJours(from, to) {
    const r = await sb.from('planning_jours').select('day,horaires,commentaire').gte('day', from).lte('day', to);
    if (r.error) return null;
    return Object.fromEntries(r.data.map(x => [x.day, x]));
  },
  async saveHoraireType(jour, horaires) {
    check(await sb.from('horaires_restaurant').upsert({ jour_semaine: jour, horaires: horaires || '', updated_at: new Date().toISOString() }));
  },
  async savePlanningJour(day, horaires, commentaire) {
    if (!horaires && !commentaire) { check(await sb.from('planning_jours').delete().eq('day', day)); return null; }
    return check(await sb.from('planning_jours').upsert({ day, horaires: horaires || '', commentaire: commentaire || '', updated_at: new Date().toISOString() }).select().single());
  },
  async infosJours(from, to) {
    const r = await sb.rpc('planning_infos_jours', { p_from: from, p_to: to });
    return r.error || !Array.isArray(r.data) ? [] : r.data;
  },
  async typesAutorises() { const d = (await sb.rpc('types_demande_autorises')).data; return Array.isArray(d) ? d : null; },
  async mesDemandes() { return check(await sb.rpc('mes_demandes')); },
  async creerDemande(type, from, to, motif, sousType = '') { return check(await sb.rpc('creer_demande', { p_type: type, p_from: from, p_to: to, p_motif: motif, p_sous_type: sousType })); },
  async joindreJustificatif(id, chemin) { check(await sb.rpc('joindre_justificatif', { p_id: id, p_chemin: chemin })); },

  // ---- Justificatifs (stockage privé : gérant + salarié concerné uniquement)
  async envoyerJustificatif(requestId, fichier) {
    if (fichier.size > 5 * 1024 * 1024) throw new Error('Fichier trop lourd (5 Mo maximum).');
    const ext = (fichier.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const chemin = `${requestId}/${Date.now()}.${ext}`;
    check(await sb.storage.from('justificatifs').upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false }));
    return chemin;
  },
  async lienJustificatif(chemin) { return check(await sb.storage.from('justificatifs').createSignedUrl(chemin, 300)).signedUrl; },
  async annulerDemande(id) { check(await sb.rpc('annuler_demande', { p_id: id })); },
  // ---- Copilote (v27)
  async copiloteDonnees(debut, fin) { return check(await sb.rpc('copilote_donnees', { p_debut: debut, p_fin: fin })); },
  async copiloteProduits(debut, fin) { return check(await sb.rpc('copilote_produits', { p_debut: debut, p_fin: fin })); },
  async copiloteMeteoJours(debut, fin) { return check(await sb.rpc('copilote_meteo_jours', { p_debut: debut, p_fin: fin })); },
  async tableauEquipe() { return check(await sb.rpc('tableau_equipe')); },
  async coutPersonnel(debut, fin) { return check(await sb.rpc('cout_personnel_jours', { p_debut: debut, p_fin: fin })); },
  async copiloteReglages(r) {
    const l = check(await sb.from('copilote_reglages').update(r).gte('loyer', 0).select('loyer'));   // une seule ligne : la règle d'accès limite à l'établissement
    if (!l.length) check(await sb.from('copilote_reglages').insert(r));
  },
  async copiloteVentes(l) { check(await sb.from('copilote_ventes').upsert(l, { onConflict: 'owner_id,jour' })); },
  async copiloteVider() { check(await sb.from('copilote_ventes').delete().gte('jour', '1900-01-01')); },
  async copiloteMeteo(oui) { check(await sb.rpc('copilote_meteo_activer', { p_oui: oui })); },
  // ---- Cagnotte de primes (v25) : calculs dans la base
  async mesPrimes() { return check(await sb.rpc('primes_moi')); },
  async primesTrimestres() { return check(await sb.from('primes_trimestres').select('*').order('debut', { ascending: false })); },
  async primesGerant(id) { return check(await sb.rpc('primes_gerant', { p_id: id })); },
  async primesDefis(id) { return check(await sb.from('primes_defis').select('*').eq('trimestre_id', id).order('created_at')); },
  async primesCreer(r) { return check(await sb.from('primes_trimestres').insert(r).select().single()); },
  async primesMaj(id, r) { return check(await sb.from('primes_trimestres').update(r).eq('id', id).select().single()); },
  async primesSuppr(id) { check(await sb.from('primes_trimestres').delete().eq('id', id)); },
  async primesJour(r) { check(await sb.from('primes_jours').upsert({ ...r, updated_at: new Date().toISOString() })); },
  async primesDefi({ id, ...r }) { check(await (id ? sb.from('primes_defis').update(r).eq('id', id) : sb.from('primes_defis').insert(r))); },
  async primesDefiSuppr(id) { check(await sb.from('primes_defis').delete().eq('id', id)); },
  async primesJustifier(pointageId, oui) { check(await (oui ? sb.from('primes_justifies').upsert({ pointage_id: pointageId }) : sb.from('primes_justifies').delete().eq('pointage_id', pointageId))); },
  // Objectif de l'année (v26)
  async gpsEtat() { return check(await sb.rpc('gps_etat')); },
  async gpsEssayer(annee, r) { return check(await sb.rpc('gps_essayer', { p_annee: annee, p: r })); },
  async gpsDecider(annee, r) { return check(await sb.rpc('gps_decider', { p_annee: annee, p: r })); },
  async gpsAnnuler(id) { return check(await sb.rpc('gps_annuler', { p_id: id })); },
  async primesAnnees() { return check(await sb.from('primes_annees').select('*').order('debut', { ascending: false })); },
  async primesAnnee(id) { return check(await sb.rpc('primes_annee', { p_id: id })); },
  async primesAnneeCreer(r) { return check(await sb.from('primes_annees').insert(r).select().single()); },
  async primesAnneeMaj(id, r) { return check(await sb.from('primes_annees').update(r).eq('id', id).select().single()); },
  async primesAnneeSuppr(id) { check(await sb.from('primes_annees').delete().eq('id', id)); },
  async primesAnneeAppliquer(id, debut = false) { return check(await sb.rpc('primes_annee_appliquer', { p_id: id, p_debut: debut })); },
  async primesReprendre(id) { check(await sb.rpc('primes_reprendre', { p_id: id })); },
  async primesCloturer(id, oui) { check(await sb.rpc('primes_cloturer', { p_id: id, p_oui: oui })); },
  async definirCodePointeuse(pin) { check(await sb.rpc('definir_code_pointeuse', { p_pin: pin })); },
  async mesPointages(from, to) { return check(await sb.rpc('mes_pointages', { p_from: from, p_to: to })); },
};
