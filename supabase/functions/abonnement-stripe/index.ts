// Suite — fonction serveur « abonnement-stripe » (projet Supabase de la version vendue, jamais celui du Bistrot)
//   • POST { action: "payer", modules: ["schedule"], rythme: "mois" | "an", retour }  → page de paiement Stripe (abonnement)
//   • POST { action: "arreter", oui: true | false, module? : un seul module, sinon tous }  → arrête (ou reprend) le renouvellement, l'accès court jusqu'à la date payée
//   • POST venant de Stripe (en-tête Stripe-Signature) → facture payée, abonnement modifié ou terminé
// À déployer SANS « Verify JWT » (Stripe n'a pas de compte) : l'identité du gérant est vérifiée ici.
// Secrets saisis par l'éditeur dans Supabase, jamais dans le code :
//   STRIPE_SECRET_KEY, ABONNEMENT_STRIPE_WEBHOOK_SECRET,
//   STRIPE_TVA   taux de TVA à 20 % créé dans Stripe (txr_…) : obligatoire si l'éditeur facture la TVA
//   STRIPE_PRIX  ex. {"schedule":{"mois":"price_…","an":"price_…"}}
import { createClient } from "npm:@supabase/supabase-js@2";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const premiere = (n: string) => { try { return Object.values(JSON.parse(Deno.env.get(n) || "{}"))[0] as string; } catch { return ""; } };
const admin = createClient(Deno.env.get("SUPABASE_URL")!, premiere("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const STRIPE = Deno.env.get("STRIPE_SECRET_KEY") || "", WEBHOOK = Deno.env.get("ABONNEMENT_STRIPE_WEBHOOK_SECRET") || "";
const TVA = Deno.env.get("STRIPE_TVA") || "";
const PRIX: Record<string, Record<string, string>> = (() => { try { return JSON.parse(Deno.env.get("STRIPE_PRIX") || "{}"); } catch { return {}; } })();

async function stripe(chemin: string, champs?: Record<string, string>) {
  const r = await fetch("https://api.stripe.com/v1/" + chemin, {
    method: champs ? "POST" : "GET",
    headers: { Authorization: "Bearer " + STRIPE, ...(champs ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: champs ? new URLSearchParams(champs) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || "Stripe a refusé la demande.");
  return j;
}
async function signatureValide(corps: string, entete: string) {
  const t = Number((entete.match(/(?:^|,)t=(\d+)/) || [])[1]);
  const signatures = entete.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !signatures.length || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(WEBHOOK), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`${t}.${corps}`));
  const attendu = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return signatures.some((s) => s.length === attendu.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ attendu.charCodeAt(i)), 0) === 0);
}
const jour = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

async function avis(ev: any) {
  const o = ev.data?.object || {};
  if (ev.type === "invoice.paid") {
    const id = o.parent?.subscription_details?.subscription || o.subscription;
    if (!id) return;                                         // facture sans abonnement : pas pour nous
    const s = await stripe("subscriptions/" + (typeof id === "string" ? id : id.id));
    if (!s.metadata?.etablissement) return;                  // abonnement d'une autre appli (ex. café des Fidèles)
    const fin = Math.max(s.current_period_end || 0, ...(s.items?.data || []).map((i: any) => i.current_period_end || 0));
    const { error } = await admin.rpc("suite_paiement", { p_avis: ev.id, p_type: ev.type, p_owner: s.metadata.etablissement,
      p_modules: String(s.metadata.modules || "").split(",").filter(Boolean), p_abonnement: s.id, p_jusqu: jour(fin) });
    if (error) throw new Error(error.message);
  } else if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    if (!o.metadata?.etablissement) return;
    const { error } = await admin.rpc("suite_arret", { p_abonnement: o.id, p_arret: ev.type.endsWith("deleted") || !!o.cancel_at_period_end });
    if (error) throw new Error(error.message);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée." }, 405);
  const sig = req.headers.get("stripe-signature");
  if (sig) {
    const corps = await req.text();
    if (!WEBHOOK || !(await signatureValide(corps, sig))) return json({ ok: false }, 400);
    try { await avis(JSON.parse(corps)); } catch (e) { return json({ ok: false, erreur: String((e as Error).message) }, 500); }  // Stripe réessaiera
    return json({ ok: true });
  }
  if (!STRIPE) return json({ erreur: "Le paiement en ligne n'est pas encore branché." }, 503);
  const { data: { user } } = await admin.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /i, ""));
  if (!user) return json({ erreur: "Connecte-toi d'abord." }, 401);
  const { data: e } = await admin.from("etablissements").select("owner_id, nom, statut").eq("owner_id", user.id).maybeSingle();
  if (!e || e.statut === "interne") return json({ erreur: "Seul le gérant titulaire du compte peut gérer l'abonnement." }, 403);
  let b: any; try { b = await req.json(); } catch { return json({ erreur: "Demande illisible." }, 400); }
  try {
    const { data: actuels } = await admin.from("suite_abonnements").select("module, stripe_abonnement, arret_demande, actif_jusqu").eq("owner_id", user.id);
    if (b.action === "arreter") {
      const ids = [...new Set((actuels || []).filter((a) => !b.module || a.module === b.module).map((a) => a.stripe_abonnement).filter(Boolean))];
      for (const id of ids) {
        const s = await stripe("subscriptions/" + id);
        if (s.status !== "canceled") await stripe("subscriptions/" + id, { cancel_at_period_end: b.oui === false ? "false" : "true" });
      }
      return json({ ok: true, nombre: ids.length });
    }
    if (b.action !== "payer") return json({ erreur: "Action inconnue." }, 400);
    const modules = [...new Set((Array.isArray(b.modules) ? b.modules : []).map(String))] as string[];
    const rythme = b.rythme === "an" ? "an" : "mois";
    if (!modules.length || modules.some((m) => !Object.hasOwn(PRIX, m) || !PRIX[m]?.[rythme])) return json({ erreur: "Ce module n'est pas encore en vente." }, 400);
    const auj = new Date().toISOString().slice(0, 10);
    if ((actuels || []).some((a) => modules.includes(a.module) && a.stripe_abonnement && !a.arret_demande && a.actif_jusqu >= auj)) {
      return json({ erreur: "Tu es déjà abonné à ce module : rien à payer." }, 409); }
    const retour = new URL(String(b.retour)); if (retour.protocol !== "https:" && retour.hostname !== "localhost") return json({ erreur: "Adresse de retour invalide." }, 400);
    const champs: Record<string, string> = {
      mode: "subscription", locale: "fr", customer_email: user.email || "", client_reference_id: user.id,
      "subscription_data[metadata][etablissement]": user.id, "subscription_data[metadata][modules]": modules.join(","),
      ...(TVA ? { "subscription_data[default_tax_rates][0]": TVA } : {}), "tax_id_collection[enabled]": "true", billing_address_collection: "required",
      success_url: `${retour.origin}${retour.pathname}?paiement=ok`, cancel_url: `${retour.origin}${retour.pathname}?paiement=annule`,
    };
    modules.forEach((m, i) => { champs[`line_items[${i}][price]`] = PRIX[m][rythme]; champs[`line_items[${i}][quantity]`] = "1"; });
    return json({ url: (await stripe("checkout/sessions", champs)).url });
  } catch (err) { return json({ erreur: String((err as Error).message) }, 400); }
});
