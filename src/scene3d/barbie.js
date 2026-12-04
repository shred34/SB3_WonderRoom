// Barbie : allongée au repos.
//   bouton orange activé    -> elle se retourne en s'appuyant sur sa jambe robot et plante la fourchette
//   bouton orange désactivé -> retour : elle arrache la fourchette, se remet sur le dos, le sang s'efface en fondu
// Activée, elle reste plantée jusqu'à ce qu'on désactive (un signal répété ne la relance pas).
// Un clic en plein mouvement enchaîne sur l'autre sens avec un court fondu (pas de saut).
//
// Le contact au sol est déjà dans l'animation (fusil, dents de la fourchette, sang) :
// le niveau y = 0 du modèle est le sol. On ne recolle donc pas la Barbie à chaque image
// (sol.js la soulèverait quand les dents s'enfoncent) : on pose ce niveau 0 sur la peau
// une seule fois, au chargement.
import * as THREE from "three";

// Position sur la plateforme (unités Three.js, repère du monde). À ajuster à l'œil.
export const PLACEMENT = {
  x: 1.6,
  z: 0.4,
  y: 0.1,
  rotationY: 1, // radians, autour de la verticale
  echelle: 1.2,
  fondu: 5,
};

// Aspect du sang, appliqué par finaliserMateriaux() APRÈS polirMateriaux() de Scene3D.
// Sang épais : presque noir au centre, rouge vif sur les bords fins (couleurs de sommets),
// reflets nets mais sans vernis, pour qu'il ne paraisse pas rose et laiteux.
export const SANG = {
  teinte: 0x8a8a8a, // multiplie les couleurs de sommets (plus sombre = sang plus épais)
  roughness: 0.03,
  clearcoat: 0, // un vernis par-dessus voile le sang de blanc sous la lumière de la scène
  clearcoatRoughness: 0.02,
  envMapIntensity: 0.5,
  specularIntensity: 0.9,
  ior: 1.36,
};

const CLIPS = ["barbie_stab", "barbie"];

// Le clip contient les deux sens à la suite (images Blender, 24 i/s) :
// aller 1 -> 336, retour 337 -> 396 (la fin du retour = la pose de départ).
export const SEGMENTS = {
  finAller: 336 / 24,
  impact: 280 / 24, // avant l'impact, désactiver la ramène simplement à la pose de repos
  debutRetour: 337 / 24,
  finRetour: 396 / 24,
};
// Sons (images Blender) : un petit bruit d'articulation à chaque fois qu'un membre
// (tête, épaule, hanche) se met à bouger — relevé sur le clip — et la fourchette
// qui se plante à l'impact.
//   articulations : mouvements courts -> barbie_mouvement2 / 3 (en alternance)
//   longues       : mouvements de plus d'une demi-seconde -> barbie_mouvement1long
export const SONS_BARBIE = {
  articulations: [16, 37, 60, 84, 136, 215, 289, 302, 308, 342, 350, 371],
  longues: [71, 109, 147, 174, 229, 356],
  fourchette: 280,
};
const FONDU_ENCHAINE = 0.35; // s, quand on change de sens en plein mouvement
const FONDU_REPOS = 0.6; // s, retour direct à la pose de repos (désactivé avant l'impact)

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
  // deux actions sur le même clip (une par sens) pour pouvoir les fondre l'une dans l'autre
  const aller = mixer.clipAction(clip);
  const retour = mixer.clipAction(clip.clone());
  for (const a of [aller, retour]) {
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
  }

  const sang = [];
  let rougeur = null;
  modele.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh) o.frustumCulled = false; // sa boîte est celle de la pose de repos
    if (/^Blood_/.test(o.name)) sang.push(o);
    if (o.name === "Redness") rougeur = o;
  });

  // fige la Barbie à l'instant t du clip (sans lancer l'animation)
  function allerA(t) {
    retour.stop();
    aller.reset();
    aller.setEffectiveWeight(1);
    aller.play();
    aller.time = t;
    mixer.update(0);
    aller.paused = true;
  }
  allerA(0); // pose de départ : allongée, pas de sang
  poserSurLaPeau();
  objet.position.y += PLACEMENT.y ?? 0;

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
    const instants = [0, 0.45, 0.7, 0.86, 1].map((f) => f * SEGMENTS.finAller);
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
      copie.renderOrder = 3;
      copie.castShadow = false;
      copie.receiveShadow = true;
      // fondu homogène : le sang est fait de plusieurs couches superposées ; en
      // transparence on les verrait l'une à travers l'autre. Un « masque » invisible
      // écrit d'abord la profondeur de toutes les couches, puis seule la surface du
      // dessus est dessinée (même profondeur = test « plus proche ou égal » réussi).
      const masque = new THREE.Mesh(
        m.geometry,
        // transparent : dessiné après la peau (opaque), juste avant le sang
        new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true }),
      );
      masque.name = m.name + "_masque";
      if (m.morphTargetInfluences) {
        masque.updateMorphTargets();
        masque.morphTargetInfluences = m.morphTargetInfluences.slice();
      }
      masque.matrixAutoUpdate = false;
      masque.matrix.copy(copie.matrix);
      masque.renderOrder = 2;
      masque.castShadow = masque.receiveShadow = false;
      objet.add(masque);
      objet.add(copie);
      fondus.push({ mesh: copie, masque, t: 0 });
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

  // ------------------------------------------------------------ les deux sens
  const actif = (a) => a.isScheduled() && a.getEffectiveWeight() > 0;
  /** lance « nouvelle » à l'instant t, en fondu depuis « ancienne » si elle est visible */
  function demarrer(nouvelle, t, ancienne, duree, figee = false) {
    const fondre = duree > 0 && actif(ancienne);
    nouvelle.reset();
    nouvelle.setEffectiveWeight(1);
    nouvelle.play();
    nouvelle.time = t;
    nouvelle.paused = figee;
    if (fondre) nouvelle.crossFadeFrom(ancienne, duree, false);
    else ancienne.stop();
  }

  // état demandé : un signal répété (ex. écho Firebase) ne relance rien.
  // Activée, elle joue l'aller puis RESTE plantée ; seul « desactiver » la fait repartir.
  let active = false;

  function activer() {
    if (active) return;
    active = true;
    demarrer(aller, 0, retour, FONDU_ENCHAINE);
  }

  function desactiver() {
    if (!active) return;
    active = false;
    figerLeSang(); // le sang visible s'efface en fondu (rien s'il n'y en a pas)
    const tempsAller = actif(aller) ? aller.time : SEGMENTS.finAller;
    if (tempsAller < SEGMENTS.impact)
      // pas encore plantée : on la ramène en douceur à la pose de repos
      demarrer(retour, SEGMENTS.finRetour, aller, FONDU_REPOS, true);
    else {
      // déjà plantée : la fin de l'aller est la première pose du retour, pas besoin de fondu
      const auBout = tempsAller >= SEGMENTS.finAller - 1e-3;
      demarrer(
        retour,
        SEGMENTS.debutRetour,
        aller,
        auBout ? 0 : FONDU_ENCHAINE,
      );
    }
  }

  /** À appeler après polirMateriaux() (comme sparadrap.finaliserMateriaux()). */
  function finaliserMateriaux() {
    const reglages = SANG;
    const faites = new Map();
    for (const m of sang) {
      if (!faites.has(m.material)) {
        const p = m.material.isMeshPhysicalMaterial
          ? m.material
          : new THREE.MeshPhysicalMaterial().copy(m.material);
        p.vertexColors = true;
        p.color.set(reglages.teinte);
        p.metalness = 0;
        for (const k of [
          "roughness",
          "clearcoat",
          "clearcoatRoughness",
          "envMapIntensity",
          "specularIntensity",
          "ior",
        ])
          p[k] = reglages[k];
        p.needsUpdate = true;
        faites.set(m.material, p);
      }
      m.material = faites.get(m.material);
      m.castShadow = false; // flaque plate : son ombre salirait la peau
      m.receiveShadow = true;
    }
  }

  // ------------------------------------------------------------ sons
  // surSon(nom) : "articulation" (nom du son : barbie_mouvement1/2/3) ou "fourchette"
  let tempsSon = null; // instant du clip à l'image précédente (null = pas d'action en lecture)
  let actionSon = null;
  let dernierCourt = 3;
  function emettreSons() {
    const a = actif(retour) && !retour.paused ? retour : actif(aller) && !aller.paused ? aller : null;
    if (!a) { tempsSon = null; actionSon = null; return; }
    const t = a.time * 24, avant = a === actionSon ? tempsSon : null;
    actionSon = a; tempsSon = t;
    if (avant === null || t <= avant) return;
    const passe = (f) => avant < f && f <= t;
    for (const f of SONS_BARBIE.longues)
      if (passe(f)) api.surSon?.("barbie_mouvement1long");
    for (const f of SONS_BARBIE.articulations) {
      if (!passe(f)) continue;
      dernierCourt = dernierCourt === 2 ? 3 : 2; // 2 et 3 en alternance
      api.surSon?.(`barbie_mouvement${dernierCourt}`);
    }
    if (a === aller && passe(SONS_BARBIE.fourchette)) api.surSon?.("fourchette_plantee");
  }

  const api = {
    /** (nom du son) => {} : branché par Scene3D sur sons.js */
    surSon: null,
    objet,
    finaliserMateriaux,
    activer,
    desactiver,
    /** pour les outils (viewer, analyse) : fige la Barbie à l'instant t du clip */
    voir: allerA,
    get temps() {
      return actif(retour) ? retour.time : aller.time;
    },
    duree: clip.duration,
    update(dt) {
      mixer.update(dt);
      emettreSons();
      // l'aller s'arrête à sa dernière image (le clip continue avec le retour)
      if (aller.enabled && !aller.paused && aller.time >= SEGMENTS.finAller) {
        aller.time = SEGMENTS.finAller;
        aller.paused = true;
        mixer.update(0);
      }
      for (const f of fondus) {
        f.t += dt / PLACEMENT.fondu;
        f.mesh.material.opacity = 1 - adoucir(Math.min(f.t, 1));
      }
      for (let i = fondus.length - 1; i >= 0; i--) {
        if (fondus[i].t < 1) continue;
        objet.remove(fondus[i].mesh, fondus[i].masque);
        fondus[i].mesh.material.dispose();
        fondus[i].masque.material.dispose();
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
  return api;
}
