// Contrôleur des 2 états : repos <-> animé (la même transition est jouée à l'envers)
import * as THREE from 'three';

export function creerChaussure(gltf, fondu = 0.25) {
  // au départ : aucune déformation (chaussure posée)
  gltf.scene.traverse(o => o.morphTargetInfluences?.fill(0));
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const action = nom => mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, nom));
  const transition = action('transition');
  const boucle = action('boucle');
  transition.setLoop(THREE.LoopOnce, 1);
  transition.clampWhenFinished = true;

  let etat = 'repos';                       // repos | monte | boucle | descend

  mixer.addEventListener('finished', e => {
    if (e.action !== transition) return;
    if (etat === 'monte') {                 // arrivé en haut : on lance la boucle
      boucle.reset().play();
      transition.stop();
      etat = 'boucle';
    } else if (etat === 'descend') {        // revenu en bas : immobile
      mixer.stopAllAction();
      etat = 'repos';
    }
  });

  function activer() {
    if (etat === 'repos') {
      transition.reset();
      transition.timeScale = 1;
      transition.play();
    } else if (etat === 'descend') {        // on repart vers le haut en cours de route
      transition.timeScale = 1;
      transition.paused = false;
    } else return;
    etat = 'monte';
  }

  function desactiver() {
    if (etat === 'boucle') {                // fondu vers le haut de la transition, puis retour
      transition.reset();
      transition.time = transition.getClip().duration;
      transition.timeScale = -1;
      transition.play();
      boucle.crossFadeTo(transition, fondu, false);
    } else if (etat === 'monte') {
      transition.timeScale = -1;
      transition.paused = false;
    } else return;
    etat = 'descend';
  }

  return {
    activer,
    desactiver,
    basculer: () => (etat === 'repos' || etat === 'descend' ? activer() : desactiver()),
    update: dt => mixer.update(dt),         // à appeler à chaque image
    get etat() { return etat; },
  };
}
