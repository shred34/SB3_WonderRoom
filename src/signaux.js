import FirebaseConfig from "../config/firebaseConfig.js";

/**
 * Signaux des boutons, partagés via Firebase entre les environnements.
 *
 * Chaque appui écrit dans  wonderroom/boutons/<nom>  :
 *   { id: "unique", source: "<UID de l'écran>", t: <heure> }
 * Tous les écrans (le nôtre compris) écoutent ce chemin et réagissent quand
 * l'id d'un bouton change. Un bouton d'un autre environnement peut donc
 * déclencher nos animations, et inversement.
 */
export const CHEMIN_BOUTONS = "wonderroom/boutons";

/** Envoie l'appui d'un bouton sur Firebase. */
export function envoyerBouton(nom) {
  FirebaseConfig.sendData(`${CHEMIN_BOUTONS}/${nom}`, {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    source: FirebaseConfig.UID ?? "inconnu",
    t: Date.now(),
  });
}

/**
 * Écoute les appuis. surBouton(nom, signal) est appelé à chaque NOUVEL appui.
 * Les valeurs déjà présentes au chargement sont ignorées (pas de rejeu).
 * Renvoie une fonction pour arrêter l'écoute.
 */
export function ecouterBoutons(surBouton) {
  let derniers = null;                        // nom -> dernier id vu
  return FirebaseConfig.listenToData(CHEMIN_BOUTONS, (data) => {
    const actuels = data ?? {};
    if (derniers === null) {                  // premier appel : état existant
      derniers = Object.fromEntries(
        Object.entries(actuels).map(([nom, s]) => [nom, s?.id]));
      return;
    }
    for (const [nom, signal] of Object.entries(actuels)) {
      if (!signal?.id || signal.id === derniers[nom]) continue;
      derniers[nom] = signal.id;
      surBouton(nom, signal);
    }
  });
}
