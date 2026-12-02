// Fonction serveur Schedule : activation des comptes salariés, connexion par identifiant,
// suppression d'un compte. La clé de service ne quitte jamais le serveur.
//
// Chaque salarié a une adresse technique dérivée de celle du gérant (adresse+identifiant@domaine),
// pour que Supabase l'accepte. Elle n'est jamais affichée ni envoyée au navigateur, et aucun
// e-mail n'y est envoyé : le salarié se connecte uniquement avec son identifiant.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINES = ["https://holdingslj69-web.github.io", "http://localhost:8765", "http://localhost:8766"];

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

const nouveauClient = () => createClient(Deno.env.get("SUPABASE_URL")!, cleServeur(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  const rep = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return rep(405, { erreur: "Méthode non autorisée." });

  const admin = nouveauClient();
  let body: Record<string, string>;
  try { body = await req.json(); } catch { return rep(400, { erreur: "Requête invalide." }); }

  // Ouvre une session pour un compte salarié et renvoie les jetons au navigateur
  async function ouvrirSession(email: string, password: string) {
    const c = nouveauClient();
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error || !data.session) return null;
    return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
  }

  // --- Création du mot de passe avec le code temporaire donné par le gérant
  if (body.action === "activer") {
    const login = String(body.login ?? "").trim().toLowerCase();
    const code = String(body.code ?? "").trim().toUpperCase();
    const password = String(body.password ?? "");
    if (!login || !code) return rep(400, { erreur: "Identifiant et code obligatoires." });
    if (password.length < 8) return rep(400, { erreur: "Mot de passe trop court (8 caractères minimum)." });

    const { data: v, error } = await admin.rpc("activation_verifier", { p_login: login, p_code: code });
    if (error) return rep(500, { erreur: `Erreur serveur (${error.message}).` });
    if (!v?.ok) { await pause(600); return rep(400, { erreur: v?.erreur ?? "Code invalide." }); }

    let email: string;
    if (v.user_id) {
      const { data: u, error: e2 } = await admin.auth.admin.updateUserById(v.user_id, { password });
      if (e2 || !u?.user?.email) return rep(500, { erreur: "Impossible de changer le mot de passe." });
      email = u.user.email;
    } else {
      const { data: emp } = await admin.from("employees").select("owner_id").eq("id", v.employee_id).single();
      const { data: gerant } = await admin.auth.admin.getUserById(emp!.owner_id);
      const [local, domaine] = String(gerant?.user?.email ?? "").split("@");
      if (!local || !domaine) return rep(500, { erreur: "Compte gérant introuvable." });
      email = `${local.split("+")[0]}+${login}@${domaine}`.toLowerCase();
      const { data: u, error: e3 } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { employee_id: v.employee_id, login },
      });
      if (e3 || !u?.user) return rep(500, { erreur: `Impossible de créer le compte (${e3?.message ?? "inconnu"}).` });
      const { error: e4 } = await admin.from("employees").update({ user_id: u.user.id }).eq("id", v.employee_id);
      if (e4) { await admin.auth.admin.deleteUser(u.user.id); return rep(500, { erreur: "Impossible de relier le compte." }); }
    }
    return rep(200, { ok: true, session: await ouvrirSession(email, password) });
  }

  // --- Connexion d'un salarié avec son identifiant
  if (body.action === "connexion") {
    const login = String(body.login ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const refus = async () => { await pause(600); return rep(400, { erreur: "Identifiant ou mot de passe incorrect." }); };
    if (!login || !password) return refus();
    const { data: emp } = await admin.from("employees").select("user_id, active").eq("login", login).maybeSingle();
    if (!emp?.user_id) return refus();
    if (!emp.active) return rep(403, { erreur: "Ce compte est désactivé. Rapproche-toi de ton responsable." });
    const { data: u } = await admin.auth.admin.getUserById(emp.user_id);
    if (!u?.user?.email) return refus();
    const session = await ouvrirSession(u.user.email, password);
    return session ? rep(200, { ok: true, session }) : refus();
  }

  // --- Suppression du compte d'un salarié (réservé au gérant propriétaire)
  if (body.action === "supprimer") {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: me } = await admin.auth.getUser(jwt);
    if (!me?.user) return rep(401, { erreur: "Non connecté." });
    // Propriétaire de l'établissement, ou salarié au niveau administrateur du même établissement
    const { data: moi } = await admin.from("employees").select("owner_id, access_level, active").eq("user_id", me.user.id).maybeSingle();
    const etablissement = moi ? (moi.active && moi.access_level === "admin" ? moi.owner_id : null) : me.user.id;
    const { data: emp } = await admin.from("employees").select("id, owner_id, user_id").eq("id", body.employee_id).maybeSingle();
    if (!emp || !etablissement || emp.owner_id !== etablissement) return rep(403, { erreur: "Accès refusé." });
    if (emp.user_id) {
      await admin.from("employees").update({ user_id: null }).eq("id", emp.id);
      await admin.auth.admin.deleteUser(emp.user_id);
    }
    return rep(200, { ok: true });
  }

  return rep(400, { erreur: "Action inconnue." });
});
