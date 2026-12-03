// Pink sparadrap + fly: black button toggles the animation like the others.
//   activer()    -> le sparadrap se décolle à moitié, la mouche se reforme et
//                   vole en huit au-dessus tant que l'animation reste active
//   desactiver() -> la mouche se repose, le sparadrap se recolle et l'écrase (jus)
// sparadrap_mouche.glb contient 3 clips : "Ouverture", "Vol_Boucle", "Fermeture".
// Chaque clip pilote toutes les pistes : un seul clip actif à la fois (+ fondus).
import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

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
  objet.name = "sparadrap_mouche";

  // pose sur la plateforme : un rayon vers la peau donne la hauteur et la pente
  const HAUT = new THREE.Vector3(0, 1, 0);
  const toucherPeau = (origine, direction) => {
    const rayon = new THREE.Raycaster(origine, direction);
    const t = rayon.intersectObject(peau, false)[0];
    if (!t) return null;
    const n = t.face.normal.clone().transformDirection(peau.matrixWorld);
    if (n.dot(HAUT) < 0) n.negate();
    return { point: t.point, normale: n };
  };
  const qRot = new THREE.Quaternion().setFromAxisAngle(HAUT, p.rotationY);
  let base = null;
  if (peau) {
    peau.updateWorldMatrix(true, false);
    base = toucherPeau(new THREE.Vector3(p.x, 50, p.z), HAUT.clone().negate());
    if (!base) console.warn("Sparadrap : peau introuvable sous", p.x, p.z);
  }
  if (base) {
    // le sparadrap suit la pente de la peau (plateforme légèrement bombée)
    const qPente = new THREE.Quaternion().setFromUnitVectors(
      HAUT,
      base.normale,
    );
    objet.quaternion.copy(qPente.multiply(qRot));
    objet.position.copy(base.point).addScaledVector(base.normale, p.decalageY);
  } else {
    objet.quaternion.copy(qRot);
    objet.position.set(p.x, p.decalageY, p.z);
  }
  objet.scale.setScalar(p.echelle);
  objet.updateMatrixWorld(true);

  // le rabat et la mouche sortent des boîtes englobantes de la pose de repos
  objet.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  // la plaie est projetée sur le maillage de la peau (DecalGeometry) : elle en
  // épouse le relief au lieu d'être un plan qui s'enfonce dans la peau bombée
  const plaieGLB = objet.getObjectByName("Plaie");
  let plaie = plaieGLB;
  if (peau && plaieGLB) {
    const pos = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      ech = new THREE.Vector3();
    plaieGLB.matrixWorld.decompose(pos, q, ech);
    plaieGLB.geometry.computeBoundingBox();
    const bb = plaieGLB.geometry.boundingBox;
    const contact = toucherPeau(
      pos.clone().addScaledVector(HAUT, 2),
      HAUT.clone().negate(),
    );
    if (contact) {
      // repère du projecteur : X = longueur de la plaie, Z = normale de la peau
      const axeZ = contact.normale;
      const axeX = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      axeX.addScaledVector(axeZ, -axeX.dot(axeZ)).normalize();
      const axeY = new THREE.Vector3().crossVectors(axeZ, axeX);
      const orientation = new THREE.Euler().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(axeX, axeY, axeZ),
      );
      const taille = new THREE.Vector3(
        (bb.max.x - bb.min.x) * ech.x,
        (bb.max.z - bb.min.z) * ech.z,
        0.4,
      );
      plaie = new THREE.Mesh(
        new DecalGeometry(peau, contact.point, orientation, taille),
        plaieGLB.material,
      );
      plaie.name = "Plaie";
      plaieGLB.visible = false;
      (objet.parent ?? objet).add(plaie); // en coordonnées monde
    }
  }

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

  // ---- jus de mouche : apparaît à l'écrasement, s'efface au bout d'un moment ----
  const JUS_ATTENTE = 2.5; // s après la fin de la fermeture avant de s'effacer
  const JUS_FONDU = 1.5; // durée du fondu (s)
  const jusMeshes = [];
  objet.traverse((o) => {
    if (o.isMesh && o.name.startsWith("Jus_")) jusMeshes.push(o);
  });
  let jusOpacite = 0; // au chargement : pas de jus
  let jusCible = 0;
  let jusVitesse = 1;
  let jusAttente = -1; // < 0 : pas de compte à rebours en cours
  function appliquerJus() {
    for (const o of jusMeshes) {
      // la matière peut avoir été remplacée par polirMateriaux : on la prépare ici
      for (const m of [o.material].flat()) {
        if (!m.userData.jusPret) {
          m.transparent = true;
          m.depthWrite = false;
          m.userData.jusPret = true;
          m.needsUpdate = true;
        }
        m.opacity = jusOpacite;
      }
      o.visible = jusOpacite > 0.001;
      o.castShadow = false;
    }
  }
  appliquerJus();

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
      jusAttente = JUS_ATTENTE; // le jus reste un moment puis s'efface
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
          m.color?.setRGB(1, 0.74, 0.87); // deeper pink under AgX
          if (m.map) m.map = coeursEnNoir(m.map);
          m.needsUpdate = true;
        }
      });
      // la plaie est un décalque sur la peau : pas d'ombre, pas de z-fighting
      if (plaie) {
        plaie.castShadow = false;
        plaie.receiveShadow = true;
        plaie.renderOrder = 1;
        for (const m of [plaie.material].flat()) {
          m.transparent = true;
          m.depthWrite = false;
          m.polygonOffset = true;
          m.polygonOffsetFactor = -4;
          m.polygonOffsetUnits = -4;
          m.needsUpdate = true;
        }
      }
      appliquerJus();
    },
    get etat() {
      return etat;
    },
    activer() {
      if (etat === "ouverture" || etat === "vol") return;
      jouer(ouverture, etat === "ferme" ? 0 : fondu);
      etat = "ouverture";
      // le jus restant est réaspiré pendant que la mouche se reforme
      jusAttente = -1;
      jusCible = 0;
      jusVitesse = 1 / 0.6;
    },
    desactiver() {
      if (etat === "fermeture" || etat === "ferme") return;
      jouer(fermeture, fondu);
      etat = "fermeture";
      // jus pleinement visible (il est à taille 0 jusqu'à l'écrasement)
      jusAttente = -1;
      jusOpacite = jusCible = 1;
      appliquerJus();
    },
    update(dt) {
      mixer.update(dt);
      if (jusAttente >= 0) {
        jusAttente -= dt;
        if (jusAttente < 0) {
          jusCible = 0;
          jusVitesse = 1 / JUS_FONDU;
        }
      }
      if (jusOpacite !== jusCible) {
        const pas = jusVitesse * dt;
        jusOpacite =
          jusOpacite < jusCible
            ? Math.min(jusCible, jusOpacite + pas)
            : Math.max(jusCible, jusOpacite - pas);
        appliquerJus();
      }
    },
  };
}

/**
 * Les cœurs du motif (verts dans la texture) passent en noir. Seuls les pixels verts
 * changent (le rose et les petits points blancs restent) ; le contour plus foncé des
 * cœurs reste un peu plus noir que l'intérieur.
 */
const texturesNoircies = new WeakMap();
function coeursEnNoir(texture) {
  if (texturesNoircies.has(texture)) return texturesNoircies.get(texture);
  const img = texture.image;
  if (!img?.width) return texture;
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const donnees = g.getImageData(0, 0, c.width, c.height);
  const d = donnees.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], v = d[i + 1], b = d[i + 2];
    // part de vert : 0 sur le rose / le blanc, 1 dans les cœurs (bords anti-crénelés entre les deux)
    const vert = Math.min(1, Math.max(0, (v - Math.max(r, b) - 8) / 50));
    if (vert <= 0) continue;
    const noir = 14 + 0.12 * v; // le contour vert foncé donne un noir plus profond
    d[i] = r + (noir - r) * vert;
    d[i + 1] = v + (noir - v) * vert;
    d[i + 2] = b + (noir - b) * vert;
  }
  g.putImageData(donnees, 0, 0);
  const t = texture.clone();
  t.image = c;
  t.needsUpdate = true;
  texturesNoircies.set(texture, t);
  return t;
}
