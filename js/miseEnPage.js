// Impression du planning : aperçu de la feuille A4 paysage, ajustement automatique sur une seule page,
// ou échelle, marges et position choisies à la main. Les réglages sont gardés sur l'appareil.
import { $, $$, esc, modal } from './ui.js';

const MM = 96 / 25.4;                       // pixels CSS par millimètre
const PAGE = { l: 297, h: 210 };            // A4 paysage
const MARGES = { etroites: 5, normales: 10, larges: 15 };
const CLE = 'schedule-impression';

const lire = () => { try { return { auto: true, echelle: 100, marges: 'normales', position: 'centre', ...JSON.parse(localStorage.getItem(CLE) || '{}') }; } catch { return { auto: true, echelle: 100, marges: 'normales', position: 'centre' }; } };
const garder = r => { try { localStorage.setItem(CLE, JSON.stringify(r)); } catch { /* réglage non gardé */ } };

// Hauteur (en mm) du contenu mis en page sur une largeur donnée (mm)
function hauteur(html, largeurMm) {
  const m = document.createElement('div');
  m.className = 'pp-zone pp-mesure';
  m.style.cssText = `position:absolute;left:-99999px;top:0;width:${largeurMm}mm;visibility:hidden`;
  m.innerHTML = html;
  document.body.appendChild(m);
  const h = m.getBoundingClientRect().height / MM;
  m.remove();
  return h;
}

// Échelle maximale (≤ 100 %) pour que tout tienne sur une page
function echelleAjustee(html, r) {
  const marge = MARGES[r.marges] ?? 10, L = PAGE.l - 2 * marge, H = (PAGE.h - 2 * marge - 2) * 0.98;
  if (hauteur(html, L) <= H) return 1;
  let bas = 0.3, haut = 1;
  for (let i = 0; i < 12; i++) {
    const s = (bas + haut) / 2;
    if (hauteur(html, L / s) * s <= H) bas = s; else haut = s;
  }
  return Math.floor(bas * 100) / 100;
}

// Feuille : une page dont le contenu est réduit (zoom) et placé (centré ou en haut)
function feuille(html, r, s) {
  const marge = MARGES[r.marges] ?? 10, L = PAGE.l - 2 * marge, H = PAGE.h - 2 * marge - 2;
  return `<div class="pp-page" style="height:${H}mm;width:${L}mm;display:flex;flex-direction:column;align-items:center;justify-content:${r.position === 'haut' ? 'flex-start' : 'center'};overflow:hidden">
    <div class="pp-zone" style="zoom:${s};width:${L / s}mm">${html}</div></div>`;
}

const echelleDe = (html, r) => r.auto ? echelleAjustee(html, r) : Math.max(0.3, Math.min(1.5, (Number(r.echelle) || 100) / 100));
const depasse = (html, r, s) => { const marge = MARGES[r.marges] ?? 10; return hauteur(html, (PAGE.l - 2 * marge) / s) * s > PAGE.h - 2 * marge - 2; };

export function imprimerFeuille(html, r = lire()) {
  const s = echelleDe(html, r), marge = MARGES[r.marges] ?? 10;
  $('#print').innerHTML = feuille(html, r, s);
  const page = document.createElement('style');
  page.textContent = `@media print { @page { size: A4 landscape; margin: ${marge}mm; } }`;
  document.head.appendChild(page);
  const fini = () => { page.remove(); window.removeEventListener('afterprint', fini); };
  window.addEventListener('afterprint', fini);
  window.print();
}

// Fenêtre d'aperçu avant impression
export async function apercuImpression(html, { titre = 'Imprimer le planning' } = {}) {
  let r = lire();
  const { action: choix } = await modal({
    titre,
    large: true,
    corps: `<div class="pp-apercu-boite"><div class="pp-apercu" id="pp-apercu"><div class="pp-apercu-page" id="pp-apercu-page"></div></div></div>
      <p class="small" id="pp-etat"></p>
      <div class="pp-reglages">
        <fieldset><legend>Taille</legend>
          <label class="ligne-choix"><input type="radio" name="pp-taille" value="auto" ${r.auto ? 'checked' : ''}> Ajuster à une page (conseillé)</label>
          <label class="ligne-choix"><input type="radio" name="pp-taille" value="main" ${r.auto ? '' : 'checked'}> Choisir la taille : <strong id="pp-pct">${r.echelle} %</strong></label>
          <input type="range" id="pp-echelle" min="40" max="130" step="5" value="${r.echelle}" ${r.auto ? 'disabled' : ''} aria-label="Taille en pourcentage">
        </fieldset>
        <fieldset><legend>Marges</legend>
          ${Object.entries({ etroites: 'Étroites', normales: 'Normales', larges: 'Larges' }).map(([k, l]) => `<label class="ligne-choix"><input type="radio" name="pp-marges" value="${k}" ${r.marges === k ? 'checked' : ''}> ${l}</label>`).join('')}
        </fieldset>
        <fieldset><legend>Place sur la feuille</legend>
          <label class="ligne-choix"><input type="radio" name="pp-position" value="centre" ${r.position !== 'haut' ? 'checked' : ''}> Centré</label>
          <label class="ligne-choix"><input type="radio" name="pp-position" value="haut" ${r.position === 'haut' ? 'checked' : ''}> En haut</label>
        </fieldset>
      </div>
      <p class="muted small">Dans la fenêtre d'impression, laisse l'échelle à 100 % et l'orientation « Paysage ». Pour un fichier PDF, choisis « Enregistrer au format PDF ».</p>`,
    actions: [{ label: 'Annuler', value: 'cancel', submit: false }, { spacer: true }, { label: '🖨️ Imprimer', value: 'imprimer', cls: 'primary' }],
    onOpen: f => {
      const maj = () => {
        r = {
          auto: $('[name=pp-taille]:checked', f).value === 'auto',
          echelle: Number($('#pp-echelle', f).value),
          marges: $('[name=pp-marges]:checked', f).value,
          position: $('[name=pp-position]:checked', f).value,
        };
        $('#pp-echelle', f).disabled = r.auto;
        $('#pp-pct', f).textContent = `${r.echelle} %`;
        const s = echelleDe(html, r), marge = MARGES[r.marges];
        const page = $('#pp-apercu-page', f), boite = $('#pp-apercu', f);
        page.style.padding = `${marge}mm`;
        page.innerHTML = feuille(html, r, s);
        page.style.transform = `scale(${boite.clientWidth / (PAGE.l * MM)})`;
        const trop = !r.auto && depasse(html, r, s);
        $('#pp-etat', f).innerHTML = trop
          ? '⚠️ <strong>Trop grand : le bas du planning sera coupé.</strong> Baisse la taille ou choisis « Ajuster à une page ».'
          : `✅ Tient sur <strong>une seule page</strong> A4 paysage${r.auto ? ` (taille ${Math.round(s * 100)} %)` : ''}.`;
      };
      $$('input', f).forEach(i => i.addEventListener('input', maj));
      requestAnimationFrame(maj);
      window.addEventListener('resize', maj, { once: true });
    },
  });
  if (choix !== 'imprimer') return;
  garder(r);
  imprimerFeuille(html, r);
}
