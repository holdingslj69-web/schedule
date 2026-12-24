// Primes › Année : l'objectif de l'année, réparti par trimestre, mois, semaine et jour. Calculs dans la base (supabase/v26.sql).
import { db } from './data.js';
import { $, $$, toast, confirmer } from './ui.js';
import { today } from './dates.js';

const eur = x => `${Math.round(Number(x || 0)).toLocaleString('fr-FR')} €`;
const dateFr = (iso, o) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', o);
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avril', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const JOURS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
// Force des mois tirée du business plan (ventes mensuelles, fermetures d'août et de fin décembre comprises) : 100 = mois moyen
const SAISONS = {
  demarrage: ['Première année', [98, 96, 108, 96, 122, 127, 131, 78, 96, 85, 85, 78]],
  normale: ['Année normale', [98, 90, 101, 91, 116, 120, 124, 73, 120, 100, 92, 75]],
};
const BUSINESS_PLAN = 514500;   // ventes prévues, année 1, hors taxes
const POINT_MORT = 478500;   // business plan, année 1, hors taxes
const POIDS = [100, 100, 100, 100, 100, 56, 56];
const lundi = iso => { const d = new Date(`${iso}T12:00Z`); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };

export function carteAnnee(a, mois, jours, titreTrim) {
  const somme = (l, k) => l.reduce((s, x) => s + Number(x[k] || 0), 0);
  let plan = '';
  if (a && mois) {
    const fait = somme(mois, 'realise'), auj = today();
    const lignes = [0, 1, 2, 3].map(q => {
      const l = mois.slice(q * 3, q * 3 + 3), vendu = l.some(m => m.realise != null);
      return `<tr class="pr-tot"><td>Trimestre ${q + 1}${l[0].fige ? ' 🔒' : ''}</td><td>${eur(somme(l, 'depart'))}</td><td>${eur(somme(l, 'ajuste'))}</td><td>${vendu ? eur(somme(l, 'realise')) : '–'}</td></tr>`
        + l.map(m => `<tr><td>${dateFr(m.mois, { month: 'long', year: 'numeric' })}</td><td>${eur(m.depart)}</td><td>${eur(m.ajuste)}</td><td>${m.realise != null ? eur(m.realise) : '–'}</td></tr>`).join('');
    }).join('');
    const sem = {};
    (jours || []).forEach(j => { const s = sem[lundi(j.jour)] ||= { d: 0, a: 0, r: null }; s.d += Number(j.objectif); s.a += Number(j.ventes ?? j.cap ?? j.objectif); if (j.ventes != null) s.r = (s.r || 0) + Number(j.ventes); });
    const suite = (jours || []).filter(j => j.ouvert && j.ventes == null && j.jour >= auj).slice(0, 7);
    plan = `<div class="pr-heros"><p>Objectif de l'année, hors taxes</p><div class="pr-gros">${eur(a.objectif)}</div>
        <p>${fait ? `Déjà vendu : <strong>${eur(fait)}</strong>. Reste à faire : <strong>${eur(Math.max(0, a.objectif - fait))}</strong>.` : 'Les ventes saisies chaque soir s\'ajouteront ici.'}</p>
        <div class="pr-barre"><i style="width:${Math.min(100, fait / a.objectif * 100)}%"></i></div></div>
      ${suite.length ? `<div class="card"><h3>Les prochains jours</h3><div class="table-scroll"><table class="table-mini pr-plan"><thead><tr><th>Jour</th><th>Départ</th><th>Ajusté</th></tr></thead><tbody>${suite.map(j => `<tr><td>${dateFr(j.jour, { weekday: 'long', day: 'numeric', month: 'long' })}</td><td>${eur(j.objectif)}</td><td><strong>${eur(j.cap)}</strong></td></tr>`).join('')}</tbody></table></div><p class="muted small">Recalculé après chaque saisie du soir.</p></div>` : ''}
      <div class="card"><h3>Trimestres et mois</h3><div class="table-scroll"><table class="table-mini pr-plan"><thead><tr><th></th><th>Départ</th><th>Ajusté</th><th>Vendu</th></tr></thead><tbody>${lignes}</tbody></table></div>
        <p class="muted small">🔒 Trimestre commencé, montré à l'équipe ou clôturé : son objectif ne bouge plus, car l'équipe a reçu ses règles. Ce qui manque à la fin est réparti sur les trimestres suivants. L'objectif ajusté ne descend jamais sous ton point mort.</p></div>
      ${Object.keys(sem).length ? `<div class="card"><details><summary>Semaine par semaine, ${titreTrim}</summary><div class="table-scroll"><table class="table-mini pr-plan"><thead><tr><th>Semaine du</th><th>Départ</th><th>Ajusté</th><th>Vendu</th></tr></thead><tbody>${Object.entries(sem).map(([k, s]) => `<tr><td>${dateFr(k, { day: 'numeric', month: 'short' })}</td><td>${eur(s.d)}</td><td>${eur(s.a)}</td><td>${s.r != null ? eur(s.r) : '–'}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Ajusté : ce qui est déjà vendu, plus l'objectif des jours restants.</p></details></div>` : ''}`;
  }
  const s = a?.saison || SAISONS.demarrage[1], p = a?.poids || POIDS, tva = a?.tva ?? 11.7;
  const auj = today().slice(0, 7);
  const form = `<form id="f-annee">
      <div class="row"><label>Ventes à faire dans l'année, €<input type="number" name="objectif" min="1" step="any" required value="${a ? Math.round(a.objectif) : ''}" placeholder="650000"></label>
        <label>Ce montant est<select name="ttc"><option value="1" ${a ? '' : 'selected'}>TTC</option><option value="0" ${a ? 'selected' : ''}>hors taxes</option></select></label>
        <label>Premier mois<input type="month" name="mois" required value="${a ? a.debut.slice(0, 7) : auj > '2027-09' ? auj : '2027-09'}" ${a ? 'disabled' : ''}></label></div>
      <p class="note" id="pr-conv" aria-live="polite"></p>
      <div class="row"><label>Point mort de l'année, € hors taxes<input type="number" name="point_mort" min="0" step="any" required value="${a ? Math.round(a.point_mort) : POINT_MORT}"></label>
        <label>TVA moyenne, %<input type="number" name="tva" min="0" max="20" step="0.1" required value="${tva}"></label></div>
      <p class="small pr-titre">Force de chaque mois : 100 pour un mois moyen, 0 si tu es fermé.</p>
      <div class="boutons pr-saisons">${Object.entries(SAISONS).map(([k, [n]]) => `<button type="button" class="btn petit" data-saison="${k}">${n}</button>`).join('')}</div>
      <div class="pr-sept">${MOIS.map((m, i) => `<label>${m}<input type="number" min="0" step="any" name="s${i}" value="${s[i]}"></label>`).join('')}</div>
      <p class="small pr-titre">Force de chaque jour : 100 pour un jour normal, 0 si tu es fermé.</p>
      <div class="pr-sept">${JOURS.map((m, i) => `<label>${m}<input type="number" min="0" step="any" name="j${i}" value="${p[i]}"></label>`).join('')}</div>
      <p class="muted small">Le point mort, les mois et les jours viennent de ton business plan. Ce sont des prévisions : corrige-les avec tes vrais chiffres et ton comptable.</p>
      <button class="btn primary">${a ? 'Enregistrer et recalculer' : 'Répartir sur l\'année'}</button></form>`;
  return `${plan}<div class="card">${a ? `<details><summary>Changer l'objectif de l'année</summary>${form}</details>` : `<h3>Ton objectif de l'année</h3><p class="small">Donne les ventes que tu veux faire dans l'année. L'appli les répartit par trimestre, mois, semaine et jour, puis s'adapte à chaque saisie du soir.</p>${form}`}</div>`;
}

export function brancherAnnee(v, a, apres) {
  const f = $('#f-annee', v); if (!f) return;
  const n = k => Number(f[k].value || 0);
  const ht = () => n('objectif') / (f.ttc.value === '1' ? 1 + n('tva') / 100 : 1);
  const redire = () => {
    const h = ht(), pm = n('point_mort'), z = $('#pr-conv', v);
    z.hidden = !h; if (!h) return;
    z.textContent = `${f.ttc.value === '1' ? `Soit ${eur(h)} hors taxes. ` : ''}${h < pm ? `C'est sous ton point mort (${eur(pm)}) : à ce niveau, tu perds de l'argent.` : pm ? `C'est ${eur(h - pm)} au-dessus de ton point mort.` : ''}${!a && h > BUSINESS_PLAN * 1.05 ? ` Attention : c'est ${Math.round((h / BUSINESS_PLAN - 1) * 100)} % de plus que ton business plan, année 1 (${eur(BUSINESS_PLAN)}). L'équipe risque de ne jamais voir de prime. Un objectif réaliste pour commencer : ${eur(BUSINESS_PLAN)} hors taxes.` : ''}`;
  };
  f.addEventListener('input', redire); f.addEventListener('change', redire); redire();
  $$('[data-saison]', f).forEach(b => b.addEventListener('click', () => { SAISONS[b.dataset.saison][1].forEach((x, i) => { f[`s${i}`].value = x; }); toast(`${b.textContent} : mois remplis.`); }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const r = { objectif: Math.round(ht()), point_mort: n('point_mort'), tva: n('tva'), saison: MOIS.map((_, i) => n(`s${i}`)), poids: JOURS.map((_, i) => n(`j${i}`)) };
    if (r.objectif < r.point_mort) return toast('L\'objectif doit être au-dessus du point mort.');
    if (!r.saison.some(x => x) || !r.poids.some(x => x)) return toast('Il faut au moins un mois et un jour ouverts.');
    if (a && !await confirmer('Recalculer l\'année ?', 'Les trimestres pas encore montrés à l\'équipe prendront leurs nouveaux objectifs. Les autres ne changent pas.', 'Recalculer')) return;
    try {
      const id = a ? a.id : (await db.primesAnneeCreer({ ...r, debut: `${f.mois.value}-01` })).id;
      if (a) await db.primesAnneeMaj(id, r);
      try { await db.primesAnneeAppliquer(id, true); } catch (err) { if (!a) await db.primesAnneeSuppr(id); throw err; }
      toast(a ? 'Année recalculée.' : 'Année répartie.'); await apres();
    } catch (err) { toast(err.message); }
  });
}
