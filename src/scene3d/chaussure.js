// Basket : le talon se soulève (morph targets) et, dessous, une plaie d'où une
// mouche se reforme, sort de sous le talon et vient voler en grands huit devant la basket.
//   activer()    -> le talon monte, la mouche se reforme et s'envole (boucle)
//   desactiver() -> la mouche revient se poser sous le talon, la basket retombe
//                   d'un coup et l'écrase (jus)
// La mouche, la plaie et le jus viennent de sparadrap.glb (clips "Ouverture",
// "Vol_Boucle", "Fermeture" : on n'en garde que les pistes de la mouche et du jus).
// Le chewing-gum (CHEWINGGUM) est retiré de la basket et rendu dans `chewingGum`
// pour être collé sous le sparadrap (voir sparadrap.js).
import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

export const REGLAGES_MOUCHE = {
  echelle: 0.35, // taille de la mouche (le sparadrap l'avait à 0.25)
  eclaboussures: false, // éclaboussures d'origine du GLB (à l'arrière du talon) : désactivées
  echelleJus: 0.7, // taille des éclaboussures autour du talon (1 = comme sous le sparadrap)
  marge: 0.3, // distance (unités scène) parcourue derrière le talon avant de monter
  hauteurSortie: 0.45, // hauteur (unités locales de la mouche) à laquelle elle est sortie
  hauteurVol: 1.25, // hauteur où elle arrive après l'envol (x hauteur d'origine)
  tailleplaie: [1.15, 0.4], // longueur, largeur de la plaie (unités scène)
  // la plaie est posée sous la semelle : elle commence à cette distance avant le bord
  // du talon et file vers la pointe (cachée basket posée, visible talon levé)
  retraitPlaie: 0.06,
  // aspect de la plaie : sa texture de relief (normal map) dessine une entaille en creux ;
  // à 1, avec une lumière rasante et le vernis de polirMateriaux, elle paraît très enfoncée
  reliefPlaie: 0.3, // 0 = plate, 1 = relief d'origine
  brillancePlaie: 0.02, // vernis (clearcoat, 0..1, garder > 0 : à 0 le rendu se voile de gris) ; null = polirMateriaux
  refletPlaie: 0.15, // force des reflets (sinon la lumière bleutée la voile de gris)
  // la plaie est calquée sur les triangles de la peau ; si la peau est affichée plus haut
  // (displacement map dans sa matière), elle passerait dessous. On la soulève de ce
  // déplacement (calculé tout seul) + cette marge (unités scène). À augmenter si la
  // plaie est encore en partie cachée par la peau.
  margePeau: 0.006,
  // vol devant la basket (unités scène) : grands huit côté caméra
  devant: 0.4, // distance entre l'avant de la basket et le centre du vol
  hauteurBoucle: 0.42, // hauteur du vol au-dessus de la peau
  largeurBoucle: 0.9, // amplitude gauche-droite
  profondeurBoucle: 0.3, // amplitude avant-arrière
  montee: 0.18, // amplitude haut-bas
  dureeBoucle: 6, // secondes pour un huit complet
  // la mouche contourne les objets de api.obstacles (ex. la fourchette plantée) :
  // elle passe par-dessus, au moins à cette distance (unités scène)
  ecartObstacle: 0.15,
  approcheObstacle: 0.35, // distance sur laquelle elle commence à monter avant l'obstacle
  dureeArrivee: 1.6, // temps pour passer de sous le talon au vol devant la basket
  // pattes (animées dans le shader) : au sol elles grouillent, en vol elles pédalent
  pattesSol: [0.3, 5], // amplitude (radians), vitesse : mouvement lent et doux
  pattesVol: [0.22, 3],
  pliPattes: [0.6, 1], // pli des pattes vers l'intérieur : [au sol, en vol]
  // flaques de jus qui débordent sur le côté de la basket (côté caméra) après l'écrasement :
  // [position le long de la semelle (0 = sous le talon, négatif = vers la pointe), rayon] (unités scène)
  flaques: [
    [0, 0.15],
  ],
  formeFlaque: [1.3, 2.1], // étirement : [vers l'extérieur, le long du bord de la semelle]
  dureeFlaque: 1.8, // temps pour que la flaque finisse de s'étaler
  dureeAtterrissage: 1.8, // temps (s) pour redescendre se poser sous le talon (0,9 s dans le GLB)
  attenteJus: 5, // après la fin de l'écrasement, avant que le jus ne s'efface
};

// le talon retombe plus vite qu'il ne monte (effet « écrasement »)
const VITESSE_DESCENTE = 2;
// temps entre le début de la descente et le moment où le talon touche la mouche
const TEMPS_IMPACT = 0.42;

/**
 * @param {object} gltf          chaussure.glb
 * @param {object} [opts]
 * @param {object} [opts.mouche] sparadrap.glb : on y prend la mouche, la plaie et le jus
 * @param {THREE.Object3D} [opts.peau] maillage de peau (plaie projetée dessus)
 * @param {THREE.Camera} [opts.camera] la caméra : la mouche vole devant la basket, de son côté
 * @param {number} [opts.fondu]  fondu entre clips (s)
 */
export function creerChaussure(gltf, { mouche = null, peau = null, camera = null, fondu = 0.25 } = {}) {
  const racine = gltf.scene;
  racine.updateMatrixWorld(true);
  // au départ : aucune déformation (chaussure posée)
  racine.traverse((o) => o.morphTargetInfluences?.fill(0));

  // ---- le chewing-gum part sous le sparadrap : on note où il était (sous le talon)
  const gum = racine.getObjectByName("CHEWINGGUM");
  const ancre = new THREE.Vector3();
  if (gum) {
    gum.getWorldPosition(ancre);
    gum.removeFromParent();
  }
  const semelle = racine.getObjectByName("chaussure_web");

  // ---- talon : les clips sans les pistes du chewing-gum
  const mixer = new THREE.AnimationMixer(racine);
  const action = (nom) =>
    mixer.clipAction(garderPistes(THREE.AnimationClip.findByName(gltf.animations, nom), racine));
  const transition = action("transition");
  const boucle = action("boucle");
  transition.setLoop(THREE.LoopOnce, 1);
  transition.clampWhenFinished = true;

  let etat = "repos"; // repos | monte | boucle | descend
  let voulu = false;
  let attenteDescente = -1; // > 0 : la basket attend que la mouche soit posée

  mixer.addEventListener("finished", (e) => {
    if (e.action !== transition) return;
    if (etat === "monte") {
      boucle.reset().play();
      transition.stop();
      etat = "boucle";
    } else if (etat === "descend") {
      mixer.stopAllAction();
      etat = "repos";
    }
  });

  function monter() {
    if (etat === "repos") {
      transition.reset();
      transition.timeScale = 1;
      transition.play();
    } else if (etat === "descend") {
      transition.timeScale = 1;
      transition.paused = false;
    } else return;
    etat = "monte";
    api.surSon?.("leve");
  }

  function descendre() {
    if (etat === "boucle") {
      transition.reset();
      transition.time = transition.getClip().duration;
      transition.timeScale = -VITESSE_DESCENTE;
      transition.play();
      boucle.crossFadeTo(transition, fondu, false);
    } else if (etat === "monte") {
      transition.timeScale = -VITESSE_DESCENTE;
      transition.paused = false;
    } else return;
    etat = "descend";
    api.surSon?.("baisse");
  }

  // ---- mouche + plaie + jus sous le talon
  // maillages que la mouche contourne en vol (remplis par la scène, ex. la fourchette)
  const obstacles = [];
  const m = mouche && gum ? creerMouche(mouche, racine, semelle, ancre, peau, camera, obstacles) : null;
  if (m) m.surEcrasement = () => api.surSon?.("ecrasee");
  let moucheEnVol = false;

  const api = {
    /** sons : (évènement) => {} avec "leve", "baisse" (le talon), "volDebut" / "volFin"
     *  (la mouche vole), "ecrasee" (le talon l'écrase) */
    surSon: null,
    chewingGum: gum,
    obstacles,
    objetMouche: m?.objet ?? null,
    activer() {
      voulu = true;
      attenteDescente = -1;
      monter();
      m?.activer();
    },
    desactiver() {
      voulu = false;
      if (!m) return descendre();
      m.desactiver();
      // la basket reste levée le temps que la mouche revienne se poser dessous
      if (etat === "monte" || etat === "boucle")
        attenteDescente = Math.max(0.01, m.instantEcrasement - TEMPS_IMPACT);
    },
    basculer() {
      voulu ? this.desactiver() : this.activer();
    },
    finaliserMateriaux() {
      m?.finaliserMateriaux();
    },
    update(dt) {
      if (attenteDescente > 0) {
        attenteDescente -= dt;
        if (attenteDescente <= 0) descendre();
      }
      mixer.update(dt);
      m?.update(dt);
      const enVol = Boolean(m?.enVol);
      if (enVol !== moucheEnVol) api.surSon?.(enVol ? "volDebut" : "volFin");
      moucheEnVol = enVol;
    },
    get etat() {
      return etat;
    },
  };
  return api;
}

/** Copie du clip sans les pistes dont l'objet n'existe pas (plus) sous `racine`. */
function garderPistes(clip, racine) {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => {
    const nom = THREE.PropertyBinding.parseTrackName(t.name).nodeName;
    return Boolean(racine.getObjectByName(nom));
  });
  return c;
}

const lisser = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Sort la mouche de sparadrap.glb et la pose sous le talon : groupe orienté pour
 * que l'axe +X de la mouche pointe vers l'arrière du talon (là où elle s'échappe).
 */
function creerMouche(gltfMouche, racineChaussure, semelle, ancre, peau, camera, obstacles = []) {
  const R = REGLAGES_MOUCHE;
  const sceneMouche = gltfMouche.scene;
  const noeudMouche = sceneMouche.getObjectByName("Mouche");
  const noeudJus = sceneMouche.getObjectByName("Jus");
  const plaieGLB = sceneMouche.getObjectByName("Plaie");
  if (!noeudMouche) return null;

  // point sur la peau sous le talon
  const HAUT = new THREE.Vector3(0, 1, 0);
  const toucher = (x, z) => {
    if (!peau) return null;
    const t = new THREE.Raycaster(new THREE.Vector3(x, 50, z), HAUT.clone().negate())
      .intersectObject(peau, false)[0];
    if (!t) return null;
    const n = t.face.normal.clone().transformDirection(peau.matrixWorld);
    if (n.y < 0) n.negate();
    return { point: t.point, normale: n };
  };
  if (peau) peau.updateWorldMatrix(true, false);
  // hauteur dont la peau est affichée au-dessus de ses triangles (displacement map)
  const matPeau = peau ? [peau.material].flat()[0] : null;
  const deplacementPeau = matPeau?.displacementMap
    ? Math.max(0, (matPeau.displacementScale ?? 1) + (matPeau.displacementBias ?? 0)) *
      Math.max(...peau.getWorldScale(new THREE.Vector3()).toArray())
    : 0;
  const leveePeau = deplacementPeau + R.margePeau;
  const sol = toucher(ancre.x, ancre.z);
  const A = sol ? sol.point.clone() : ancre.clone();
  if (sol) A.addScaledVector(sol.normale, deplacementPeau); // sur la peau telle qu'affichée

  // direction de fuite : du milieu de la semelle vers le talon, et jusqu'où va le talon
  const E = new THREE.Vector3(-1, 0, 0);
  let bordTalon = 0.3;
  let pointsSemelle = [];
  let pointsDessous = [];
  if (semelle) {
    const pos = semelle.geometry.attributes.position;
    const v = new THREE.Vector3();
    const pts = [];
    let yMin = Infinity;
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i).applyMatrix4(semelle.matrixWorld);
      pts.push(v.clone());
      yMin = Math.min(yMin, v.y);
    }
    pointsSemelle = pts;
    const dessous = pts.filter((p) => p.y < yMin + 0.12);
    pointsDessous = dessous;
    const centre = new THREE.Vector3();
    dessous.forEach((p) => centre.add(p));
    centre.divideScalar(Math.max(1, dessous.length));
    E.set(A.x - centre.x, 0, A.z - centre.z);
    if (E.lengthSq() < 1e-6) E.set(-1, 0, 0);
    E.normalize();
    const cote = new THREE.Vector3(-E.z, 0, E.x);
    bordTalon = 0;
    for (const p of dessous) {
      const d = p.clone().sub(A).setY(0);
      if (Math.abs(d.dot(cote)) < 0.25) bordTalon = Math.max(bordTalon, d.dot(E));
    }
  }

  // groupe posé sur la peau : origine = la mouche au repos (x = 1,5 dans le GLB)
  const objet = new THREE.Group();
  objet.name = "mouche_talon";
  objet.position.copy(A);
  objet.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), E);
  objet.scale.setScalar(R.echelle);
  const decalage = new THREE.Group();
  decalage.position.set(-1.5, 0, 0);
  objet.add(decalage);
  decalage.add(noeudMouche);
  if (noeudJus) {
    // le jus resserré autour de la mouche écrasée
    const jus = new THREE.Group();
    jus.position.set(1.5, 0, 0);
    jus.scale.set(R.echelleJus, 1, R.echelleJus);
    const interieur = new THREE.Group();
    interieur.position.set(-1.5, 0, 0);
    jus.add(interieur);
    interieur.add(noeudJus);
    decalage.add(jus);
    jus.visible = R.eclaboussures;
  }
  if (plaieGLB) plaieGLB.removeFromParent();
  (racineChaussure.parent ?? racineChaussure).add(objet);
  objet.updateMatrixWorld(true);
  objet.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  // ---- la plaie : décalque sur la peau, dans l'axe de fuite (le bout dépasse du talon)
  let plaie = null;
  if (peau && plaieGLB && sol) {
    const axeZ = sol.normale;
    const axeX = E.clone().addScaledVector(axeZ, -E.dot(axeZ)).normalize();
    const axeY = new THREE.Vector3().crossVectors(axeZ, axeX);
    const orientation = new THREE.Euler().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(axeX, axeY, axeZ),
    );
    // dans l'axe de la semelle : de juste avant le bord du talon vers la pointe,
    // centrée sur la largeur de l'empreinte
    const lat = new THREE.Vector3().crossVectors(axeZ, axeX).normalize();
    let somme = 0, n = 0;
    for (const p of pointsDessous) {
      const d = p.clone().sub(A);
      const le = d.dot(E);
      if (le < bordTalon && le > bordTalon - R.tailleplaie[0]) {
        somme += d.dot(lat);
        n++;
      }
    }
    const centre = A.clone()
      .addScaledVector(axeX, bordTalon - R.retraitPlaie - R.tailleplaie[0] / 2)
      .addScaledVector(lat, n ? somme / n : 0);
    // un peu à l'abri du côté caméra (le halo rouge ne doit pas dépasser de la semelle)
    const versCam = camera
      ? new THREE.Vector3(0, 0, 1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize()
      : new THREE.Vector3(0.43, 0, 0.9).normalize();
    centre.addScaledVector(lat, -Math.sign(lat.dot(versCam)) * 0.05);
    plaie = new THREE.Mesh(
      new DecalGeometry(peau, centre, orientation, new THREE.Vector3(R.tailleplaie[0], R.tailleplaie[1], 0.4)),
      plaieGLB.material,
    );
    plaie.name = "Plaie";
    // soulevée au niveau de la peau affichée (sinon elle passe en partie dessous)
    {
      const p = plaie.geometry.attributes.position,
        nn = plaie.geometry.attributes.normal;
      for (let i = 0; i < p.count; i++)
        p.setXYZ(
          i,
          p.getX(i) + nn.getX(i) * leveePeau,
          p.getY(i) + nn.getY(i) * leveePeau,
          p.getZ(i) + nn.getZ(i) * leveePeau,
        );
      p.needsUpdate = true;
      plaie.geometry.computeBoundingSphere();
    }
    objet.parent.add(plaie);
  }

  // ---- clips : seulement la mouche et le jus, trajectoire déformée pour sortir de sous le talon
  const D = (bordTalon + R.marge) / R.echelle; // en unités locales de la mouche
  const mixer = new THREE.AnimationMixer(objet);
  const clip = (nom) => {
    const c = garderPistes(THREE.AnimationClip.findByName(gltfMouche.animations, nom), objet);
    c.tracks = c.tracks.map((t) => (t.name === "Mouche.position" ? deformerTrajet(t, D) : t));
    if (nom === "Ouverture") accelererDebut(c);
    if (nom === "Fermeture") ralentirAtterrissage(c);
    return c;
  };
  // la mouche redescend moins vite se poser (le reste du clip est juste décalé)
  function ralentirAtterrissage(c) {
    const ecart = R.dureeAtterrissage - 0.92;
    reechelonner(c, [
      [0, 0],
      [0.92, R.dureeAtterrissage],
      [10, 10 + ecart],
    ]);
  }
  function reechelonner(c, points) {
    const carte = (t) => {
      for (let i = 1; i < points.length; i++)
        if (t <= points[i][0]) {
          const [a0, b0] = points[i - 1],
            [a1, b1] = points[i];
          return b0 + ((t - a0) / (a1 - a0)) * (b1 - b0);
        }
      return t;
    };
    for (const t of c.tracks) t.times = t.times.map(carte);
    c.duration = carte(c.duration);
  }
  // la mouche se reforme tout de suite (dans le GLB elle attend ~0,7 s), puis reste
  // debout en remuant les pattes jusqu'à ce que le talon soit levé, et s'envole
  function accelererDebut(c) {
    const points = [
      [0, 0],
      [0.6, 0.05],
      [1.0, 0.38],
      [1.19, 1.1],
      [10, 9.91],
    ];
    const carte = (t) => {
      for (let i = 1; i < points.length; i++)
        if (t <= points[i][0]) {
          const [a0, b0] = points[i - 1],
            [a1, b1] = points[i];
          return b0 + ((t - a0) / (a1 - a0)) * (b1 - b0);
        }
      return t;
    };
    for (const t of c.tracks) t.times = t.times.map(carte);
    c.duration = carte(c.duration);
  }
  function deformerTrajet(piste, D) {
    // rééchantillonnée finement pour que la déformation reste douce entre les clés
    const t0 = piste.times[0],
      t1 = piste.times[piste.times.length - 1];
    const n = Math.max(2, Math.ceil((t1 - t0) * 30) + 1);
    const interp = piste.createInterpolant();
    const temps = new Float32Array(n),
      valeurs = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = t0 + ((t1 - t0) * i) / (n - 1);
      const [x, y, z] = interp.evaluate(t);
      temps[i] = t;
      // plus elle monte, plus elle s'écarte du talon ; le vol est monté un peu plus haut
      const sortie = lisser(0.02, R.hauteurSortie, y);
      valeurs[i * 3] = x + D * sortie;
      valeurs[i * 3 + 1] = y * (1 + (R.hauteurVol - 1) * lisser(0.6, 2.1, y));
      valeurs[i * 3 + 2] = z;
    }
    return new THREE.VectorKeyframeTrack(piste.name, temps, valeurs);
  }
  const ouverture = mixer.clipAction(clip("Ouverture"));
  const vol = mixer.clipAction(clip("Vol_Boucle"));
  const fermeture = mixer.clipAction(clip("Fermeture"));
  for (const a of [ouverture, fermeture]) {
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
  }
  vol.setLoop(THREE.LoopRepeat, Infinity);

  // instant (dans "Fermeture") où la mouche commence à s'aplatir
  let instantEcrasement = 1.54;
  const echelleF = fermeture.getClip().tracks.find((t) => t.name === "Mouche.scale");
  if (echelleF) {
    for (let i = echelleF.times.length - 1; i >= 0; i--)
      if (echelleF.values[i * 3 + 1] > 0.8) {
        instantEcrasement = echelleF.times[i];
        break;
      }
  }

  // ---------- vol devant la basket (trajectoire calculée, remplace le petit huit du GLB) ----------
  const noeudVol = noeudMouche.getObjectByName("Mouche_Vol");
  const HAUT_MONDE = new THREE.Vector3(0, 1, 0);
  // côté caméra, à plat
  const versCamera = new THREE.Vector3(0.43, 0, 0.9);
  if (camera) {
    camera.updateMatrixWorld(true);
    versCamera.set(0, 0, 1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  }
  versCamera.setY(0).normalize();
  const lateral = new THREE.Vector3().crossVectors(HAUT_MONDE, versCamera).normalize(); // gauche-droite à l'écran
  // centre de la basket et son avant (vers la caméra)
  const centreBasket = new THREE.Vector3();
  let avant = 0.8;
  if (pointsSemelle.length) {
    pointsSemelle.forEach((p) => centreBasket.add(p));
    centreBasket.divideScalar(pointsSemelle.length);
    avant = Math.max(...pointsSemelle.map((p) => p.clone().sub(centreBasket).dot(versCamera)));
  } else centreBasket.copy(A);
  const centreVol = centreBasket.clone().setY(A.y + R.hauteurBoucle).addScaledVector(versCamera, avant + R.devant);
  // point d'arrivée de l'envol (fin du clip "Ouverture", en coordonnées monde)
  objet.updateMatrixWorld(true);
  const pointEnvol = decalage.localToWorld(new THREE.Vector3(2.1 + D, 2.1 * R.hauteurVol, 0.2));
  function trajet(t, cible) {
    const th = (t / R.dureeBoucle) * Math.PI * 2;
    return cible
      .copy(centreVol)
      .addScaledVector(lateral, R.largeurBoucle * Math.sin(th) + 0.03 * Math.sin(th * 7.3))
      .addScaledVector(versCamera, R.profondeurBoucle * Math.sin(2 * th))
      .addScaledVector(HAUT_MONDE, R.montee * Math.sin(2 * th + 0.8) + 0.025 * Math.sin(th * 11));
  }
  // axe « avant » de la mouche dans son propre repère, déduit du huit d'origine
  const avantMouche = new THREE.Vector3(0, 0, -1);
  {
    const vc = vol.getClip();
    const pp = vc.tracks.find((t) => t.name === "Mouche_Vol.position");
    const pq = vc.tracks.find((t) => t.name === "Mouche_Vol.quaternion");
    if (pp && pq) {
      const ip = pp.createInterpolant(), iq = pq.createInterpolant();
      const somme = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion();
      for (let t = 0.2; t < vc.duration - 0.2; t += 0.1) {
        a.fromArray(ip.evaluate(t - 0.05));
        b.fromArray(ip.evaluate(t + 0.05));
        q.fromArray(iq.evaluate(t)).invert();
        somme.add(b.sub(a).normalize().applyQuaternion(q));
      }
      if (somme.lengthSq() > 1e-6) avantMouche.copy(somme.setY(0).normalize());
    }
  }
  const baseLocale = new THREE.Matrix4().makeBasis(
    avantMouche,
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3().crossVectors(avantMouche, new THREE.Vector3(0, 1, 0)),
  );
  const baseLocaleT = baseLocale.clone().transpose();
  let tempsVol = 0, poidsVol = 0, cap = 0;
  const posMonde = new THREE.Vector3(), posLocale = new THREE.Vector3(), prec = new THREE.Vector3();
  const vitesse = new THREE.Vector3(), qVoulue = new THREE.Quaternion(), mDes = new THREE.Matrix4();
  const qDecalage = new THREE.Quaternion();
  let precPret = false;
  // passe par-dessus les obstacles : près d'un de leurs sommets (positions animées),
  // le point est monté pour rester à ecartObstacle ; la montée commence en douceur
  // un peu avant (approcheObstacle), sans saut
  const sommet = new THREE.Vector3();
  function eviterObstacles(p) {
    const r = R.ecartObstacle, rLoin = r + R.approcheObstacle;
    let monte = 0;
    for (const o of obstacles) {
      if (!o.visible) continue;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 4) {
        o.getVertexPosition(i, sommet).applyMatrix4(o.matrixWorld);
        const h = Math.hypot(sommet.x - p.x, sommet.z - p.z);
        if (h >= rLoin) continue;
        const besoin = sommet.y + Math.sqrt(Math.max(0, r * r - h * h)) - p.y;
        if (besoin <= 0) continue;
        const poids = 1 - lisser(r, rLoin, h); // 1 tout près, 0 au bord de l'approche
        monte = Math.max(monte, besoin * poids);
      }
    }
    p.y += monte;
  }
  function piloterVol(dt) {
    if (!noeudVol) return;
    if (etat === "vol") {
      tempsVol += dt;
      poidsVol = 1;
    } else poidsVol = Math.max(0, poidsVol - dt / 1.2); // retour en douceur vers le clip de fermeture
    if (poidsVol <= 0) {
      precPret = false;
      return;
    }
    if (!precPret) qVoulue.copy(noeudVol.quaternion); // part de la pose actuelle
    // de l'envol jusqu'aux boucles devant la basket
    const arrivee = lisser(0, R.dureeArrivee, tempsVol);
    trajet(tempsVol, posMonde);
    posMonde.lerpVectors(pointEnvol, posMonde, arrivee);
    eviterObstacles(posMonde);
    posLocale.copy(posMonde);
    decalage.worldToLocal(posLocale);
    // orientation : nez dans le sens du vol, penchée dans les virages
    if (precPret && dt > 0) {
      vitesse.subVectors(posLocale, prec).divideScalar(dt);
      if (vitesse.lengthSq() > 1e-6) {
        const f = vitesse.clone();
        f.y *= 0.4;
        f.normalize();
        const nouveauCap = Math.atan2(f.x, f.z);
        let dCap = nouveauCap - cap;
        dCap = Math.atan2(Math.sin(dCap), Math.cos(dCap));
        cap = nouveauCap;
        const roulis = THREE.MathUtils.clamp(-dCap / Math.max(dt, 1e-3) * 0.12, -0.6, 0.6);
        const u = new THREE.Vector3(0, 1, 0).applyAxisAngle(f, roulis);
        const cote = new THREE.Vector3().crossVectors(f, u).normalize();
        u.crossVectors(cote, f).normalize();
        mDes.makeBasis(f, u, cote).multiply(baseLocaleT);
        const q = new THREE.Quaternion().setFromRotationMatrix(mDes);
        qVoulue.slerp(q, Math.min(1, dt * 6));
      }
    }
    prec.copy(posLocale);
    precPret = true;
    // mélange avec ce que joue le clip (fermeture : retour progressif)
    noeudMouche.position.lerp(posLocale, poidsVol);
    noeudVol.position.multiplyScalar(1 - poidsVol);
    noeudVol.quaternion.slerp(qVoulue, poidsVol);
  }

  // ---------- pattes : animées dans le shader (pas d'os de pattes dans le modèle) ----------
  const unifPattes = {
    uPattesTemps: { value: 0 },
    uPattesAmp: { value: 0 },
    uPattesFreq: { value: R.pattesSol[1] },
    uPattesPli: { value: R.pliPattes[0] },
  };
  let corps = null;
  noeudMouche.traverse((o) => {
    if (o.isMesh && (!corps || o.geometry.attributes.position.count > corps.geometry.attributes.position.count)) corps = o;
  });
  // matières déjà équipées : on retient l'objet lui-même (polirMateriaux copie userData,
  // mais pas onBeforeCompile : un simple drapeau empêcherait de réinstaller)
  const equipees = new WeakSet();
  function installerPattes() {
    if (!corps) return;
    const mat = corps.material;
    if (equipees.has(mat)) return;
    equipees.add(mat);
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, unifPattes);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uPattesTemps, uPattesAmp, uPattesFreq, uPattesPli;",
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          {
            // les sommets hors du corps (ellipsoïde) sont les pattes : elles pivotent autour du corps
            vec3 c = transformed - vec3(0.0, 0.0, -0.1);
            float d = length(c / vec3(0.3, 0.25, 0.6));
            float w = smoothstep(1.1, 1.7, d);
            if (w > 0.0) {
              // pli vers l'intérieur : le bout de la patte revient sous le corps,
              // de plus en plus vers la pointe (l'articulation reste en place)
              float le = clamp((d - 1.1) / 0.9, 0.0, 1.0);
              c.xz *= 1.0 - uPattesPli * 0.45 * le * le;
              float az = atan(c.z, c.x);
              float ph = uPattesTemps + az * 3.0; // uPattesTemps : phase cumulée (radians)
              float ang = uPattesAmp * w * sin(ph);
              float co = cos(ang), si = sin(ang);
              c.xz = mat2(co, -si, si, co) * c.xz;
              c.y += uPattesAmp * 0.12 * w * (0.5 + 0.5 * cos(ph)); // levée douce, sans à-coup
              transformed = c + vec3(0.0, 0.0, -0.1);
            }
          }`,
        );
    };
    mat.customProgramCacheKey = () => "mouche_pattes";
    mat.needsUpdate = true;
  }
  installerPattes();
  function piloterPattes(dt) {
    // phase cumulée : changer de vitesse ne fait pas sauter les pattes
    unifPattes.uPattesTemps.value = (unifPattes.uPattesTemps.value + dt * unifPattes.uPattesFreq.value) % (Math.PI * 200);
    let cible = [0, 10];
    if (etat === "ouverture") cible = ouverture.time < 1.05 ? R.pattesSol : R.pattesVol;
    else if (etat === "vol") cible = R.pattesVol;
    else if (etat === "fermeture") cible = fermeture.time < R.dureeAtterrissage - 0.05 ? R.pattesVol : R.pattesSol;
    const k = Math.min(1, dt * 2.5); // changements d'allure progressifs
    unifPattes.uPattesAmp.value += (cible[0] - unifPattes.uPattesAmp.value) * k;
    unifPattes.uPattesFreq.value += (cible[1] - unifPattes.uPattesFreq.value) * k;
    const pli = cible === R.pattesVol ? R.pliPattes[1] : R.pliPattes[0];
    unifPattes.uPattesPli.value += (pli - unifPattes.uPattesPli.value) * k;
  }

  // la pose du vol démarre où l'ouverture s'arrête (le huit est déformé pareil)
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

  // ---- jus : apparaît à l'écrasement, coule de sous la basket, s'efface au bout d'un moment
  const JUS_ATTENTE = R.attenteJus;
  const JUS_FONDU = 1.5;
  const jusMeshes = [];
  objet.traverse((o) => {
    if (o.isMesh && o.name.startsWith("Jus_")) jusMeshes.push(o);
  });
  let jusOpacite = 0,
    jusCible = 0,
    jusVitesse = 1,
    jusAttente = -1;
  function appliquerJus() {
    for (const o of jusMeshes) {
      for (const mat of [o.material].flat()) {
        if (!mat.userData.jusPret) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.userData.jusPret = true;
          mat.needsUpdate = true;
        }
        mat.opacity = jusOpacite;
      }
      o.visible = jusOpacite > 0.001;
      o.castShadow = false;
    }
  }
  // flaques : posées sur la peau au bord du talon, elles s'étalent depuis dessous
  const normaleSol = sol ? sol.normale.clone() : new THREE.Vector3(0, 1, 0);
  const matJus = [jusMeshes[0]?.material].flat()[0];
  // côté de la semelle tourné vers la caméra
  const lateralSemelle = new THREE.Vector3(-E.z, 0, E.x);
  if (lateralSemelle.dot(versCamera) < 0) lateralSemelle.negate();
  const flaques = R.flaques.map(([le, rayon], i) => {
    const mat = matJus ? matJus.clone() : new THREE.MeshStandardMaterial({ color: 0x9ab526 });
    const m = new THREE.Mesh(geometrieFlaque(i + 1), mat);
    m.name = `Jus_flaque_talon_${i}`;
    const dir = lateralSemelle.clone();
    const origine = A.clone().addScaledVector(E, le); // point sous la semelle d'où elle part
    // bord latéral de la semelle à cet endroit : la flaque déborde par là
    let bord = 0;
    const cote = new THREE.Vector3().crossVectors(dir, normaleSol).normalize();
    for (const p of pointsDessous) {
      const d = p.clone().sub(origine).setY(0);
      if (Math.abs(d.dot(cote)) < 0.1) bord = Math.max(bord, d.dot(dir));
    }
    const axe = new THREE.Vector3().crossVectors(normaleSol, cote);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axe, normaleSol, cote));
    // elle part de sous le talon et sort par le bord en s'allongeant vers l'extérieur
    m.position.copy(origine).addScaledVector(normaleSol, 0.003);
    m.userData = { rayon, bord, dir, origine };
    m.scale.set(1e-4, 1, 1e-4);
    m.renderOrder = 2;
    objet.parent.add(m);
    jusMeshes.push(m);
    return m;
  });
  let tempsFlaque = -1; // < 0 : pas en train de s'étaler
  function piloterFlaques(dt) {
    if (etat === "fermeture" && tempsFlaque < 0 && fermeture.time >= instantEcrasement + 0.1) tempsFlaque = 0;
    if (tempsFlaque >= 0) {
      tempsFlaque += dt;
      flaques.forEach((m, i) => {
        // s'étale doucement, en ralentissant ; la 2e part un peu après
        const t = Math.max(0, tempsFlaque - i * 0.4) / R.dureeFlaque;
        // visqueux : part vite puis freine fort, avec un léger rebond du bord
        const tt = Math.min(1, t);
        const k = 1 - (1 - tt) ** 3 + 0.04 * Math.sin(tt * Math.PI) * (1 - tt);
        const { rayon, bord, dir, origine } = m.userData;
        const r = Math.max(1e-4, rayon * k);
        // allongée dans le sens de l'écoulement, et son centre glisse vers l'extérieur :
        // on la voit sortir de sous la semelle
        // large le long du bord de la semelle, peu profonde vers l'extérieur
        m.scale.set(r * R.formeFlaque[0], 1, r * R.formeFlaque[1]);
        // surtout sous la semelle, elle ne déborde qu'un peu au-delà du bord
        m.position.copy(origine).addScaledVector(normaleSol, 0.003).addScaledVector(dir, bord * 0.3 + r * 0.35);
      });
    } else if (jusOpacite <= 0.001) flaques.forEach((m) => m.scale.set(1e-4, 1, 1e-4));
  }
  appliquerJus();
  // écrasée, la mouche est cachée (à plat, ses ailes dépasseraient du talon)
  noeudMouche.visible = false;

  mixer.addEventListener("finished", (e) => {
    if (e.action === ouverture && etat === "ouverture") {
      jouer(vol, 0);
      etat = "vol";
    } else if (e.action === fermeture && etat === "fermeture") {
      etat = "ferme";
      jusAttente = JUS_ATTENTE;
    }
  });

  let ecrasee = false; // l'écrasement de cette fermeture a déjà été signalé
  const apiMouche = {
    objet,
    instantEcrasement,
    /** appelé quand le talon écrase la mouche */
    surEcrasement: null,
    /** la mouche est en l'air (mêmes instants que les pattes qui pédalent) */
    get enVol() {
      if (etat === "ouverture") return ouverture.time >= 1.05;
      if (etat === "fermeture") return fermeture.time < R.dureeAtterrissage - 0.05;
      return etat === "vol";
    },
    activer() {
      if (etat === "ouverture" || etat === "vol") return;
      jouer(ouverture, etat === "ferme" ? 0 : 0.3);
      etat = "ouverture";
      noeudMouche.visible = true;
      tempsVol = 0;
      tempsFlaque = -1;
      jusAttente = -1;
      jusCible = 0;
      jusVitesse = 1 / 0.6;
    },
    desactiver() {
      if (etat === "fermeture" || etat === "ferme") return;
      jouer(fermeture, 0.3);
      etat = "fermeture";
      ecrasee = false;
      jusAttente = -1;
      jusOpacite = jusCible = 1;
      appliquerJus();
    },
    finaliserMateriaux() {
      installerPattes(); // la matière a pu être remplacée par polirMateriaux
      // flaques : jus épais et gluant, très brillant
      for (const f of flaques)
        for (const mat of [f.material].flat()) {
          Object.assign(mat, {
            roughness: 0.08,
            metalness: 0,
            clearcoat: 1,
            clearcoatRoughness: 0.03,
            envMapIntensity: 1.5,
          });
          mat.color?.multiplyScalar(0.85); // un peu plus foncé : plus épais
          mat.needsUpdate = true;
        }
      if (plaie) {
        plaie.castShadow = false;
        plaie.receiveShadow = true;
        plaie.renderOrder = 1;
        for (const mat of [plaie.material].flat()) {
          // relief et vernis modérés (sinon l'entaille paraît creusée dans la peau)
          mat.normalScale?.set(R.reliefPlaie, R.reliefPlaie);
          if ("specularIntensity" in mat) mat.specularIntensity = R.refletPlaie;
          if (R.brillancePlaie != null && "clearcoat" in mat) {
            mat.clearcoat = R.brillancePlaie;
            mat.clearcoatRoughness = 0.3;
          }
          mat.transparent = true;
          mat.depthWrite = false;
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -4;
          mat.polygonOffsetUnits = -4;
          mat.needsUpdate = true;
        }
      }
      appliquerJus();
    },
    update(dt) {
      mixer.update(dt);
      piloterVol(dt);
      piloterPattes(dt);
      piloterFlaques(dt);
      if (etat === "fermeture" && fermeture.time > instantEcrasement + 0.15) noeudMouche.visible = false;
      if (etat === "fermeture" && !ecrasee && fermeture.time >= instantEcrasement) {
        ecrasee = true;
        apiMouche.surEcrasement?.();
      }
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
          jusOpacite < jusCible ? Math.min(jusCible, jusOpacite + pas) : Math.max(jusCible, jusOpacite - pas);
        appliquerJus();
      }
    },
  };
  return apiMouche;
}

/**
 * Une flaque de jus : disque irrégulier de rayon 1 (mis à l'échelle en direct),
 * très plat, bombé au milieu et arrondi sur le bord (reflets du jus).
 */
function geometrieFlaque(graine) {
  const ANNEAUX = 12, SECTEURS = 56;
  // contour irrégulier : quelques ondulations de fréquences différentes
  const ph = [1.3, 2.7, 4.1, 0.6].map((p) => p * graine);
  const bord = (a) =>
    1 + 0.13 * Math.sin(a * 2 + ph[0]) + 0.08 * Math.sin(a * 3 + ph[1]) + 0.05 * Math.sin(a * 5 + ph[2]) + 0.03 * Math.sin(a * 9 + ph[3]);
  const pos = [0, 0.011, 0], index = [];
  for (let i = 1; i <= ANNEAUX; i++) {
    const rho = i / ANNEAUX;
    // épaisse et visqueuse : dessus plat, bourrelet arrondi au bord
    const h =
      0.011 * Math.pow(Math.max(0, 1 - rho ** 6), 0.5) +
      0.004 * Math.exp(-(((rho - 0.82) / 0.1) ** 2)) -
      (i === ANNEAUX ? 0.003 : 0);
    for (let a = 0; a < SECTEURS; a++) {
      const ang = (a / SECTEURS) * Math.PI * 2;
      const r = rho * bord(ang);
      pos.push(Math.cos(ang) * r, h, Math.sin(ang) * r);
    }
  }
  for (let a = 0; a < SECTEURS; a++) index.push(0, 1 + ((a + 1) % SECTEURS), 1 + a);
  for (let i = 0; i < ANNEAUX - 1; i++)
    for (let a = 0; a < SECTEURS; a++) {
      const a2 = (a + 1) % SECTEURS;
      const p = 1 + i * SECTEURS + a, q = 1 + i * SECTEURS + a2;
      index.push(p, q, p + SECTEURS, q, q + SECTEURS, p + SECTEURS);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
