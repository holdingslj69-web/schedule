// Image (PNG) du planning de l'équipe, à envoyer par WhatsApp, SMS ou e-mail.
// Dessinée directement (pas de capture d'écran) : nette sur téléphone, mêmes couleurs que le tableau en ligne.
// Contenu : uniquement le planning de l'équipe (pas de coûts, d'heures sup ni d'alertes ; absences sans motif).

const POLICE = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const C = { vert: '#1f3d2f', creme: '#f7f3ea', bord: '#e4ddcc', gris: '#6b6a63', pale: '#b9b3a3', entete: '#f3eee2', total: '#fbf8f1', abs: '#efe3c8', absTxt: '#6b4e12', ferie: '#fde9dc' };
const L = { marge: 28, nom: 190, jour: 150, total: 82, entete: 58, titre: 84 };

function arrondi(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function couper(ctx, texte, largeur) {
  texte = String(texte ?? '');
  if (ctx.measureText(texte).width <= largeur) return texte;
  while (texte.length > 1 && ctx.measureText(texte + '…').width > largeur) texte = texte.slice(0, -1);
  return texte + '…';
}
// Découpe un texte en lignes (au plus n) qui tiennent dans la largeur
function lignes(ctx, texte, largeur, n = 3) {
  const mots = String(texte || '').split(/\s+/).filter(Boolean), res = [];
  let cur = '';
  for (const m of mots) {
    const t = cur ? `${cur} ${m}` : m;
    if (ctx.measureText(t).width <= largeur || !cur) cur = t; else { res.push(cur); cur = m; }
  }
  if (cur) res.push(cur);
  if (res.length > n) { res.length = n; res[n - 1] = couper(ctx, res[n - 1] + ' …', largeur); }
  return res.map(l => couper(ctx, l, largeur));
}

const hCellule = c => Math.max(38, 10 + c.abs.length * 26 + c.creneaux.reduce((t, x) => t + (x.pause ? 44 : 32), 0));

// d = { etablissement, semaine, jours:[{nom, date, ferie}], infos:[{label, valeurs[7]}], lignes:[{groupe, fond, texte} | {nom, couleur, fond, cellules[7], total}], legende, pied }
export function dessinerPlanning(d, echelle = 2) {
  const largeur = L.marge * 2 + L.nom + L.jour * 7 + L.total;
  const mesure = document.createElement('canvas').getContext('2d');
  mesure.font = `13px ${POLICE}`;
  const hInfos = d.infos.map(i => 14 + 17 * Math.max(1, ...i.valeurs.map(v => lignes(mesure, v, L.jour - 14).length)));
  const hLignes = d.lignes.map(l => l.groupe ? 32 : Math.max(38, ...l.cellules.map(hCellule)));
  const hTable = L.entete + hInfos.reduce((a, b) => a + b, 0) + hLignes.reduce((a, b) => a + b, 0);
  const hauteur = L.marge + L.titre + hTable + 70 + L.marge;

  const cv = document.createElement('canvas');
  cv.width = Math.round(largeur * echelle); cv.height = Math.round(hauteur * echelle);
  const ctx = cv.getContext('2d');
  ctx.scale(echelle, echelle);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, largeur, hauteur);
  ctx.textBaseline = 'middle';

  // En-tête : logo, établissement, semaine
  let y = L.marge;
  arrondi(ctx, L.marge, y + 6, 52, 52, 12); ctx.fillStyle = C.vert; ctx.fill();
  ctx.fillStyle = C.creme; ctx.font = `700 30px Georgia, serif`; ctx.textAlign = 'center'; ctx.fillText('S', L.marge + 26, y + 33);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.vert; ctx.font = `700 26px Georgia, serif`;
  ctx.fillText(couper(ctx, `${d.etablissement} · Planning de l'équipe`, largeur - 2 * L.marge - 70), L.marge + 68, y + 20);
  ctx.fillStyle = C.gris; ctx.font = `17px ${POLICE}`; ctx.fillText(`Semaine ${d.semaine}`, L.marge + 68, y + 48);
  y += L.titre;

  const x0 = L.marge, xJour = i => x0 + L.nom + i * L.jour, xTotal = x0 + L.nom + 7 * L.jour, xFin = xTotal + L.total;
  // Cadre arrondi du tableau
  ctx.save(); arrondi(ctx, x0, y, xFin - x0, hTable, 12); ctx.clip();

  // Ligne des jours
  ctx.fillStyle = C.entete; ctx.fillRect(x0, y, xFin - x0, L.entete);
  ctx.fillStyle = C.gris; ctx.font = `600 14px ${POLICE}`; ctx.fillText('Équipe', x0 + 12, y + L.entete / 2);
  d.jours.forEach((j, i) => {
    if (j.ferie) { ctx.fillStyle = C.ferie; ctx.fillRect(xJour(i), y, L.jour, L.entete); }
    ctx.textAlign = 'center';
    ctx.fillStyle = C.gris; ctx.font = `600 14px ${POLICE}`; ctx.fillText(j.nom, xJour(i) + L.jour / 2, y + (j.ferie ? 15 : 20));
    ctx.fillStyle = '#1d1d1b'; ctx.font = `700 15px ${POLICE}`; ctx.fillText(j.date, xJour(i) + L.jour / 2, y + (j.ferie ? 32 : 40));
    if (j.ferie) { ctx.fillStyle = '#8a3b12'; ctx.font = `11px ${POLICE}`; ctx.fillText(couper(ctx, `${j.ferie} · fermé`, L.jour - 10), xJour(i) + L.jour / 2, y + 48); }
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center'; ctx.fillStyle = C.gris; ctx.font = `600 14px ${POLICE}`; ctx.fillText('Total', xTotal + L.total / 2, y + L.entete / 2); ctx.textAlign = 'left';
  const traits = [];
  traits.push(y + L.entete);
  y += L.entete;

  // Horaires du restaurant / infos du jour
  d.infos.forEach((info, k) => {
    const h = hInfos[k];
    ctx.fillStyle = '#fbf8f1'; ctx.fillRect(x0, y, xFin - x0, h);
    ctx.fillStyle = '#1d1d1b'; ctx.font = `700 13px ${POLICE}`; ctx.fillText(couper(ctx, info.label, L.nom - 20), x0 + 12, y + h / 2);
    ctx.font = `13px ${POLICE}`; ctx.fillStyle = '#3d3c38'; ctx.textAlign = 'center';
    info.valeurs.forEach((v, i) => lignes(ctx, v, L.jour - 14).forEach((t, n) => ctx.fillText(t, xJour(i) + L.jour / 2, y + 15 + n * 17)));
    ctx.textAlign = 'left';
    y += h; traits.push(y);
  });

  // Salariés, regroupés (salle, cuisine…)
  d.lignes.forEach((l, k) => {
    const h = hLignes[k];
    if (l.groupe) {
      ctx.fillStyle = l.fond; ctx.fillRect(x0, y, xFin - x0, h);
      ctx.fillStyle = l.texte; ctx.font = `700 14px ${POLICE}`; ctx.fillText(l.groupe, x0 + 12, y + h / 2);
      y += h; traits.push(y); return;
    }
    ctx.fillStyle = l.fond || '#fff'; ctx.fillRect(x0, y, xTotal - x0, h);
    ctx.fillStyle = C.total; ctx.fillRect(xTotal, y, L.total, h);
    ctx.beginPath(); ctx.arc(x0 + 17, y + h / 2, 6, 0, Math.PI * 2); ctx.fillStyle = l.couleur; ctx.fill();
    ctx.fillStyle = '#1d1d1b'; ctx.font = `700 15px ${POLICE}`; ctx.fillText(couper(ctx, l.nom, L.nom - 40), x0 + 30, y + h / 2);
    l.cellules.forEach((c, i) => {
      let yy = y + 6;
      const xc = xJour(i) + 7, wc = L.jour - 14;
      for (const a of c.abs) {
        arrondi(ctx, xc, yy, wc, 22, 6); ctx.fillStyle = C.abs; ctx.fill();
        ctx.fillStyle = C.absTxt; ctx.font = `600 12px ${POLICE}`; ctx.textAlign = 'center'; ctx.fillText(couper(ctx, a, wc - 8), xc + wc / 2, yy + 11); ctx.textAlign = 'left';
        yy += 26;
      }
      for (const s of c.creneaux) {
        const hc = s.pause ? 40 : 28;
        arrondi(ctx, xc, yy, wc, hc, 7); ctx.fillStyle = l.couleur; ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
        ctx.font = `700 15px ${POLICE}`; ctx.fillText(couper(ctx, s.h, wc - 6), xc + wc / 2, yy + (s.pause ? 13 : 14));
        if (s.pause) { ctx.font = `11px ${POLICE}`; ctx.fillText(couper(ctx, `☕ ${s.pause}`, wc - 6), xc + wc / 2, yy + 30); }
        ctx.textAlign = 'left';
        yy += hc + 4;
      }
      if (!c.abs.length && !c.creneaux.length) { ctx.fillStyle = C.pale; ctx.font = `13px ${POLICE}`; ctx.textAlign = 'center'; ctx.fillText('Repos', xJour(i) + L.jour / 2, y + h / 2); ctx.textAlign = 'left'; }
    });
    ctx.fillStyle = '#1d1d1b'; ctx.font = `700 15px ${POLICE}`; ctx.textAlign = 'center'; ctx.fillText(l.total, xTotal + L.total / 2, y + h / 2); ctx.textAlign = 'left';
    y += h; traits.push(y);
  });

  // Traits du tableau
  ctx.strokeStyle = C.bord; ctx.lineWidth = 1;
  const yHaut = L.marge + L.titre;
  traits.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, t + .5); ctx.lineTo(xFin, t + .5); ctx.stroke(); });
  [L.nom, ...Array.from({ length: 7 }, (_, i) => L.nom + (i + 1) * L.jour)].forEach(dx => { ctx.beginPath(); ctx.moveTo(x0 + dx + .5, yHaut); ctx.lineTo(x0 + dx + .5, y); ctx.stroke(); });
  ctx.restore();
  arrondi(ctx, x0 + .5, yHaut + .5, xFin - x0 - 1, hTable - 1, 12); ctx.strokeStyle = C.bord; ctx.stroke();

  // Légende et pied
  y += 24;
  ctx.fillStyle = C.gris; ctx.font = `14px ${POLICE}`; ctx.fillText(couper(ctx, d.legende, largeur - 2 * L.marge), L.marge, y);
  ctx.fillStyle = C.pale; ctx.font = `13px ${POLICE}`; ctx.fillText(couper(ctx, d.pied, largeur - 2 * L.marge), L.marge, y + 26);
  return cv;
}

export const imagePlanning = (d, echelle = 2) => new Promise(ok => {
  const cv = dessinerPlanning(d, echelle);
  cv.toBlob(b => ok({ blob: b, url: cv.toDataURL('image/png'), canvas: cv }), 'image/png');
});
