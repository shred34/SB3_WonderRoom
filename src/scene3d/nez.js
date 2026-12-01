// Le nez (nez_scene.glb, exporté de Blender) : marche / arrêt, comme la chaussure.
//   activer()    : sortie (le souflet se déroule, la morve coule), puis boucle
//                  (tout reste sorti, les narines bougent) jusqu'au prochain clic
//   desactiver() : retour (on réinspire, tout rentre), puis repos
// Chaque appel réagit tout de suite, même au milieu d'une animation (fondu court).
// Au repos, les narines respirent doucement (shape key "narines").
import * as THREE from "three";

const FPS = 24;
const PARTIES = { sortie: [0, 26], boucle: [26, 44], retour: [44, 76] };   // frames Blender
const FONDU = 0.18;                                                         // secondes

export function creerNez(gltf) {
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clip = gltf.animations[0];
  const actions = {};
  for (const [nom, [debut, fin]] of Object.entries(PARTIES)) {
    const a = mixer.clipAction(THREE.AnimationUtils.subclip(clip, nom, debut, fin, FPS));
    a.setLoop(nom === "boucle" ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = nom !== "boucle";
    actions[nom] = a;
  }

  // au départ : tout au repos (toutes les shape keys à 0)
  let nez = null;
  gltf.scene.traverse((o) => {
    if (o.morphTargetInfluences) o.morphTargetInfluences.fill(0);
    if (o.morphTargetDictionary && "narines" in o.morphTargetDictionary) nez = o;
  });
  const iNarines = nez?.morphTargetDictionary.narines;

  let etat = "repos";          // repos | sortie | boucle | retour
  let courante = null, temps = 0;

  function jouer(nom) {
    const suivante = actions[nom];
    suivante.reset().setEffectiveWeight(1).play();
    if (courante && courante !== suivante) courante.crossFadeTo(suivante, FONDU, false);
    courante = suivante;
    etat = nom;
  }

  mixer.addEventListener("finished", (e) => {
    if (e.action === actions.sortie && etat === "sortie") jouer("boucle");
    else if (e.action === actions.retour && etat === "retour") etat = "repos";
  });

  return {
    /** sortie puis boucle ; renvoie true si l'animation (re)part de la sortie */
    activer() {
      if (etat === "sortie" || etat === "boucle") return false;
      jouer("sortie");
      return true;
    },
    desactiver() {
      if (etat === "repos" || etat === "retour") return;
      jouer("retour");
    },
    get etat() { return etat; },
    update(dt) {                                // à appeler à chaque image
      temps += dt;
      mixer.update(dt);
      if (etat === "repos" && nez) {            // respiration au repos
        nez.morphTargetInfluences[iNarines] = 0.15 * (0.5 - 0.5 * Math.cos(temps * 2 * Math.PI / 3.2));
      }
    },
  };
}
