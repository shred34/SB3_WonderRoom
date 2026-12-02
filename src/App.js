import Scene3D from "./scene3d/Scene3D.js";
import FirebaseConfig from "../config/firebaseConfig.js";
import { envoyerBouton, ecouterBoutons } from "./signaux.js";

/**
 * Classe principale de l'application
 * Scène 3D plein écran, boutons reliés à Firebase :
 *   clic sur un bouton  -> envoie un signal sur Firebase (signaux.js)
 *   signal reçu         -> déclenche l'animation correspondante
 * Les animations ne partent donc qu'au retour de Firebase : le même signal
 * peut venir de nos boutons ou de ceux d'un autre environnement.
 */
export default class App {
  constructor() {
    console.log("Application initialisée");

    // identifiant de cet écran (pour savoir qui a envoyé un signal)
    FirebaseConfig.sourceUID =
      "ecran-" + Math.random().toString(36).slice(2, 8);

    const conteneur = document.getElementById("scene");
    this.scene3d = new Scene3D(conteneur);

    // 1. ENVOI : un clic sur un bouton 3D envoie le signal sur Firebase
    this.scene3d.onBoutonClique = (nom) => {
      console.log("Bouton cliqué -> Firebase :", nom);
      envoyerBouton(nom);
    };

    // 2. RÉCEPTION : chaque signal reçu déclenche l'animation
    this.arreterEcoute = ecouterBoutons((nom, signal) => {
      const moi = signal.source === FirebaseConfig.UID;
      console.log(
        `Signal reçu : ${nom} (de ${moi ? "cet écran" : signal.source})`,
      );
      this.appliquerBouton(nom, moi);
    });

    this.scene3d.pret
      .then(() => console.log("Scène 3D prête"))
      .catch((erreur) =>
        console.error("Chargement de la scène impossible :", erreur),
      );
  }

  /**
   * Ce que fait chaque bouton quand son signal arrive.
   * @param {string} nom  rose, noir, orange, jaune, rouge, bleu, vert
   *   rose = chaussure, jaune = nez, orange = barbie, rouge = bouche (crachat), bleu = œil (laser),
   *   vert = sparadrap (la mouche s'envole / se fait écraser)
   * @param {boolean} moi true si le signal vient de cet écran
   */
  appliquerBouton(nom, moi) {
    if (nom === "rose") return this.scene3d.basculerAnimation("chaussure");
    if (nom === "jaune") return this.scene3d.basculerAnimation("nez");
    if (nom === "rouge") return this.scene3d.basculerAnimation("bouche");
    if (nom === "bleu") return this.scene3d.basculerAnimation("oeil");
    if (nom === "noir") return this.scene3d.basculerAnimation("sparadrap");
    if (nom === "orange") this.scene3d.basculerAnimation("barbie");
    if (!moi) this.scene3d.appuyerBouton(nom); // montre l'appui venu d'ailleurs
  }

  /**
   * Nettoie la scène et l'écoute Firebase lors du rechargement à chaud (HMR)
   */
  dispose() {
    this.arreterEcoute?.();
    this.scene3d?.dispose();
  }
}
