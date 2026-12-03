// Sparadrap rose + mouche : bouton vert (marche / arrêt, comme les autres animations)
//   activer()    -> le sparadrap se décolle à moitié, la mouche se reforme et
//                   vole en huit au-dessus tant que l'animation reste active
//   desactiver() -> la mouche se repose, le sparadrap se recolle et l'écrase (jus)
// sparadrap_mouche.glb contient 3 clips : "Ouverture", "Vol_Boucle", "Fermeture".
// Chaque clip pilote toutes les pistes : un seul clip actif à la fois (+ fondus).
import * as THREE from "three";

// Réglages de placement sur la plateforme (repère three.js, Y en haut).
// Le modèle fait 6,82 unités de long à l'échelle 1 (le long de X),
// la partie qui se décolle est du côté +X.
export const PLACEMENT = {
  x: 0.75, // position sur la plateforme (à plat comme avant, un peu plus à droite)
  z: 2.3, // plus près du bord avant
  rotationY: 0, // radians, pour orienter le sparadrap
  echelle: 0.25, // 0.3 -> ~2 unités de long
  decalageY: 0.003, // petit décalage au-dessus de la peau (évite le z-fighting)
};

/**
 * @param {object} gltf   résultat de GLTFLoader pour sparadrap_mouche.glb
 * @param {object} opts
 * @param {THREE.Object3D} [opts.peau]  maillage de peau : le sparadrap est posé dessus
 * @param {object} [opts.placement]     surcharge de PLACEMENT
 * @param {number} [opts.fondu]         durée des fondus entre clips (s)
 */
export function creerSparadrap(
  gltf,
  { peau = null, placement = {}, fondu = 0.3 } = {},
) {
  const p = { ...PLACEMENT, ...placement };
  const objet = gltf.scene;
  objet.name = "sparadrap";

  // pose sur la plateforme : hauteur trouvée en lançant un rayon vers la peau
  let y = 0;
  if (peau) {
    peau.updateWorldMatrix(true, false);
    const rayon = new THREE.Raycaster(
      new THREE.Vector3(p.x, 50, p.z),
      new THREE.Vector3(0, -1, 0),
    );
    const touche = rayon.intersectObject(peau, false)[0];
    if (touche) y = touche.point.y;
    else console.warn("Sparadrap : peau introuvable sous", p.x, p.z);
  }
  objet.position.set(p.x, y + p.decalageY, p.z);
  objet.rotation.y = p.rotationY;
  objet.scale.setScalar(p.echelle);

  // le rabat et la mouche sortent des boîtes englobantes de la pose de repos
  objet.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  const mixer = new THREE.AnimationMixer(objet);
  const action = (nom) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, nom);
    if (!clip) throw new Error(`Sparadrap : clip "${nom}" introuvable`);
    return mixer.clipAction(clip);
  };
  const ouverture = action("Ouverture");
  const vol = action("Vol_Boucle");
  const fermeture = action("Fermeture");
  for (const a of [ouverture, fermeture]) {
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
  }
  vol.setLoop(THREE.LoopRepeat, Infinity);

  let courant = null;
  let etat = "ferme"; // 'ferme' | 'ouverture' | 'vol' | 'fermeture'

  function jouer(suivante, duree) {
    suivante.reset().setEffectiveWeight(1).play();
    if (courant && courant !== suivante) {
      if (duree > 0) courant.crossFadeTo(suivante, duree, false);
      else courant.stop();
    }
    courant = suivante;
  }

  // fin de l'ouverture -> vol en huit en boucle (même pose, pas de saut)
  mixer.addEventListener("finished", (e) => {
    if (e.action === ouverture && etat === "ouverture") {
      jouer(vol, 0);
      etat = "vol";
    } else if (e.action === fermeture && etat === "fermeture") {
      etat = "ferme";
    }
  });

  return {
    objet,
    /**
     * À appeler APRÈS Scene3D.polirMateriaux() : le tissu du sparadrap reste
     * mat (le clearcoat le délave et efface les cœurs), le jus reste brillant.
     */
    finaliserMateriaux() {
      objet.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [o.material].flat()) {
          if (!m?.name?.startsWith("Sparadrap")) continue;
          m.roughness = 0.7;
          m.clearcoat = 0.15;
          m.clearcoatRoughness = 0.5;
          m.envMapIntensity = 0.5;
          m.color?.setRGB(1, 0.74, 0.87); // rose plus soutenu sous AgX
          m.needsUpdate = true;
        }
      });
    },
    get etat() {
      return etat;
    },
    activer() {
      if (etat === "ouverture" || etat === "vol") return;
      jouer(ouverture, etat === "ferme" ? 0 : fondu);
      etat = "ouverture";
    },
    desactiver() {
      if (etat === "fermeture" || etat === "ferme") return;
      jouer(fermeture, fondu);
      etat = "fermeture";
    },
    update(dt) {
      mixer.update(dt);
    },
  };
}
