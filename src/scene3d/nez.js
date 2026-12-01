// Le nez : un clic joue tout le cycle "souffle" (exporté de Blender par creer_nez.py) :
// prise d'air, le souflet se déroule + la morve sort, pause, on réinspire, tout rentre.
// Entre deux cycles, les narines respirent doucement (shape key "narines").
import * as THREE from "three";

export function creerNez(gltf) {
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clip = THREE.AnimationClip.findByName(gltf.animations, "souffle") ?? gltf.animations[0];
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = false;            // à la fin : retour au repos

  let nez = null;
  gltf.scene.traverse((o) => {
    if (o.morphTargetDictionary && "narines" in o.morphTargetDictionary) nez = o;
  });
  const iNarines = nez?.morphTargetDictionary.narines;

  let enCours = false, temps = 0, surFin = null;
  mixer.addEventListener("finished", () => {
    enCours = false;
    surFin?.();
  });

  return {
    /** Lance un cycle ; renvoie false si un cycle est déjà en cours. */
    jouer(fin) {
      if (enCours) return false;
      enCours = true;
      surFin = fin;
      action.reset().play();
      return true;
    },
    get enCours() { return enCours; },
    duree: clip.duration,
    update(dt) {                                // à appeler à chaque image
      temps += dt;
      mixer.update(dt);
      if (!enCours && nez) {                    // respiration au repos
        nez.morphTargetInfluences[iNarines] = 0.15 * (0.5 - 0.5 * Math.cos(temps * 2 * Math.PI / 3.2));
      }
    },
  };
}
