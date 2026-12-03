// La Barbie : elle se réveille, roule en poussant sur son pied, plante son canon.
// Même logique que la chaussure : activer() joue l'animation et garde la pose finale,
// desactiver() la rejoue à l'envers jusqu'à la pose de départ.
// La hauteur est calculée en direct par sol.js : elle reste toujours posée sur la plateforme.
import * as THREE from "three";
import { creerSol } from "./sol.js";

// Placement sur la plateforme (valeurs Blender : x, y, rotation Z en degrés), et taille.
// Réglé pour plateforme_peau_v2 : derrière à droite, à côté de la chaussure.
const PLACEMENT = {
  xBlender: -0.05, // décalée pour que la rotation de 180° la garde au même endroit
  yBlender: -0.95,
  rotationZ: 330, // tournée de 180° : la tête vers le nez
  echelle: 1.2,
};

/**
 * @param {object} gltf          résultat du GLTFLoader pour /barbie.glb
 * @param {THREE.Object3D[]} plateformes  meshes sur lesquels elle se pose (ex. WEB_plateforme)
 */
export function creerBarbie(gltf, plateformes) {
  // groupe porteur : on le place sur la plateforme, gltf.scene ne gère que la hauteur
  const groupe = new THREE.Group();
  groupe.name = "barbie";
  groupe.position.set(PLACEMENT.xBlender, 0, -PLACEMENT.yBlender); // Blender (x, y) -> Three (x, -z)
  groupe.rotation.y = THREE.MathUtils.degToRad(PLACEMENT.rotationZ);
  groupe.scale.setScalar(PLACEMENT.echelle);
  groupe.add(gltf.scene);

  const mixer = new THREE.AnimationMixer(gltf.scene);
  const action = mixer.clipAction(gltf.animations[0]);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  action.paused = true; // pose de départ, immobile

  const sol = creerSol(gltf.scene, { plateformes });
  let etat = "repos"; // repos | joue | finie | retour
  let saut = true; // poser au sol tout de suite (premier affichage)

  mixer.addEventListener("finished", () => {
    if (etat === "joue") etat = "finie";
    else if (etat === "retour") etat = "repos";
  });

  function activer() {
    if (etat === "repos" || etat === "retour") {
      if (etat === "repos") action.reset(); // reset() remet paused à false
      action.timeScale = 1;
      action.paused = false;
      action.play();
      etat = "joue";
    }
  }

  function desactiver() {
    if (etat === "finie" || etat === "joue") {
      if (etat === "finie") action.time = action.getClip().duration;
      action.timeScale = -1;
      action.paused = false;
      action.enabled = true;
      etat = "retour";
    }
  }

  return {
    objet: groupe, // à ajouter dans la scène
    activer,
    desactiver,
    basculer: () =>
      etat === "repos" || etat === "retour" ? activer() : desactiver(),
    update(dt) {
      mixer.update(dt);
      sol.update(dt, saut);
      saut = false;
    },
    get etat() {
      return etat;
    },
    duree: gltf.animations[0].duration,
  };
}
