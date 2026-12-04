// Le nez (nez_scene.glb, exporté de Blender).
//   activer()    : tant que c'est actif, le souflet fait des aller-retour toutes les 7 s :
//                  sortie (le souflet se déroule, la morve coule), reste sorti 2 s,
//                  retour (on réinspire, tout rentre), repos, et ça recommence
//   desactiver() : arrête les aller-retour (s'il est sorti, il rentre tout de suite)
// Chaque appel réagit tout de suite, même au milieu d'une animation (fondu court).
// Au repos, les narines respirent doucement (shape key "narines").
import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

const FPS = 24;
const PARTIES = { sortie: [0, 26], boucle: [26, 44], retour: [44, 76] };   // frames Blender
const FONDU = 0.18;                                                         // secondes
// aller-retour tant que le bouton est actif
const CYCLE = {
  periode: 7, // s entre deux sorties du souflet
  tenue: 2, // s où le souflet reste sorti (party horn) avant de rentrer
};

export const REGLAGES_NEZ = {
  couleurEmbout: "#1fd65c", // embout du souflet : vert de fête
  poils: "narines", // "narines" : seulement les poils dans les narines ; true : tous ; false : aucun
  pointsNoirs: 22, // nombre de points noirs, groupés sur le bout du nez
  taillePoints: [0.01, 0.021], // diamètre (unités de la scène)
  zonePoints: 0.2, // rayon de la zone autour du bout du nez
};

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

  // couleurs / visibilité
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name === "nez_poils") {
      o.visible = Boolean(REGLAGES_NEZ.poils);
      if (REGLAGES_NEZ.poils === "narines") garderPoilsNarines(o, gltf.scene.getObjectByName("nez"));
    }
    if (o.name === "souflet_embout") o.material.color.set(REGLAGES_NEZ.couleurEmbout);
  });

  let etat = "repos";          // repos | sortie | boucle | retour
  let courante = null, temps = 0;
  let actif = false;           // bouton enfoncé : les aller-retour continuent
  let depuisSortie = 0;        // s depuis la dernière sortie (pour la période)
  let tenue = 0;               // s passées souflet sorti

  function jouer(nom) {
    const suivante = actions[nom];
    suivante.reset().setEffectiveWeight(1).play();
    if (courante && courante !== suivante) courante.crossFadeTo(suivante, FONDU, false);
    courante = suivante;
    etat = nom;
  }

  // sons : surSon("souffle") à la sortie, ("boucle") quand le souflet reste sorti
  // (party horn, 2 s), ("retour") quand tout rentre
  const api = {};
  function sortir() {
    jouer("sortie");
    depuisSortie = 0;
    api.surSon?.("souffle");
  }
  function rentrer() {
    jouer("retour");
    api.surSon?.("retour");
  }
  mixer.addEventListener("finished", (e) => {
    if (e.action === actions.sortie && etat === "sortie") {
      jouer("boucle");
      tenue = 0;
      api.surSon?.("boucle");
    }
    else if (e.action === actions.retour && etat === "retour") etat = "repos";
  });

  return Object.assign(api, {
    /** (évènement) => {} : branché par Scene3D sur sons.js */
    surSon: null,
    /** lance les aller-retour (la première sortie tout de suite) */
    activer() {
      if (actif) return false;
      actif = true;
      depuisSortie = CYCLE.periode; // s'il est en train de rentrer : il ressort dès qu'il est rentré
      if (etat !== "repos") return false;
      sortir();
      return true;
    },
    desactiver() {
      if (!actif) return;
      actif = false;
      if (etat === "sortie" || etat === "boucle") rentrer();
    },
    get etat() { return etat; },
    update(dt) {                                // à appeler à chaque image
      temps += dt;
      depuisSortie += dt;
      mixer.update(dt);
      if (etat === "boucle" && (tenue += dt) >= CYCLE.tenue) rentrer();
      if (actif && etat === "repos" && depuisSortie >= CYCLE.periode) sortir();
      if (etat === "repos" && nez) {            // respiration au repos
        nez.morphTargetInfluences[iNarines] = 0.15 * (0.5 - 0.5 * Math.cos(temps * 2 * Math.PI / 3.2));
      }
    },
  });
}

/**
 * Points noirs sur le nez : petites taches sombres collées sur la peau (DecalGeometry),
 * sur le dessus et les ailes du nez, du côté de la caméra. À appeler une fois le nez
 * placé (elles suivent ensuite le nez : enfants du maillage).
 * Loin des narines : elles ne suivent pas la respiration (shape key).
 */
export function ajouterPointsNoirs(gltf, camera, R = REGLAGES_NEZ) {
  const nez = gltf.scene.getObjectByName("nez");
  if (!nez || !R.pointsNoirs) return;
  gltf.scene.updateMatrixWorld(true);

  // hasard à graine fixe : toujours les mêmes points
  let graine = 1313;
  const hasard = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296;

  const versCamera = camera.getWorldDirection(new THREE.Vector3()).negate();
  const pos = nez.geometry.attributes.position, nor = nez.geometry.attributes.normal;
  const matNormale = new THREE.Matrix3().getNormalMatrix(nez.matrixWorld);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  // candidats : le relief du nez (pas la base fondue dans la peau), tourné vers la caméra
  // le bout du nez : le point le plus haut du relief
  let bout = 0;
  for (let i = 1; i < pos.count; i++) if (pos.getY(i) > pos.getY(bout)) bout = i;
  const pBout = new THREE.Vector3().fromBufferAttribute(pos, bout);
  const candidats = [];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 0.2) continue;
    // plus on s'éloigne du bout, moins il y a de points
    const dist = p.fromBufferAttribute(pos, i).distanceTo(pBout) / R.zonePoints;
    if (dist > 1 || hasard() > (1 - dist) ** 0.8) continue;
    n.fromBufferAttribute(nor, i).applyMatrix3(matNormale).normalize();
    if (n.dot(versCamera) < 0.35) continue;
    candidats.push(i);
  }
  if (!candidats.length) return;

  const texture = texturePointNoir();
  const matiere = new THREE.MeshStandardMaterial({
    map: texture, transparent: true, depthWrite: false, roughness: 0.45,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  matiere.name = "NEZ_points_noirs";
  const inverse = nez.matrixWorld.clone().invert();
  const choisis = [];
  const q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), roulis = new THREE.Quaternion();
  for (let essai = 0; essai < 400 && choisis.length < R.pointsNoirs; essai++) {
    const i = candidats[Math.floor(hasard() * candidats.length)];
    p.fromBufferAttribute(pos, i).applyMatrix4(nez.matrixWorld);
    if (choisis.some((c) => c.distanceTo(p) < 0.02)) continue; // pas collés les uns aux autres
    choisis.push(p.clone());
    n.fromBufferAttribute(nor, i).applyMatrix3(matNormale).normalize();
    q.setFromUnitVectors(z, n).multiply(roulis.setFromAxisAngle(z, hasard() * Math.PI * 2));
    const d = R.taillePoints[0] + (R.taillePoints[1] - R.taillePoints[0]) * hasard() ** 1.5;
    const geo = new DecalGeometry(nez, p, new THREE.Euler().setFromQuaternion(q),
      new THREE.Vector3(d, d * (0.8 + 0.4 * hasard()), 0.05));
    geo.applyMatrix4(inverse); // dans le repère du nez : suit ses déplacements
    const point = new THREE.Mesh(geo, matiere);
    point.name = "nez_point_noir";
    point.renderOrder = 2;
    nez.add(point);
  }
}

/** un point noir : centre presque noir, bord brun qui se fond dans la peau */
function texturePointNoir() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  d.addColorStop(0.0, "rgba(22,15,11,0.92)");
  d.addColorStop(0.3, "rgba(40,26,19,0.75)");
  d.addColorStop(0.6, "rgba(85,50,38,0.3)");
  d.addColorStop(1.0, "rgba(120,60,50,0)");
  g.fillStyle = d;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Ne garde que les poils dans les narines : les brins (morceaux de maillage reliés)
 * dont une partie est sous le nez. Les poils posés sur la peau autour sont retirés.
 */
function garderPoilsNarines(poils, nez) {
  const g = poils.geometry;
  if (!nez || !g.index) return;
  poils.updateWorldMatrix(true, false);
  nez.updateWorldMatrix(true, false);
  const versNez = nez.matrixWorld.clone().invert().multiply(poils.matrixWorld);
  // hauteur du nez sur une grille (repère du nez, y en haut)
  const cle = (x, z) => Math.round(x * 20) + "," + Math.round(z * 20);
  const hauteur = new Map();
  const pn = nez.geometry.attributes.position;
  for (let i = 0; i < pn.count; i++) {
    const k = cle(pn.getX(i), pn.getZ(i));
    hauteur.set(k, Math.max(hauteur.get(k) ?? -Infinity, pn.getY(i)));
  }
  const pos = g.attributes.position, v = new THREE.Vector3();
  const sous = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(versNez);
    sous[i] = (hauteur.get(cle(v.x, v.z)) ?? -Infinity) - v.y > 0.1 ? 1 : 0;
  }
  // brins : sommets reliés par les triangles (union-find)
  const parent = Int32Array.from({ length: pos.count }, (_, i) => i);
  const racine = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = racine(idx[t]);
    parent[racine(idx[t + 1])] = a;
    parent[racine(idx[t + 2])] = a;
  }
  const brinsGardes = new Set();
  for (let i = 0; i < pos.count; i++) if (sous[i]) brinsGardes.add(racine(i));
  const garde = [];
  for (let t = 0; t < idx.length; t += 3) {
    if (brinsGardes.has(racine(idx[t]))) garde.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  g.setIndex(garde);
}
