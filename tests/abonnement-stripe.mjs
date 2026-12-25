// Fonction serveur « abonnement-stripe » : Stripe et la base sont imités, aucun appel réel. node tests/abonnement-stripe.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { createHmac } from 'node:crypto'; import assert from 'node:assert/strict';
const env = { STRIPE_SECRET_KEY: 'sk_test_x', ABONNEMENT_STRIPE_WEBHOOK_SECRET: 'whsec_x', SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'x', STRIPE_TVA: 'txr_20', STRIPE_PRIX: '{"schedule":{"mois":"price_m","an":"price_a"}}' };
const rpc = [], stripe = []; let abos = [], statut = 'essai', abonnementStripe = {}, erreur = null;
globalThis.__sb = () => ({ rpc: async (n, a) => { rpc.push([n, a]); return { error: erreur }; },
  auth: { getUser: async j => ({ data: { user: j === 'bon' ? { id: 'u1', email: 'a@b.fr' } : null } }) },
  from: t => ({ select: () => ({ eq: () => (t === 'etablissements' ? { maybeSingle: async () => ({ data: { owner_id: 'u1', statut } }) } : Promise.resolve({ data: abos })) }) }) });
let traiter; globalThis.Deno = { env: { get: k => env[k] }, serve: f => { traiter = f; } };
globalThis.fetch = async (u, o) => { stripe.push([u, Object.fromEntries(new URLSearchParams(o.body || ''))]); return new Response(JSON.stringify(u.includes('checkout') ? { url: 'https://stripe/x' } : abonnementStripe)); };
const src = readFileSync(new URL('../supabase/functions/abonnement-stripe/index.ts', import.meta.url), 'utf8').replace(/import .*supabase-js@2";/, 'const createClient = (..._a: unknown[]) => (globalThis as any).__sb();');
const f = join(mkdtempSync(join(tmpdir(), 'abo-')), 'f.mts'); writeFileSync(f, src); await import(f);
const app = (b, jeton = 'bon') => traiter(new Request('http://x', { method: 'POST', headers: { authorization: 'Bearer ' + jeton }, body: JSON.stringify(b) }));
const avis = (ev, secret = 'whsec_x', t = Math.floor(Date.now() / 1000)) => { const c = JSON.stringify(ev); return traiter(new Request('http://x', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${c}`).digest('hex')}` }, body: c })); };
const ok = m => console.log('OK  ' + m);
const payer = { action: 'payer', modules: ['schedule'], rythme: 'an', retour: 'https://appli.fr/' };
assert.equal((await app(payer, 'faux')).status, 401); ok('Payer : connexion obligatoire');
assert.equal((await app({ ...payer, modules: ['brigade'] })).status, 400); assert.equal((await app({ ...payer, modules: ['constructor'] })).status, 400); ok('Payer : module pas en vente refusé');
assert.equal((await (await app(payer)).json()).url, 'https://stripe/x');
const c = stripe.at(-1)[1]; assert.deepEqual([c.mode, c['line_items[0][price]'], c['subscription_data[metadata][etablissement]'], c['subscription_data[default_tax_rates][0]']], ['subscription', 'price_a', 'u1', 'txr_20']); ok('Payer : bon prix, bon restaurant, TVA');
abos = [{ module: 'schedule', stripe_abonnement: 'sub_1', arret_demande: false, actif_jusqu: '2999-01-01' }];
assert.equal((await app(payer)).status, 409); ok('Payer : jamais deux abonnements pour le même module');
statut = 'interne'; assert.equal((await app(payer)).status, 403); statut = 'essai'; ok('Payer : le Bistrot n\'est jamais facturé');
const facture = { id: 'evt_1', type: 'invoice.paid', data: { object: { parent: { subscription_details: { subscription: 'sub_1' } } } } };
abonnementStripe = { id: 'sub_1', metadata: { etablissement: 'u1', modules: 'schedule' }, items: { data: [{ current_period_end: 1800000000 }] } };
assert.equal((await avis(facture, 'faux')).status, 400); assert.equal((await avis(facture, 'whsec_x', 1000)).status, 400); assert.equal(rpc.length, 0); ok('Avis Stripe : fausse signature ou avis trop vieux refusé');
assert.equal((await avis(facture)).status, 200); assert.deepEqual(rpc.at(-1), ['suite_paiement', { p_avis: 'evt_1', p_type: 'invoice.paid', p_owner: 'u1', p_modules: ['schedule'], p_abonnement: 'sub_1', p_jusqu: '2027-01-15' }]); ok('Avis Stripe : ouverture jusqu\'à la fin de la période payée');
erreur = { message: 'panne' }; assert.equal((await avis(facture)).status, 500); erreur = null; ok('Base en panne : Stripe réessaiera');
abonnementStripe = { id: 'sub_9', metadata: {} }; const n = rpc.length; await avis(facture); assert.equal(rpc.length, n); ok('Abonnement d\'une autre appli : ignoré');
abonnementStripe = { id: 'sub_1', status: 'active' }; await app({ action: 'arreter', oui: true }); assert.equal(stripe.at(-1)[1].cancel_at_period_end, 'true'); ok('Résiliation : plus aucun prélèvement');
abos = [{ module: 'schedule', stripe_abonnement: 'sub_1' }, { module: 'hygiene', stripe_abonnement: 'sub_2' }]; const k = stripe.length;
await app({ action: 'arreter', oui: true, module: 'hygiene' }); assert.ok(stripe.slice(k).every(x => x[0].endsWith('/sub_2'))); ok('Arrêt d\'un module : les autres continuent');
console.log('=== PAIEMENT PASSÉ ===');
