import FirebaseConfig from "../config/firebaseConfig.js";

/**
 * Signaux des boutons, partagés via Firebase entre les environnements.
 *
 * Chaque appui écrit dans /connections/<UID>/<nom> :
 *   { date, name, position, target }
 */
// export const CHEMIN_BOUTONS = `/connections/${FirebaseConfig.UID}`;

/** Envoie l'appui d'un bouton sur Firebase. */
export function envoyerBouton(nom, position) {
  console.log("UID", FirebaseConfig.UID);
  FirebaseConfig.sendData(`${`/connections/${FirebaseConfig.UID}`}/${nom}`, {
    // id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    // source: FirebaseConfig.UID ?? "inconnu",
    // t: Date.now(),
    date: Date.now(),
    name: FirebaseConfig.UID ?? "inconnu",
    position: position ? "down" : "up",
    target: nom,
  });
}

/**
 * Écoute les appuis. surBouton(signal, source) est appelé quand un bouton
 * change. Les valeurs déjà présentes au chargement sont ignorées (pas de rejeu).
 * Renvoie une fonction pour arrêter l'écoute.
 */
export function ecouterBoutons(surBouton) {
  let premierSnapshot = true;
  const derniers = new Map();

  return FirebaseConfig.listenToData(`/connections/`, (data) => {
    const actuels = data ?? {};
    for (const [source, boutons] of Object.entries(actuels)) {
      if (!boutons || typeof boutons !== "object") continue;

      for (const [nom, signal] of Object.entries(boutons)) {
        if (!signal || typeof signal !== "object" || signal.target !== nom) {
          continue;
        }

        const cle = `${source}/${nom}`;
        const version = `${signal.date}/${signal.position}`;
        const derniereVersion = derniers.get(cle);
        derniers.set(cle, version);

        if (premierSnapshot || derniereVersion === version) continue;
        surBouton(signal, source);
      }
    }

    premierSnapshot = false;
  });
}
