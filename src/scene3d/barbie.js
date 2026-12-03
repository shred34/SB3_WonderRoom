// Barbie : allongée au repos ; chaque clic sur le bouton orange la relance depuis le début
// (tentative ratée, appui sur la jambe robot, relevé, fourchette plantée).
// Le sang de la fois précédente s'efface en fondu pendant qu'elle repart.
//
// Le contact au sol est déjà dans l'animation (fusil, dents de la fourchette, sang) :
// le niveau y = 0 du modèle est le sol. On ne recolle donc pas la Barbie à chaque image
// (sol.js la soulèverait quand les dents s'enfoncent) : on pose ce niveau 0 sur la peau
// une seule fois, au chargement.
import * as THREE from "three";
import { creerSol } from "./sol.js";

// Placement sur la plateforme (repère Three.js). Réglé pour plateforme_peau_v2 :
// derrière à droite, à côté de la chaussure, la tête vers le nez.
// (anciennes valeurs Blender : x -0.05, y -0.95, rotation Z 330°)
export const PLACEMENT = {
  x: -0.05,
  z: 0.95,
  rotationY: THREE.MathUtils.degToRad(330), // radians, autour de la verticale
  echelle: 1.2,
  fondu: 1.8, // durée (s) du fondu du sang au redémarrage
};

const CLIPS = ["barbie_stab", "barbie"];

/**
 * @param {import('three/addons/loaders/GLTFLoader.js').GLTF} gltf  barbie.glb
 * @param {THREE.Mesh[]} plateformes  la peau sur laquelle la poser
 */
export function creerBarbie(gltf, plateformes = []) {
  const modele = gltf.scene;
  const objet = new THREE.Group();
  objet.name = "Barbie";
  objet.add(modele);
  objet.position.set(PLACEMENT.x, 0, PLACEMENT.z);
  objet.rotation.y = PLACEMENT.rotationY;
  objet.scale.setScalar(PLACEMENT.echelle);

  const clip =
    gltf.animations.find((a) => CLIPS.includes(a.name)) ?? gltf.animations[0];
  const mixer = new THREE.AnimationMixer(modele);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;

  const sang = [];
  let rougeur = null;
  modele.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh) o.frustumCulled = false; // sa boîte est celle de la pose de repos
    if (/^Blood_/.test(o.name)) sang.push(o);
    if (o.name === "Redness") rougeur = o;
  });

  // pose de départ (allongée, pas de sang) sans lancer l'animation
  function allerA(t) {
    action.enabled = true;
    action.paused = false;
    action.play();
    action.time = t;
    mixer.update(0);
    action.paused = true;
  }
  allerA(0);
  poserSurLaPeau();
  let dejaJoue = false;

  // ------------------------------------------------------------ pose sur la peau
  /**
   * Cherche les points de contact du modèle (sommets au niveau 0) à plusieurs moments
   * de l'animation, mesure la hauteur de la peau sous chacun, et pose le niveau 0
   * sur la plus haute : rien ne s'enfonce dans la peau.
   */
  function poserSurLaPeau() {
    if (!plateformes?.length) return;
    const v = new THREE.Vector3();
    const contacts = [];
    const instants = [0, 0.45, 0.7, 0.86, 1].map((f) => f * clip.duration);
    for (const t of instants) {
      allerA(t);
      objet.updateMatrixWorld(true);
      const versModele = modele.matrixWorld.clone().invert();
      modele.traverse((o) => {
        if (!o.isMesh || /^Blood_/.test(o.name)) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i += 3) {
          if (o.isSkinnedMesh) o.getVertexPosition(i, v);
          else v.fromBufferAttribute(pos, i);
          v.applyMatrix4(o.matrixWorld);
          const local = v.clone().applyMatrix4(versModele);
          if (local.y < 0.004 && local.y > -0.004) contacts.push(v.clone());
        }
      });
    }
    allerA(0);
    if (!contacts.length) return;
    const rayon = new THREE.Raycaster();
    const bas = new THREE.Vector3(0, -1, 0);
    let hauteur = -Infinity;
    const pas = Math.max(1, Math.floor(contacts.length / 60));
    for (let i = 0; i < contacts.length; i += pas) {
      const p = contacts[i];
      rayon.set(new THREE.Vector3(p.x, p.y + 20, p.z), bas);
      const touche = rayon.intersectObjects(plateformes, true)[0];
      if (touche) hauteur = Math.max(hauteur, touche.point.y);
    }
    if (isFinite(hauteur)) objet.position.y = hauteur;
    objet.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------ fondu du sang
  const fondus = []; // copies figées du sang précédent
  let fonduRougeur = null;
  const adoucir = (x) => 1 - (1 - x) * (1 - x);

  function figerLeSang() {
    objet.updateMatrixWorld(true);
    const versObjet = objet.matrixWorld.clone().invert();
    const echelle = new THREE.Vector3();
    for (const m of sang) {
      m.getWorldScale(echelle);
      if (echelle.x < 0.01 * objet.scale.x || !m.visible) continue;
      const copie = new THREE.Mesh(m.geometry, m.material.clone());
      copie.name = m.name + "_fondu";
      if (m.morphTargetInfluences) {
        copie.updateMorphTargets();
        copie.morphTargetInfluences = m.morphTargetInfluences.slice();
      }
      copie.matrixAutoUpdate = false;
      copie.matrix.multiplyMatrices(versObjet, m.matrixWorld);
      copie.material.transparent = true;
      copie.material.depthWrite = false;
      copie.renderOrder = 2;
      copie.castShadow = false;
      copie.receiveShadow = true;
      objet.add(copie);
      fondus.push({ mesh: copie, t: 0 });
    }
    if (rougeur && rougeur.scale.x > 0.95 && !fonduRougeur) {
      const origine = rougeur.material;
      const matiere = origine.clone();
      matiere.transparent = true;
      matiere.depthWrite = false;
      rougeur.material = matiere;
      fonduRougeur = { origine, matiere, t: 0 };
    }
  }

  function lancer() {
    if (dejaJoue) figerLeSang();
    dejaJoue = true;
    action.reset();
    action.paused = false;
    action.play();
  }

  return {
    objet,
    // chaque clic relance la Barbie (le bouton alterne activer / desactiver)
    activer: lancer,
    desactiver: lancer,
    rejouer: lancer,
    update(dt) {
      mixer.update(dt);
      for (const f of fondus) {
        f.t += dt / PLACEMENT.fondu;
        f.mesh.material.opacity = 1 - adoucir(Math.min(f.t, 1));
      }
      for (let i = fondus.length - 1; i >= 0; i--) {
        if (fondus[i].t < 1) continue;
        objet.remove(fondus[i].mesh);
        fondus[i].mesh.material.dispose();
        fondus.splice(i, 1);
      }
      if (fonduRougeur) {
        const r = fonduRougeur;
        r.t += dt / PLACEMENT.fondu;
        rougeur.scale.setScalar(1); // reste hors de la peau pendant le fondu
        r.matiere.opacity = 1 - adoucir(Math.min(r.t, 1));
        if (r.t >= 1) {
          rougeur.material = r.origine;
          r.matiere.dispose();
          fonduRougeur = null;
          mixer.update(0);
        }
      }
    },
  };
}
