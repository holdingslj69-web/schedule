// Fonction serveur Schedule : envoi des alertes sur les téléphones des responsables (notifications Web Push).
// Gratuit : pas de service tiers, les notifications passent par les services de Google, Apple ou Mozilla
// selon le téléphone, chiffrées de bout en bout. Les clés de notification sont créées automatiquement
// au premier appel et restent dans la base (table privée alertes_systeme).
//
// À déployer avec « Verify JWT » désactivé : l'appel de la base est protégé par un secret interne.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const ORIGINES = ["https://holdingslj69-web.github.io", "http://localhost:8765", "http://localhost:8766"];
const SUJET = "https://holdingslj69-web.github.io/schedule/";

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINES.includes(o) ? o : ORIGINES[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Clé de service : ancienne variable ou nouvelles clés secrètes, selon le projet
function cleServeur(): string {
  const ancienne = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (ancienne) return ancienne;
  try {
    const cles = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return (cles.default ?? Object.values(cles)[0] ?? "") as string;
  } catch { return ""; }
}

type Systeme = { secret: string; vapid_public: string; vapid_private: string };
type Abonnement = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function systeme(admin: any): Promise<Systeme> {
  const champs = "secret, vapid_public, vapid_private";
  const { data, error } = await admin.from("alertes_systeme").select(champs).eq("id", 1).single();
  if (error || !data) throw new Error("Base pas à jour : exécute supabase/v15.sql.");
  if (data.vapid_public && data.vapid_private) return data;
  const k = webpush.generateVAPIDKeys();
  // Ne remplace jamais des clés déjà créées (sinon tous les téléphones devraient se réabonner)
  const { data: cree } = await admin.from("alertes_systeme").update({ vapid_public: k.publicKey, vapid_private: k.privateKey })
    .eq("id", 1).is("vapid_public", null).select(champs).maybeSingle();
  if (cree) return cree;
  const { data: relu } = await admin.from("alertes_systeme").select(champs).eq("id", 1).single();
  return relu;
}

async function pousser(sys: Systeme, a: Abonnement, charge: unknown): Promise<number> {
  const d = webpush.generateRequestDetails(
    { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
    JSON.stringify(charge),
    { TTL: 6 * 3600, urgency: "high", vapidDetails: { subject: SUJET, publicKey: sys.vapid_public, privateKey: sys.vapid_private } },
  );
  const headers = Object.fromEntries(Object.entries(d.headers).map(([k, v]) => [k, String(v)]));
  const r = await fetch(d.endpoint, { method: "POST", headers, body: d.body });
  await r.body?.cancel();
  return r.status;
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  const rep = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return rep(405, { erreur: "Méthode non autorisée." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, cleServeur(), { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, string>;
  try { body = await req.json(); } catch { return rep(400, { erreur: "Requête invalide." }); }

  let sys: Systeme;
  try { sys = await systeme(admin); } catch (e) { return rep(500, { erreur: (e as Error).message }); }

  // Envoie des abonnements donnés ; retire ceux qui n'existent plus (appli désinstallée, notifications coupées)
  async function envoyer(liste: { abo: Abonnement; charge: unknown }[]) {
    let ok = 0;
    const morts = new Set<string>();
    await Promise.all(liste.map(async ({ abo, charge }) => {
      try {
        const st = await pousser(sys, abo, charge);
        if (st === 404 || st === 410) morts.add(abo.id); else if (st < 300) ok++;
      } catch { /* service de notification injoignable : on passe */ }
    }));
    if (morts.size) await admin.from("push_abonnements").delete().in("id", [...morts]);
    return ok;
  }

  // --- Clé publique, nécessaire au téléphone pour s'abonner
  if (body.action === "cle") return rep(200, { cle: sys.vapid_public });

  // --- Envoi des alertes en attente (appelé par la base de données)
  if (body.action === "envoyer") {
    if (req.headers.get("x-schedule-secret") !== sys.secret) return rep(403, { erreur: "Accès refusé." });
    const depuis = new Date(Date.now() - 2 * 3600e3).toISOString();
    // Réserve les alertes d'un coup : deux appels simultanés n'envoient jamais la même deux fois
    const { data: alertes, error } = await admin.from("alertes_equipe").update({ push_le: new Date().toISOString() })
      .is("push_le", null).gt("created_at", depuis).select("id, user_id, type, titre, corps, vue");
    if (error) return rep(500, { erreur: error.message });
    if (!alertes?.length) return rep(200, { ok: true, envoyees: 0 });
    const users = [...new Set(alertes.map((a: { user_id: string }) => a.user_id))];
    const { data: abos } = await admin.from("push_abonnements").select("id, user_id, endpoint, p256dh, auth").in("user_id", users);
    if (!abos?.length) return rep(200, { ok: true, envoyees: 0 });
    // Nombre d'alertes non lues : pastille sur l'icône de l'appli
    const nonLues: Record<string, number> = {};
    for (const u of users) {
      const { count } = await admin.from("alertes_equipe").select("id", { count: "exact", head: true }).eq("user_id", u).is("lu_le", null);
      nonLues[u as string] = count ?? 0;
    }
    const liste = alertes.flatMap((a: { id: number; user_id: string; titre: string; corps: string; vue: string }) =>
      (abos as Abonnement[]).filter((s) => s.user_id === a.user_id).map((abo) => ({
        abo, charge: { titre: a.titre, corps: a.corps, vue: a.vue, tag: `a${a.id}`, n: nonLues[a.user_id] },
      })));
    return rep(200, { ok: true, envoyees: await envoyer(liste) });
  }

  // --- Notification d'essai sur les appareils de la personne connectée
  if (body.action === "test") {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: me } = await admin.auth.getUser(jwt);
    if (!me?.user) return rep(401, { erreur: "Non connecté." });
    const { data: abos } = await admin.from("push_abonnements").select("id, user_id, endpoint, p256dh, auth").eq("user_id", me.user.id);
    if (!abos?.length) return rep(400, { erreur: "Aucun appareil activé : touche d'abord « Activer sur cet appareil »." });
    const n = await envoyer((abos as Abonnement[]).map((abo) => ({
      abo, charge: { titre: "Schedule", corps: "Les notifications fonctionnent sur cet appareil ✓", vue: "", tag: "test" },
    })));
    return n ? rep(200, { ok: true, envoyees: n }) : rep(502, { erreur: "Envoi impossible : désactive puis réactive les notifications sur cet appareil." });
  }

  return rep(400, { erreur: "Action inconnue." });
});
