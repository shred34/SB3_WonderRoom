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
    const urlSearchParams = new URLSearchParams(window.location.search);
    const color = urlSearchParams.get("color") ?? "inconnu";
    this.uid = color;
    FirebaseConfig.sourceUID = this.uid;
    // "ecran-" + Math.random().toString(36).slice(2, 8);

    const conteneur = document.getElementById("scene");
    this.scene3d = new Scene3D(conteneur);

    // 1. ENVOI : un clic sur un bouton 3D envoie le signal sur Firebase
    this.scene3d.onBoutonClique = (nom, position) => {
      console.log("Bouton cliqué -> Firebase :", nom);
      envoyerBouton(nom, position);
    };

    // 2. RÉCEPTION : chaque signal reçu déclenche l'animation
    this.arreterEcoute = ecouterBoutons((signal, source) => {
      console.log(`Signal reçu : ${signal.target} (de ${source})`);
      this.appliquerBouton(signal, source);
    });

    this.scene3d.pret
      .then(() => console.log("Scène 3D prête"))
      .catch((erreur) =>
        console.error("Chargement de la scène impossible :", erreur),
      );
  }

  /**
   * Ce que fait chaque bouton quand son signal arrive.
   * @param {{ target: string, position: string }} signal Signal du bouton ciblé
   * @param {string} source UID parent du signal dans Firebase
   */
  appliquerBouton(signal, source) {
    const animations = {
      pink: "chaussure",
      green: "nez",
      red: "bouche",
      blue: "oeil",
      black: "sparadrap",
      orange: "barbie",
    };
    if (!["down", "up"].includes(signal?.position)) return;

    if (signal.target !== this.uid) {
      if (animations[signal.target]) {
        this.scene3d.setBoutonEnfonce(
          signal.target,
          signal.position === "down",
        );
      }
      return;
    }

    const animation = animations[source];
    if (!animation) return;

    const actif = signal.position === "down";
    if (source === this.uid) {
      this.scene3d.setBoutonEnfonce(source, actif);
    }
    if (this.scene3d.estActive(animation) !== actif) {
      this.scene3d.setAnimation(animation, actif, false);
    }
  }

  /**
   * Nettoie la scène et l'écoute Firebase lors du rechargement à chaud (HMR)
   */
  dispose() {
    this.arreterEcoute?.();
    this.scene3d?.dispose();
  }
}
