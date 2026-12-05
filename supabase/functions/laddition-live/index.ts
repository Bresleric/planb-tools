// ============================================================================
// L Addition Live -> PlanB Tools : CA et stock caisse en direct (12/10/2026)
// Lance par pg_cron toutes les 30 min (job 'laddition-live-30min').
// Source : https://live.laddition.com/api/data (l appli web "L addition live").
// Pas d API officielle : on utilise le jeton de session du compte d Eric.
//   - refreshToken : colle par Eric depuis Admin > onglet L Addition (RPC
//     pbt_admin_laddition_jeton -> pbt_private.config 'laddition_refresh_token').
//     Vit 18 a 19 jours. Jamais dans le code, jamais affiche.
//   - accessToken  : obtenu avec le refreshToken, mis en cache dans
//     pbt_private.config, renouvele seulement si L Addition le refuse.
// Ecrit :
//   - laddition_live         : etat courant par etablissement (1 ligne / etab)
//   - laddition_ventes_jour  : totaux + ventes produits du jour (historique)
//   - laddition_ruptures     : heure a laquelle un article tombe a 0
// En cas d echec, l erreur est notee dans laddition_live (Pilotage l affiche)
// et Eric est prevenu sur Telegram (alerte des le 1er echec, rappel toutes les
// 6 h tant que ca dure, message "retablie" au retour). Secret requis :
// TELEGRAM_BOT_TOKEN ; chat admin dans telegram_config (chat_id_admin).
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const BASE = "https://live.laddition.com";
const PARIS = "Europe/Paris";
const NON_SUIVI = 1000; // au-dela, le compteur de stock caisse tourne a vide (cafes, eaux...)

const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function cfgGet(cle: string): Promise<string | null> {
  const { data, error } = await supa.rpc("pbt_service_config_get", { p_cle: cle });
  if (error) throw new Error("config_get: " + error.message);
  return data ?? null;
}
async function cfgSet(cle: string, valeur: string) {
  const { error } = await supa.rpc("pbt_service_config_set", { p_cle: cle, p_valeur: valeur });
  if (error) throw new Error("config_set: " + error.message);
}

// ---- Appel depuis le module Caisse (bouton "Actualiser depuis L Addition") ----
// CORS : sans ces en-tetes, Safari bloque l appel du navigateur ("Load failed").
// Anti-rafale : la cle publique suffit pour appeler cette fonction ; pour ne pas
// marteler L Addition avec le compte d Eric, on ne la rappelle pas si une synchro
// (reussie ou en echec) a eu lieu il y a moins de 2 minutes : on renvoie
// simplement "skipped" et le front relit les tables.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const JSON_HEADERS = { "Content-Type": "application/json", ...CORS };
const DELAI_MIN_MS = 2 * 60 * 1000;

async function synchroTropRecente(): Promise<boolean> {
  const { data } = await supa.from("laddition_live").select("synchro_le, erreur_le");
  const derniere = Math.max(0, ...(data || []).flatMap((l: any) =>
    [l.synchro_le, l.erreur_le].filter(Boolean).map((t: string) => new Date(t).getTime())));
  return Date.now() - derniere < DELAI_MIN_MS;
}

// L appelant est-il un administrateur PBT ? On rejoue son jeton de session
// (en-tete Authorization de la requete) aupres de pbt_role(), qui ne repond
// 'admin' que pour une session PBT valide d un compte admin. Sert au bouton
// "Enregistrer et tester" du module Admin : lui seul peut ignorer l anti-rafale
// (le cron vient souvent d echouer moins de 2 min avant le collage du jeton).
async function appelantEstAdmin(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  try {
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data, error } = await client.rpc("pbt_role");
    return !error && data === "admin";
  } catch (_) { return false; }
}

// ---- Alerte Telegram (le message ne contient jamais le jeton) ----
const RAPPEL_ALERTE_MS = 6 * 3600 * 1000;

async function telegramAdmin(texte: string): Promise<boolean> {
  const bot = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!bot) return false;
  const { data } = await supa.from("telegram_config").select("valeur").eq("cle", "chat_id_admin").maybeSingle();
  if (!data?.valeur) return false;
  const r = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: data.valeur, text: texte }),
  }).catch(() => null);
  return !!r?.ok;
}

function heureParis(d = new Date()): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
}

// Echec : alerte au 1er echec, puis rappel toutes les 6 h maximum
async function alerterEchec(msg: string) {
  try {
    const debut = await cfgGet("laddition_alerte_debut");
    const derniere = Number(await cfgGet("laddition_alerte_le")) || 0;
    if (debut && Date.now() - derniere < RAPPEL_ALERTE_MS) return;
    const depuis = debut ? heureParis(new Date(Number(debut))) : heureParis();
    const identifiantsRefuses = /identifiants/i.test(msg);
    const jetonRefuse = !identifiantsRefuses && /401|403|jeton/i.test(msg);
    const texte = `⚠️ PlanB Tools — Synchro L'Addition en échec${debut ? " (rappel)" : ""}\n`
      + `Depuis : ${depuis}\nErreur : ${msg}\n`
      + (identifiantsRefuses
        ? "\nLa reconnexion automatique a échoué : mot de passe changé ? PlanB Tools → Admin → onglet L'Addition → bloc Connexion automatique."
        : jetonRefuse
        ? "\nPour réparer : PlanB Tools → Admin → onglet L'Addition → enregistrer les identifiants (connexion automatique) ou coller le cookie refreshToken."
        : "\nLe CA live et le stock de Pilotage ne sont plus mis à jour.");
    if (await telegramAdmin(texte)) {
      if (!debut) await cfgSet("laddition_alerte_debut", String(Date.now()));
      await cfgSet("laddition_alerte_le", String(Date.now()));
    }
  } catch (e) { console.warn("alerte telegram impossible", String((e as Error)?.message || e)); }
}

// Retour a la normale apres une alerte : un seul message, puis remise a zero
async function signalerRetablie() {
  try {
    const debut = await cfgGet("laddition_alerte_debut");
    if (!debut) return;
    await telegramAdmin(`✅ PlanB Tools — Synchro L'Addition rétablie (${heureParis()}).\nEn panne depuis ${heureParis(new Date(Number(debut)))}.`);
    await cfgSet("laddition_alerte_debut", "");
    await cfgSet("laddition_alerte_le", "");
  } catch (e) { console.warn("message retablie impossible", String((e as Error)?.message || e)); }
}

// Recupere les cookies poses par une reponse (ex. refreshToken renouvele)
function cookiesDe(r: Response): Record<string, string> {
  const out: Record<string, string> = {};
  const liste = (r.headers as any).getSetCookie ? (r.headers as any).getSetCookie() : [];
  for (const c of liste) {
    const [kv] = String(c).split(";");
    const i = kv.indexOf("=");
    if (i > 0) out[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  return out;
}

// Echange refreshToken -> accessToken (meme chemin que le navigateur)
async function accessTokenDepuisRefresh(refresh: string): Promise<string> {
  let cookie = `refreshToken=${refresh}`;
  let r = await fetch(`${BASE}/api/auth/accessToken`, { headers: { Cookie: cookie } });
  if (r.status === 401) {
    // Meme chemin que le navigateur : la page d accueil recoit le refreshToken en parametre
    const p = await fetch(`${BASE}/?refreshToken=${encodeURIComponent(refresh)}`, { redirect: "manual" });
    const c = cookiesDe(p);
    await p.body?.cancel();
    cookie = Object.entries({ refreshToken: refresh, ...c }).map(([k, v]) => `${k}=${v}`).join("; ");
    r = await fetch(`${BASE}/api/auth/accessToken`, { headers: { Cookie: cookie } });
  }
  const nouveau = cookiesDe(r).refreshToken;
  if (nouveau && nouveau !== refresh) await cfgSet("laddition_refresh_token", nouveau);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.accessToken) throw new Error(`L Addition refuse la connexion (HTTP ${r.status}) : jeton a renouveler`);
  await cfgSet("laddition_access_token", j.accessToken);
  return j.accessToken;
}

// Reconnexion automatique (05/12/2026) : identifiant + mot de passe du compte,
// ranges par Admin > L Addition dans pbt_private.config. Meme appel que l ecran
// de connexion d auth.laddition.com. Renvoie le nouveau refreshToken.
// Les identifiants n apparaissent ni dans les logs ni dans les messages d erreur.
const AUTH = "https://auth.laddition.com";

async function connexionAvecIdentifiants(): Promise<string> {
  const [identifiant, mdp] = await Promise.all([cfgGet("laddition_identifiant"), cfgGet("laddition_mot_de_passe")]);
  if (!identifiant || !mdp) throw new Error("pas d identifiants L Addition enregistres");
  const r = await fetch(`${AUTH}/v2/api/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json", "Origin": AUTH, "Referer": `${AUTH}/` },
    body: JSON.stringify({ identifier: identifiant, password: mdp, scope: "live-laddition" }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j?.success || !j?.refreshToken) {
    const detail = typeof j?.message === "string" ? j.message : typeof j?.error === "string" ? j.error : j?.error?.message || j?.error?.code || "";
    throw new Error(`identifiants L Addition refuses (HTTP ${r.status}${detail ? ", " + String(detail).slice(0, 120) : ""}) : verifier dans Admin > L Addition`);
  }
  await cfgSet("laddition_refresh_token", j.refreshToken);
  await cfgSet("laddition_jeton_colle_le", new Date().toISOString());
  await cfgSet("laddition_rappel_jeton_le", "");
  await cfgSet("laddition_access_token", "");
  console.log("reconnexion L Addition reussie avec les identifiants");
  return j.refreshToken;
}

async function nouveauAccessToken(): Promise<string> {
  const refresh = (await cfgGet("laddition_refresh_token")) || Deno.env.get("LADDITION_REFRESH_TOKEN");
  const aIdentifiants = !!(await cfgGet("laddition_identifiant")) && !!(await cfgGet("laddition_mot_de_passe"));
  if (refresh) {
    try { return await accessTokenDepuisRefresh(refresh); }
    catch (e) {
      if (!aIdentifiants) throw e;
      console.warn("jeton refuse, reconnexion avec les identifiants :", String((e as Error)?.message || e));
    }
  } else if (!aIdentifiants) {
    throw new Error("jeton L Addition absent : coller le refreshToken ou enregistrer les identifiants dans Admin > L Addition");
  }
  const nouveau = await connexionAvecIdentifiants();
  return await accessTokenDepuisRefresh(nouveau);
}

async function lireData(): Promise<{ j: any; token: string }> {
  let token = await cfgGet("laddition_access_token");
  for (let essai = 0; essai < 2; essai++) {
    if (!token) token = await nouveauAccessToken();
    const r = await fetch(`${BASE}/api/data`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 401 || r.status === 403) { await r.body?.cancel(); token = null; continue; }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok !== true) throw new Error(`api/data -> HTTP ${r.status}`);
    return { j, token };
  }
  throw new Error("L Addition refuse le jeton apres renouvellement");
}

// Toutes les photos du jour d un etablissement (05/12/2026). /api/data ne renvoie
// qu UNE photo par etablissement ; avec plusieurs iPads (Freddy : 3), c est
// souvent celle d un iPad sans bloc detail, alors que le serveur ne garde le
// detail que sur la photo la plus recente toutes caisses confondues. Ce point
// d entree (celui de l appli L Addition Live) renvoie la liste complete.
// null si indisponible : on retombe sur la photo unique de /api/data.
async function photosEtablissement(token: string, email: string): Promise<any[] | null> {
  try {
    const r = await fetch(`${BASE}/api/data/establishment?email=${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) { await r.body?.cancel(); return null; }
    const j = await r.json().catch(() => null);
    return j && j.ok === true && Array.isArray(j.data) ? j.data : null;
  } catch (_) { return null; }
}

function etabDe(company: string): string | null {
  const c = (company || "").toLowerCase();
  if (c.includes("freddy")) return "freddy";
  if (c.includes("liesel")) return "liesel";
  return null;
}
const iso = (s: number) => (s ? new Date(s * 1000).toISOString() : null);
const dateParis = (s: number) => new Intl.DateTimeFormat("fr-CA", { timeZone: PARIS }).format(new Date(s * 1000));
const r2 = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
const lignesVentes = (arr: any[], cle = "product_name") =>
  (arr || []).map((p) => ({ nom: String(p[cle] || "").trim(), qte: r2(p.quantity), ca: r2(p.value) }));
// Certains articles existent en double dans la caisse (ex. 2 "Creme brulee") et leur
// ordre change d une photo a l autre : cle = "nom #2"... pour l affichage, et
// "doublon" = true pour ne calculer ni ecart ni rupture dessus (impossible a suivre).
const stocksDe = (d: any) => {
  const liste = (d.stocks || []).flat().map((s: any) => ({ nom: String(s.name || "").replace(/\s+/g, " ").trim(), qte: r2(s.quantity) }));
  const total = new Map<string, number>();
  liste.forEach((s: any) => total.set(s.nom, (total.get(s.nom) || 0) + 1));
  const vus = new Map<string, number>();
  return liste.map((s: any) => {
    const k = (vus.get(s.nom) || 0) + 1;
    vus.set(s.nom, k);
    return { ...s, cle: k > 1 ? `${s.nom} #${k}` : s.nom, doublon: (total.get(s.nom) || 0) > 1 };
  });
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const resume = { etabs: [] as string[], ruptures: 0, erreurs: [] as string[], skipped: false };
  const maintenant = new Date().toISOString();
  try {
    let body: any = {};
    try { body = await req.json(); } catch (_) { /* cron : corps vide */ }
    // force : reserve a un administrateur PBT (module Admin, test apres collage du jeton)
    const forcer = body?.force === true && await appelantEstAdmin(req);
    if (!forcer && await synchroTropRecente()) {
      resume.skipped = true;
      return new Response(JSON.stringify(resume), { headers: JSON_HEADERS });
    }
    const { j, token } = await lireData();
    const comptes: any[] = j.compte?.linked?.length ? j.compte.linked : [j.compte];

    for (const compte of comptes) {
      const etab = etabDe(compte.company);
      if (!etab) continue;
      let snaps: any[] = (j.data || {})[compte.email] || [];
      const toutes = await photosEtablissement(token, compte.email);
      if (toutes && toutes.length) snaps = toutes;
      if (!snaps.length) {
        // Pas de service ouvert : on garde les dernieres donnees, on note juste le passage
        await supa.from("laddition_live").upsert({ etablissement: etab, synchro_le: maintenant, erreur: null }, { onConflict: "etablissement" });
        resume.etabs.push(`${etab}: aucun service ouvert`);
        continue;
      }
      // Chaque photo contient le total du restaurant (meme avec plusieurs iPads) :
      // la plus recente fait foi.
      snaps.sort((a, b) => (a.update_ || 0) - (b.update_ || 0));
      const parsed = snaps.map((s) => ({ s, d: JSON.parse(s.data || "{}") }));
      const last = parsed[parsed.length - 1].s;
      const ouverture = Math.min(...snaps.map((s) => s.opening_date || Infinity));
      const dateService = dateParis(ouverture);

      // Detail (serveurs, salles, produits, stock) : L Addition ne le garde que
      // sur la photo la plus recente, et certaines caisses n envoient plus que les
      // totaux (Freddy depuis le 04/12/2026). On prend la derniere photo du jour
      // qui contient un detail ; a defaut, on GARDE le dernier detail connu du
      // meme service (ligne precedente), date par detail_le, plutot que du vide.
      const aDetail = (dd: any) => Object.keys(dd?.users || {}).length > 0 || (dd?.products || []).length > 0 || Object.keys(dd?.floors || {}).length > 0;
      const srcDetail = [...parsed].reverse().find((p) => aDetail(p.d)) || null;
      const d: any = srcDetail ? srcDetail.d : {};
      let detailLe: string | null = srcDetail ? iso(srcDetail.s.update_) : null;
      let precedent: any = null;
      if (!srcDetail) {
        const { data: ligneAvant } = await supa.from("laddition_live")
          .select("date_service, detail_le, serveurs, salles, produits, options, menus, stocks, annulations")
          .eq("etablissement", etab).maybeSingle();
        if (ligneAvant && ligneAvant.date_service === dateService && ligneAvant.detail_le) { precedent = ligneAvant; detailLe = ligneAvant.detail_le; }
      }

      // Stock : quantite a la premiere photo du service (avec detail) vs maintenant
      const stockOuv = new Map<string, number>();
      const premiereDetail = parsed.find((p) => aDetail(p.d));
      for (const s of stocksDe(premiereDetail ? premiereDetail.d : {})) if (!s.doublon) stockOuv.set(s.cle, s.qte);
      const stocks = srcDetail
        ? stocksDe(d).map((s: any) => ({ nom: s.nom, cle: s.cle, qte: s.qte, qte_ouv: !s.doublon && stockOuv.has(s.cle) ? stockOuv.get(s.cle) : null }))
        : (precedent?.stocks || []);

      // Ruptures : premiere photo ou un article suivi passe de >0 a <=0
      const ruptures = new Map<string, number>();
      let prec = new Map<string, number>();
      for (const { s, d: dd } of parsed) {
        for (const st of stocksDe(dd)) {
          if (st.doublon) continue;
          const avant = prec.get(st.cle);
          if (avant !== undefined && avant > 0 && avant < NON_SUIVI && st.qte <= 0 && !ruptures.has(st.cle)) ruptures.set(st.cle, s.update_);
        }
        prec = new Map(stocksDe(dd).map((x: any) => [x.cle, x.qte]));
      }

      const serveurs: any[] = srcDetail
        ? Object.values(d.users || {}).map((u: any) => ({
            nom: [u.firstname, u.lastname].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() || "?",
            ca: r2(u.turnover), couverts: u.nb_guests || 0, additions: u.nb || 0, remise: r2(u.discount), offert: r2(u.offered),
          }))
        : (precedent?.serveurs || []);
      const salles: any[] = srcDetail
        ? Object.values(d.floors || {}).map((f: any) => ({ nom: String(f.name || "").trim(), ca: r2(f.ca), remise: r2(f.discount) }))
        : (precedent?.salles || []);
      const produits: any[] = srcDetail ? lignesVentes(d.products) : (precedent?.produits || []);
      const ligne = {
        etablissement: etab,
        date_service: dateService,
        service_ouvert: iso(ouverture),
        maj_caisse: iso(last.update_),
        synchro_le: maintenant,
        ca: r2(last.turnover),
        encaisse: r2(last.cashed),
        remise: r2(last.discount),
        offert: r2(last.offered),
        couverts: last.nb_guests || 0,
        additions: serveurs.reduce((t, u) => t + u.additions, 0),
        moyenne_couvert: r2(last.guest_average),
        ticket_moyen: r2(last.order_average),
        annulations: srcDetail ? (d.cancel || null) : (precedent?.annulations || null),
        serveurs, salles, produits,
        options: srcDetail ? lignesVentes(d.modifiers, "modifier_name") : (precedent?.options || []),
        menus: srcDetail ? lignesVentes(d.menus) : (precedent?.menus || []),
        stocks,
        detail_le: detailLe,
        evolution: snaps.map((s) => ({ t: iso(s.update_), ca: r2(s.turnover), enc: r2(s.cashed) })),
        erreur: null,
      };
      const { error: e1 } = await supa.from("laddition_live").upsert(ligne, { onConflict: "etablissement" });
      if (e1) throw new Error("laddition_live: " + e1.message);

      const { error: e2 } = await supa.from("laddition_ventes_jour").upsert({
        etablissement: etab, date_service: dateService, ca: ligne.ca, encaisse: ligne.encaisse,
        couverts: ligne.couverts, additions: ligne.additions, remise: ligne.remise, offert: ligne.offert,
        produits, menus: ligne.menus, maj_le: maintenant,
      }, { onConflict: "etablissement,date_service" });
      if (e2) throw new Error("laddition_ventes_jour: " + e2.message);

      if (ruptures.size) {
        const lignesR = [...ruptures].map(([produit, t]) => ({ etablissement: etab, date_service: dateService, produit, epuise_vers: iso(t) }));
        const { error: e3 } = await supa.from("laddition_ruptures").upsert(lignesR, { onConflict: "etablissement,date_service,produit", ignoreDuplicates: true });
        if (e3) throw new Error("laddition_ruptures: " + e3.message);
        resume.ruptures += lignesR.length;
      }
      resume.etabs.push(`${etab}: CA ${ligne.ca} / ${ligne.couverts} couv. (${snaps.length} photos)`);
    }
    await signalerRetablie();
    return new Response(JSON.stringify(resume), { headers: JSON_HEADERS });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    resume.erreurs.push(msg);
    await supa.from("laddition_live").upsert(
      [{ etablissement: "freddy", erreur: msg, erreur_le: maintenant }, { etablissement: "liesel", erreur: msg, erreur_le: maintenant }],
      { onConflict: "etablissement" },
    );
    await alerterEchec(msg);
    return new Response(JSON.stringify(resume), { status: 500, headers: JSON_HEADERS });
  }
});
