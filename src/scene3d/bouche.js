// Bouche d'ado avec appareil dentaire, incrustée dans la plateforme de peau.
// bouche_crachat.glb : exporté de Blender (bouche_crachat.blend) puis compressé
// (gltf-transform meshopt -> il faut setMeshoptDecoder sur le GLTFLoader), un clip "crachat"
// (moue -> crachat -> flaque -> retour au repos, 84 images à 24 i/s).
//
// Au chargement :
//   - la bouche est posée sur la peau (hauteur trouvée par lancer de rayon)
//   - le bord du patch épouse le relief de la plateforme
//   - un trou est découpé dans le dessus de la plateforme (sinon la bouche est cachée dedans)
//   - les poils de la plateforme sous le patch sont retirés
//   - la peau de la bouche reprend la matière de la plateforme (mêmes textures) x ses couleurs,
//     avec les UV de la plateforme à cet endroit : la texture continue sans raccord
//   - la flaque de crachat est recalée sur la surface de la plateforme
import * as THREE from "three";

// ------------------------------- réglages ------------------------------------
// Coordonnées Blender (Z en haut), comme CAMERA dans Scene3D.js
export const REGLAGES_BOUCHE = {
  positionBlender: [1.5, -1.5], // x, y sur la plateforme ; la hauteur est trouvée toute seule
  echelle: 0.6, // à l'échelle 1 le patch fait 2,6 x 2,3 unités
  rotationDeg: 55, // rotation autour de la verticale (0 : lèvre du haut côté fond de scène)
  enfoncement: 0.01, // enfonce un peu le bord dans la peau pour cacher la jointure
  vitesse: 1, // vitesse de l'animation
};

// Zones dans le repère du module, à l'échelle 1 (unités Blender, X largeur, Y vers la lèvre du haut)
const TROU = { rx: 0.9, ry: 0.68 }; // découpe dans le dessus de la plateforme
const EMPREINTE = { rx: 1.36, ry: 1.2 }; // poils de la plateforme retirés
const FRAME_FLAQUE = 70; // image où la flaque est posée au sol
const FRAME_RESIDU = 74; // l'animation s'arrête ici : la flaque (résidu) reste au sol
const COULEUR_SALIVE = "#cfdc44"; // yellow-green saliva residue
const COULEUR_DENTS = "#e9e2d4"; // slightly off-white (not yellow)
const FPS = 24;

// contour extérieur du patch (même formule que dans Blender)
function rayonExterieur(th) {
  const rx = 1.3,
    ry = 1.15;
  const r = 1 / Math.sqrt((Math.cos(th) / rx) ** 2 + (Math.sin(th) / ry) ** 2);
  return r * (1 + 0.035 * Math.sin(3 * th + 1) + 0.025 * Math.sin(5 * th + 2));
}
// le GLB est compressé (meshopt + quantification) : avant de modifier un
// attribut, on le repasse en flottants
function enFlottants(geometrie, nom) {
  const a = geometrie.getAttribute(nom);
  if (
    !a ||
    (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute)
  )
    return a;
  const n = a.itemSize;
  const f = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) {
    const v = [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)];
    for (let k = 0; k < n; k++) f[i * n + k] = v[k];
  }
  const b = new THREE.BufferAttribute(f, n);
  geometrie.setAttribute(nom, b);
  return b;
}
const lisse = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * @param {object} gltf        résultat du GLTFLoader pour bouche_crachat.glb (déjà ajouté à la scène)
 * @param {object} plateforme  résultat du GLTFLoader pour plateforme_web.glb
 * @returns contrôleur { objet, activer, desactiver, update }
 */
export function creerBouche(gltf, plateforme, reglages = REGLAGES_BOUCHE) {
  const racine = gltf.scene;
  let peau = null,
    poils = null;
  plateforme.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name.includes("poils")) poils = o;
    else peau = o;
  });
  const peauBouche = racine.getObjectByName("Bouche_peau");
  const poilsBouche = racine.getObjectByName("Bouche_poils");

  // ---- placement --------------------------------------------------------------
  plateforme.scene.updateMatrixWorld(true);
  const rayon = new THREE.Raycaster();
  const bas = new THREE.Vector3(0, -1, 0);
  const origine = new THREE.Vector3();
  let dernierUV = null; // UV de la plateforme au dernier point touché
  const hauteurPeau = (x, z) => {
    dernierUV = null;
    if (!peau) return null;
    rayon.set(origine.set(x, 50, z), bas);
    const touche = rayon.intersectObject(peau, false)[0];
    if (touche?.uv) dernierUV = touche.uv.clone();
    return touche ? touche.point.y : null;
  };
  const s = reglages.echelle;
  const [bx, by] = reglages.positionBlender;
  const X = bx,
    Z = -by; // Blender -> Three.js
  const h0 = hauteurPeau(X, Z) ?? 0;
  racine.position.set(X, h0 - reglages.enfoncement, Z);
  racine.rotation.set(0, THREE.MathUtils.degToRad(reglages.rotationDeg), 0);
  racine.scale.setScalar(s);
  racine.updateMatrixWorld(true);

  // repère du module (Three.js, Y en haut) -> coordonnées "Blender" du module
  const versModule = (v) => ({ bx: v.x, by: -v.z, bz: v.y });

  // ---- 1. le bord épouse le relief (grille de hauteurs, AVANT de percer) ------
  const N = 36,
    ex = 1.45,
    ey = 1.3;
  const grille = new Float32Array((N + 1) * (N + 1));
  const grilleUV = new Float32Array((N + 1) * (N + 1) * 2);
  const grilleOK = new Uint8Array((N + 1) * (N + 1)); // 1 = UV de plateforme trouvé
  const p = new THREE.Vector3();
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const mx = -ex + (2 * ex * i) / N,
        my = -ey + (2 * ey * j) / N;
      racine.localToWorld(p.set(mx, 0, -my));
      const h = hauteurPeau(p.x, p.z);
      const n = j * (N + 1) + i;
      grille[n] = h === null ? 0 : (h - h0) / s;
      if (dernierUV) {
        grilleUV[2 * n] = dernierUV.x;
        grilleUV[2 * n + 1] = dernierUV.y;
        grilleOK[n] = 1;
      }
    }
  const ecart = (mx, my) => {
    const fi = Math.min(N - 1e-4, Math.max(0, ((mx + ex) / (2 * ex)) * N));
    const fj = Math.min(N - 1e-4, Math.max(0, ((my + ey) / (2 * ey)) * N));
    const i = Math.floor(fi),
      j = Math.floor(fj),
      u = fi - i,
      w = fj - j;
    const g = (a, b) => grille[b * (N + 1) + a];
    return (
      (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - w) +
      (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * w
    );
  };
  // UV de la plateforme sous un point du module (bilinéaire ; au plus proche
  // si la cellule chevauche une couture d'UV ou le bord de la plateforme)
  const uvSous = (mx, my, sortie) => {
    const fi = Math.min(N - 1e-4, Math.max(0, ((mx + ex) / (2 * ex)) * N));
    const fj = Math.min(N - 1e-4, Math.max(0, ((my + ey) / (2 * ey)) * N));
    const i = Math.floor(fi),
      j = Math.floor(fj),
      u = fi - i,
      w = fj - j;
    const coins = [
      [i, j, (1 - u) * (1 - w)],
      [i + 1, j, u * (1 - w)],
      [i, j + 1, (1 - u) * w],
      [i + 1, j + 1, u * w],
    ].map(([a, b, poids]) => ({ n: b * (N + 1) + a, poids }));
    const valides = coins.filter((c) => grilleOK[c.n]);
    if (!valides.length) return false;
    let uMin = Infinity,
      uMax = -Infinity,
      vMin = Infinity,
      vMax = -Infinity;
    for (const { n } of valides) {
      uMin = Math.min(uMin, grilleUV[2 * n]);
      uMax = Math.max(uMax, grilleUV[2 * n]);
      vMin = Math.min(vMin, grilleUV[2 * n + 1]);
      vMax = Math.max(vMax, grilleUV[2 * n + 1]);
    }
    if (valides.length < 4 || uMax - uMin > 0.03 || vMax - vMin > 0.03) {
      const proche = valides.reduce((a, b) => (b.poids > a.poids ? b : a));
      sortie.set(grilleUV[2 * proche.n], grilleUV[2 * proche.n + 1]);
      return true;
    }
    let su = 0,
      sv = 0;
    for (const { n, poids } of coins) {
      su += grilleUV[2 * n] * poids;
      sv += grilleUV[2 * n + 1] * poids;
    }
    sortie.set(su, sv);
    return true;
  };

  const epouser = (maillage, reprendreUV = false) => {
    if (!maillage) return;
    // les morph targets glTF sont relatifs : décaler la position de base suffit
    const versRacine = racine.matrixWorld
      .clone()
      .invert()
      .multiply(maillage.matrixWorld);
    const retour = versRacine.clone().invert();
    const pos = enFlottants(maillage.geometry, "position");
    enFlottants(maillage.geometry, "normal");
    const uvs = reprendreUV ? enFlottants(maillage.geometry, "uv") : null;
    const uv = new THREE.Vector2();
    for (let k = 0; k < pos.count; k++) {
      p.fromBufferAttribute(pos, k).applyMatrix4(versRacine);
      const { bx: mx, by: my } = versModule(p);
      if (uvs && uvSous(mx, my, uv)) uvs.setXY(k, uv.x, uv.y);
      const rn = Math.hypot(mx, my) / rayonExterieur(Math.atan2(my, mx));
      const poids = lisse(0.35, 0.95, rn);
      if (poids <= 0) continue;
      p.y += ecart(mx, my) * poids;
      p.applyMatrix4(retour);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
    if (uvs) uvs.needsUpdate = true;
    maillage.geometry.computeVertexNormals();
    maillage.geometry.computeBoundingSphere();
    maillage.geometry.computeBoundingBox();
  };
  racine.updateMatrixWorld(true);
  epouser(peauBouche, true);
  epouser(poilsBouche); // (le modèle actuel n'a plus de poils : ignoré)

  // ---- 2. trou dans la plateforme + poils retirés ----------------------------
  const filtrer = (maillage, garder) => {
    if (!maillage) return;
    const versRacine = racine.matrixWorld
      .clone()
      .invert()
      .multiply(maillage.matrixWorld);
    const g = maillage.geometry;
    const pp = g.attributes.position;
    const index = g.index ? g.index.array : [...Array(pp.count).keys()];
    const garde = [];
    const c = new THREE.Vector3(),
      v = new THREE.Vector3();
    for (let i = 0; i < index.length; i += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++)
        c.add(v.fromBufferAttribute(pp, index[i + k]));
      c.multiplyScalar(1 / 3).applyMatrix4(versRacine);
      if (garder(versModule(c)))
        garde.push(index[i], index[i + 1], index[i + 2]);
    }
    g.setIndex(garde);
  };
  const dans = (e, m) => (m.bx / e.rx) ** 2 + (m.by / e.ry) ** 2 < 1;
  // seulement le dessus de la plateforme (le fond reste fermé)
  filtrer(peau, (m) => !(dans(TROU, m) && m.bz > -0.6));
  filtrer(poils, (m) => !dans(EMPREINTE, m));

  // ---- 3. matières : la peau de la plateforme x les couleurs de la bouche ------
  if (peau && peauBouche) {
    const matiere = peau.material.clone(); // partage les mêmes textures
    matiere.vertexColors = true;
    peauBouche.material.dispose();
    peauBouche.material = matiere;
  }
  if (poils && poilsBouche) {
    poilsBouche.material.dispose();
    poilsBouche.material = poils.material;
  }

  // ---- 4. animation -----------------------------------------------------------
  const melangeur = new THREE.AnimationMixer(racine);
  const clip =
    gltf.animations.find((a) => a.name === "crachat") ?? gltf.animations[0];
  const action = melangeur.clipAction(clip);
  action.clampWhenFinished = true;

  // la flaque retombe à la hauteur du sol du module : on la recale sur la plateforme
  const flaque = racine.getObjectByName("Crachat_flaque");
  if (flaque && clip) {
    action.play();
    action.time = FRAME_FLAQUE / FPS;
    melangeur.update(0);
    racine.updateMatrixWorld(true);
    const wp = flaque.getWorldPosition(new THREE.Vector3());
    const h = hauteurPeau(wp.x, wp.z);
    if (h !== null) {
      const recalage = new THREE.Group();
      recalage.name = "Crachat_flaque_recalage";
      flaque.parent.add(recalage);
      recalage.add(flaque);
      recalage.position.y = (h - wp.y + 0.003) / s;
    }
    action.time = 0; // retour au repos (crachat invisible)
    melangeur.update(0);
    action.stop();
  }

  // ---- 5. salive jaunâtre ------------------------------------------------------
  racine.traverse((o) => {
    if (o.isMesh && o.material?.name === "Salive") o.material.color.set(COULEUR_SALIVE);
    if (o.isMesh && o.material?.name === "Dents") o.material.color.set(COULEUR_DENTS);
  });

  // ---- 6. moment et endroit où le glaviot sort (départ du crachat puissant) ----
  // lu dans l'animation : suit la bouche si on la déplace
  const glaviot = racine.getObjectByName("Crachat_glaviot");
  let tempsSortie = 20 / FPS;
  const sortieLocale = new THREE.Vector3(0, 0.3, 0);
  if (glaviot && clip) {
    // le glaviot attend dans la bouche : la sortie = la 1re image où il s'éloigne
    // nettement de sa position de départ
    const debut = new THREE.Vector3(), pos = new THREE.Vector3(), avant = new THREE.Vector3();
    action.play();
    action.time = 0;
    melangeur.update(0);
    racine.updateMatrixWorld(true);
    glaviot.getWorldPosition(debut);
    avant.copy(debut);
    for (let f = 1; f <= Math.round(clip.duration * FPS); f++) {
      action.time = f / FPS;
      melangeur.update(0);
      racine.updateMatrixWorld(true);
      glaviot.getWorldPosition(pos);
      if (pos.distanceTo(debut) > 0.08 * s) {
        tempsSortie = f / FPS;
        racine.worldToLocal(sortieLocale.copy(avant)); // dernier point encore aux lèvres
        break;
      }
      avant.copy(pos);
    }
    action.time = 0;
    melangeur.update(0);
    action.stop();
  }

  let etat = "repos"; // repos | crache | residu | fin
  let tempsAvant = 0;
  const controleur = {
    objet: racine,
    /** appelé quand le glaviot sort : (point de départ, en coordonnées monde) => {} */
    surCrachat: null,
    /** crache une fois ; la flaque (résidu) reste au sol */
    activer() {
      if (etat === "crache" || etat === "residu") return;
      action.setLoop(THREE.LoopOnce, 1);
      action.reset();
      action.paused = false;
      action.play();
      etat = "crache";
      tempsAvant = 0;
    },
    /** termine l'animation : la flaque disparaît, la bouche revient au repos */
    desactiver() {
      if (etat === "crache" || etat === "residu") {
        etat = "fin";
        action.paused = false;
      }
    },
    update(dt) {
      melangeur.update(dt * reglages.vitesse);
      const t = action.time;
      if (etat !== "repos" && tempsAvant < tempsSortie && t >= tempsSortie)
        controleur.surCrachat?.(racine.localToWorld(sortieLocale.clone()));
      if (etat === "crache" && t >= FRAME_RESIDU / FPS) {
        action.paused = true;
        etat = "residu";
      }
      tempsAvant = t;
    },
  };
  return controleur;
}
