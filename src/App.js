import Scene3D from "./scene3d/Scene3D.js";

/**
 * Classe principale de l'application
 * Premier test, SANS Firebase : la scène 3D en plein écran.
 * Un clic sur le bouton rose démarre l'animation de la chaussure, un second l'arrête.
 */
export default class App {
  constructor() {
    console.log("Application initialisée");

    const conteneur = document.getElementById("scene");
    this.scene3d = new Scene3D(conteneur);

    this.scene3d.onBoutonClique = (nom) => {
      console.log("Bouton cliqué :", nom);
      if (nom === "rose") this.scene3d.basculerAnimation("chaussure");
      // nez retiré pour l'instant : à rebrancher avec la nouvelle version
      // if (nom === "jaune") this.scene3d.declencher("nez");
    };

    this.scene3d.pret
      .then(() => console.log("Scène 3D prête"))
      .catch((erreur) => console.error("Chargement de la scène impossible :", erreur));
  }

  /**
   * Nettoie la scène lors du rechargement à chaud (HMR)
   */
  dispose() {
    this.scene3d?.dispose();
  }
}
