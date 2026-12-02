// Fonction serveur Schedule : activation des comptes salariés et suppression d'un compte.
// La clé de service (SUPABASE_SERVICE_ROLE_KEY) est fournie automatiquement par Supabase
// et ne quitte jamais le serveur.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINES = ["https://holdingslj69-web.github.io", "http://localhost:8765"];
const DOMAINE = "salaries.schedule.invalid"; // adresse technique, aucun e-mail n'y est envoyé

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

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  const rep = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return rep(405, { erreur: "Méthode non autorisée." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, cleServeur(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return rep(400, { erreur: "Requête invalide." }); }

  // --- Première connexion ou nouveau mot de passe, avec le code donné par le gérant
  if (body.action === "activer") {
    const login = String(body.login ?? "").trim().toLowerCase();
    const code = String(body.code ?? "").trim().toUpperCase();
    const password = String(body.password ?? "");
    if (!login || !code) return rep(400, { erreur: "Identifiant et code obligatoires." });
    if (password.length < 8) return rep(400, { erreur: "Mot de passe trop court (8 caractères minimum)." });

    const { data: v, error } = await admin.rpc("activation_verifier", { p_login: login, p_code: code });
    if (error) return rep(500, { erreur: "Erreur serveur." });
    if (!v?.ok) return rep(400, { erreur: v?.erreur ?? "Code invalide." });

    if (v.user_id) {
      const { error: e2 } = await admin.auth.admin.updateUserById(v.user_id, { password });
      if (e2) return rep(500, { erreur: "Impossible de changer le mot de passe." });
    } else {
      const { data: u, error: e3 } = await admin.auth.admin.createUser({
        email: `${login}@${DOMAINE}`, password, email_confirm: true, user_metadata: { employee_id: v.employee_id },
      });
      if (e3 || !u?.user) return rep(500, { erreur: `Impossible de créer le compte (${e3?.message ?? "inconnu"}).` });
      const { error: e4 } = await admin.from("employees").update({ user_id: u.user.id }).eq("id", v.employee_id);
      if (e4) { await admin.auth.admin.deleteUser(u.user.id); return rep(500, { erreur: "Impossible de relier le compte." }); }
    }
    return rep(200, { ok: true, email: `${login}@${DOMAINE}` });
  }

  // --- Suppression du compte d'un salarié (réservé au gérant propriétaire)
  if (body.action === "supprimer") {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: me } = await admin.auth.getUser(jwt);
    if (!me?.user) return rep(401, { erreur: "Non connecté." });
    const { data: emp } = await admin.from("employees").select("id, owner_id, user_id").eq("id", body.employee_id).maybeSingle();
    if (!emp || emp.owner_id !== me.user.id) return rep(403, { erreur: "Accès refusé." });
    if (emp.user_id) {
      await admin.from("employees").update({ user_id: null }).eq("id", emp.id);
      await admin.auth.admin.deleteUser(emp.user_id);
    }
    return rep(200, { ok: true });
  }

  return rep(400, { erreur: "Action inconnue." });
});
