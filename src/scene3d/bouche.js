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
import { REGLAGES_GLAIRE } from "./crachatEcran.js";

// ------------------------------- réglages ------------------------------------
// Coordonnées Blender (Z en haut), comme CAMERA dans Scene3D.js
export const REGLAGES_BOUCHE = {
  positionBlender: [1.5, -1.5], // x, y sur la plateforme ; la hauteur est trouvée toute seule
  echelle: 0.6, // à l'échelle 1 le patch fait 2,6 x 2,3 unités
  rotationDeg: 55, // rotation autour de la verticale (0 : lèvre du haut côté fond de scène)
  enfoncement: 0.01, // enfonce un peu le bord dans la peau pour cacher la jointure
  vitesse: 1, // vitesse de l'animation
  recracher: 10, // s : tant que le bouton est actif, la bouche recrache toutes les 10 s
};

// toux entre deux crachats (pas de glaire) : quintes de 2 ou 3 coups de toux
const TOUX = {
  coups: [2, 3], // coups par quinte
  ecartCoups: [0.3, 0.42], // s entre deux coups d'une quinte
  pause: [1.3, 2.6], // s entre deux quintes
  force: [0.55, 0.95], // ouverture de la bouche (1 = comme au crachat)
};

// cri (la fourchette de la Barbie se plante) : la bouche s'ouvre d'un coup, tient, se referme
export const CRI = {
  delaiSon: 0.2, // s après la fourchette : le cri (son)
  delaiMouvement: 0.3, // s après la fourchette : la bouche s'ouvre
  // pose du cri (pas celle du crachat, dont les lèvres en « O » cachent les dents) :
  // shape key « Machoire_ouverte » + rotation de la mâchoire : les dents se séparent
  levresRepos: 0.3, // bouton rouge pas enfoncé : micro mouvement
  machoireReposDeg: 3,
  levresActive: 0.7, // bouche active : bouche plus ouverte, dents légèrement séparées
  machoireActiveDeg: 7,
  // ouverture fluide : accélère puis ralentit en arrivant (pas d'à-coup au départ)
  montee: 0.2, // s pour s'ouvrir
  tenue: 0.22, // s grande ouverte (le son scream dure 0,7 s)
  descente: 0.35, // s pour se refermer (en douceur)
  duree: 0.8, // s : pas de toux pendant le cri (ni juste après)
  remplaceToux: 0.7, // s : une toux partie il y a moins que ça (durée du son de toux) est coupée par le cri
};

// Zones dans le repère du module, à l'échelle 1 (unités Blender, X largeur, Y vers la lèvre du haut)
const TROU = { rx: 0.9, ry: 0.68 }; // découpe dans le dessus de la plateforme
const EMPREINTE = { rx: 1.36, ry: 1.2 }; // poils de la plateforme retirés
const FRAME_FLAQUE = 70; // image où la flaque est posée au sol
const FRAME_RESIDU = 74; // l'animation s'arrête ici : la flaque (résidu) reste au sol
// salive / petit crachat (glaviot, gouttes, flaque) : exactement comme la boule du gros
// crachat en vol (crachatEcran.js : couleurBoule, lueurBoule, forceLueurBoule, opaciteBoule)
// gouttes agrandies pour qu'on les voie
const REGLAGES_RESIDU = {
  tailleGouttes: 2.2, // les gouttes du modèle sont minuscules
  ralenti: 0.25, // la flaque se résorbe lentement (vitesse de la fin du clip)
};
const FRAME_TOUX = 37; // image du crachat où la bouche est le plus ouverte (pose de la toux)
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
    if (o.isMesh && o.material?.name === "Salive") {
      const m = o.material;
      // même rendu que la boule du crachat en vol (crachatEcran.js)
      m.color.set(REGLAGES_GLAIRE.couleurBoule);
      m.emissive?.set(REGLAGES_GLAIRE.lueurBoule);
      m.emissiveIntensity = REGLAGES_GLAIRE.forceLueurBoule;
      m.roughness = 0.12;
      if ("clearcoat" in m) { m.clearcoat = 1; m.clearcoatRoughness = 0.05; }
      m.metalness = 0;
      m.transparent = true;
      m.opacity = REGLAGES_GLAIRE.opaciteBoule;
      m.depthWrite = false;
    }
    // gouttes du crachat : agrandies (le maillage, pas le nœud animé)
    if (o.isMesh && /^Crachat_goutte_\d+_1$/.test(o.name)) o.scale.multiplyScalar(REGLAGES_RESIDU.tailleGouttes);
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

  // ---- 7. pose de la toux : la bouche ouverte du crachat (mâchoire + lèvres en O) ----
  const machoire = racine.getObjectByName("Machoire");
  const morphs = peauBouche?.morphTargetInfluences;
  let poseToux = null;
  if (clip && morphs && machoire) {
    action.play();
    action.time = FRAME_TOUX / FPS;
    melangeur.update(0);
    poseToux = { morphs: [...morphs], machoire: machoire.quaternion.clone() };
    action.time = 0;
    melangeur.update(0);
    action.stop();
  }
  // cri : shape key de la bouche ouverte, et axe d'ouverture de la mâchoire (son X local)
  const iOuverte = peauBouche?.morphTargetDictionary?.Machoire_ouverte ?? 0;
  const AXE_MACHOIRE = new THREE.Vector3(1, 0, 0);
  const qCri = new THREE.Quaternion();
  const entre = ([a, b]) => a + Math.random() * (b - a);
  let coups = []; // coups de toux en cours : { age, force }
  let cri = null; // { age, force } pendant un cri
  let criPrevu = null; // { t, sonFait } : la fourchette vient de se planter, le cri arrive
  let attenteToux = 0, restants = 0;
  function toux(dt) {
    attenteToux -= dt;
    if (criPrevu || (cri && cri.age < CRI.duree)) return; // jamais de toux par-dessus le cri
    if (attenteToux <= 0) {
      if (restants <= 0) restants = Math.round(entre(TOUX.coups));
      const force = entre(TOUX.force) * (restants === 1 ? 0.75 : 1);
      coups.push({ age: 0, force });
      controleur.surSon?.("toux");
      restants--;
      attenteToux = restants > 0 ? entre(TOUX.ecartCoups) : entre(TOUX.pause);
    }
  }
  // pose sans toux : remise avant chaque image (l'animation en pause ne la réécrit pas)
  let base = null;
  function retirerToux() {
    if (!base) return;
    for (let i = 0; i < morphs.length; i++) morphs[i] = base.morphs[i];
    machoire.quaternion.copy(base.machoire);
    base = null;
  }
  /** ouvre la bouche selon les coups de toux (par-dessus la pose de l'animation) */
  function appliquerToux(dt) {
    let c = 0;
    for (const k of coups) {
      k.age += dt;
      // s'ouvre d'un coup, se referme plus doucement
      const e = k.age < 0.06 ? k.age / 0.06 : Math.exp(-(k.age - 0.06) / 0.1);
      c = Math.max(c, e * k.force);
    }
    coups = coups.filter((k) => k.age < 0.8);
    let e = 0; // part du cri (0..1)
    if (cri) {
      cri.age += dt;
      const a = cri.age;
      const doux = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
      e = a < CRI.montee ? doux(a / CRI.montee)
        : a < CRI.montee + CRI.tenue ? 1
        : 1 - doux((a - CRI.montee - CRI.tenue) / CRI.descente);
      if (a > CRI.duree + 0.5) cri = null;
    }
    if (!poseToux || (c <= 0.001 && e <= 0.001)) return;
    base = { morphs: [...morphs], machoire: machoire.quaternion.clone() };
    if (c > 0.001) {
      for (let i = 0; i < morphs.length; i++) morphs[i] += (poseToux.morphs[i] - morphs[i]) * c;
      machoire.quaternion.slerp(poseToux.machoire, c);
    }
    if (e > 0.001 && cri) {
      // pose du cri : seulement « bouche ouverte », les autres formes reviennent à 0
      for (let i = 0; i < morphs.length; i++) {
        const cible = i === iOuverte ? cri.levres : 0;
        morphs[i] += (cible - morphs[i]) * e;
      }
      qCri.setFromAxisAngle(AXE_MACHOIRE, THREE.MathUtils.degToRad(cri.machoireDeg) * e);
      machoire.quaternion.multiply(qCri);
    }
  }

  function avancerCri(dt) {
    criPrevu.t += dt;
    if (!criPrevu.sonFait && criPrevu.t >= CRI.delaiSon) {
      criPrevu.sonFait = true;
      // une toux qui vient de partir est remplacée par le cri (son coupé, pas de mouvement)
      const recente = coups.some((k) => k.age < CRI.remplaceToux);
      if (recente) {
        controleur.surSon?.("couperToux"); // son coupé ; le mouvement finit en douceur sous le cri
        restants++; // la quinte reprend après le cri (le coup remplacé ne compte pas)
      }
      controleur.surSon?.("cri");
    }
    if (criPrevu.t >= CRI.delaiMouvement) {
      criPrevu = null;
      const actif = enCours();
      cri = {
        age: 0,
        levres: actif ? CRI.levresActive : CRI.levresRepos,
        machoireDeg: actif ? CRI.machoireActiveDeg : CRI.machoireReposDeg,
      };
      attenteToux = Math.max(attenteToux, CRI.duree + 0.25);
    }
  }

  // le petit crachat de Blender (glaviot + gouttes + flaque)
  const groupeCrachat = racine.getObjectByName("Crachat");
  let vitesseClip = 1; // ralenti pour l'effacement du résidu
  let effacerDesQuePose = false; // la glaire de l'écran coule avant que la flaque soit posée

  // repos | crache | residu (flaque posée) | efface (la flaque disparaît) | toux | fin
  let etat = "repos";
  let tempsAvant = 0;
  let depuisCrachat = 0; // s depuis le début du dernier crachat
  const recracher = () => {
    retirerToux();
    coups = [];
    if (groupeCrachat) groupeCrachat.visible = true;
    vitesseClip = 1;
    effacerDesQuePose = false;
    action.setLoop(THREE.LoopOnce, 1);
    action.reset();
    action.paused = false;
    action.play();
    etat = "crache";
    tempsAvant = 0;
    depuisCrachat = 0;
    controleur.surSon?.("raclement"); // le raclement de gorge, avant chaque crachat
  };
  const enCours = () => ["crache", "residu", "efface", "toux"].includes(etat);
  const controleur = {
    objet: racine,
    /** appelé quand le glaviot sort : (point de départ, en coordonnées monde) => {} */
    surCrachat: null,
    /** sons : (évènement) => {} avec "raclement", "crachat" (le glaviot sort), "toux" (un coup),
     *  "cri" et "couperToux" (une toux remplacée par le cri) */
    surSon: null,
    /** crache, puis tousse, et recrache toutes les 10 s */
    activer() {
      if (enCours()) return;
      recracher();
    },
    /** le résidu (flaque + gouttes) disparaît : en même temps que la glaire sur l'écran */
    effacerResidu() {
      if (etat === "crache") effacerDesQuePose = true;
      if (etat !== "residu") return;
      effacerDesQuePose = false;
      etat = "efface";
      vitesseClip = REGLAGES_RESIDU.ralenti;
      action.paused = false;
    },
    /**
     * Cri (la fourchette se plante) : petit mouvement au repos, grand mouvement si
     * la bouche est active. Une toux qui vient de partir est remplacée par le cri
     * (son coupé), et la suivante attend la fin du cri : rien ne se superpose.
     */
    crier() {
      // le cri arrive un peu après la fourchette : son à delaiSon, bouche à delaiMouvement
      criPrevu = { t: 0, sonFait: false };
    },
    /** termine l'animation : la flaque disparaît, la bouche revient au repos */
    desactiver() {
      if (!enCours()) return;
      etat = "fin";
      vitesseClip = 1;
      action.paused = false;
    },
    update(dt) {
      retirerToux();
      melangeur.update(dt * reglages.vitesse * vitesseClip);
      const t = action.time;
      if (etat !== "repos" && tempsAvant < tempsSortie && t >= tempsSortie) {
        controleur.surCrachat?.(racine.localToWorld(sortieLocale.clone()));
        controleur.surSon?.("crachat");
      }
      if (etat === "crache" && t >= FRAME_RESIDU / FPS) {
        action.paused = true;
        etat = "residu";
        attenteToux = 0.6; // première quinte peu après le crachat
        restants = 0;
        if (effacerDesQuePose) controleur.effacerResidu();
      }
      // fin du clip : plus rien du petit crachat (certaines gouttes restaient posées)
      if ((etat === "efface" || etat === "fin") && t >= clip.duration - 1e-3) {
        if (groupeCrachat) groupeCrachat.visible = false;
        vitesseClip = 1;
        etat = etat === "efface" ? "toux" : "repos";
      }
      tempsAvant = t;
      if (enCours()) depuisCrachat += dt;
      if (etat === "residu" || etat === "efface" || etat === "toux") {
        if (depuisCrachat >= reglages.recracher) recracher();
        else toux(dt);
      }
      if (criPrevu) avancerCri(dt);
      appliquerToux(dt);
    },
  };
  return controleur;
}
