// Pose un modèle animé sur une plateforme, à chaque image.
// L'animation de la Barbie n'a pas de hauteur : c'est ce module qui la colle au sol.
// Elle remonte tout de suite si un membre entrerait dans la plateforme,
// et redescend en douceur (pas de chute, pas de rebond).
import * as THREE from "three";

/**
 * @param {THREE.Object3D} modele   objet animé (ex. gltf.scene), enfant d'un groupe placé sur la plateforme
 * @param {object} options
 *   plateformes : tableau de meshes sur lesquels se poser (raycast), ou null pour un sol plat
 *   solY        : hauteur du sol plat (si plateformes = null)
 *   lissage     : temps (s) pour redescendre ; 0 = collé
 */
export function creerSol(modele, options = {}) {
  let plateformes = options.plateformes ?? null;
  let solY = options.solY ?? 0;
  const lissage = options.lissage ?? 0.07;
  const nbPoints = options.points ?? 4000; // sommets suivis pour trouver le point le plus bas
  const nbRayons = options.rayons ?? 24; // points les plus bas testés par raycast

  // échantillon de sommets de chaque pièce (pièces rigides : seule leur matrice bouge)
  const meshes = [];
  let total = 0;
  modele.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position) {
      meshes.push(o);
      total += o.geometry.attributes.position.count;
    }
  });
  const pas = Math.max(1, Math.floor(total / nbPoints));
  const pieces = meshes.map((m) => {
    const pos = m.geometry.attributes.position;
    const local = [];
    for (let i = 0; i < pos.count; i += pas)
      local.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    return { mesh: m, local: new Float32Array(local), n: local.length / 3 };
  });
  const n = pieces.reduce((a, p) => a + p.n, 0);
  const monde = new Float32Array(n * 3);
  const ordre = new Uint32Array(n);

  const rayon = new THREE.Raycaster();
  const bas = new THREE.Vector3(0, -1, 0);
  const depart = new THREE.Vector3();
  const echelle = new THREE.Vector3();
  const yBase = modele.position.y;
  let decalage = null; // hauteur ajoutée, en unités du monde

  function calculerMonde() {
    modele.updateMatrixWorld(true);
    let k = 0;
    for (const p of pieces) {
      const e = p.mesh.matrixWorld.elements;
      for (let i = 0; i < p.n; i++, k++) {
        const x = p.local[i * 3],
          y = p.local[i * 3 + 1],
          z = p.local[i * 3 + 2];
        monde[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        monde[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        monde[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    }
  }

  /** de combien il faut monter pour que rien ne soit dans le sol (-Infinity : rien dessous) */
  function besoin() {
    calculerMonde();
    if (!plateformes) {
      let min = Infinity;
      for (let k = 0; k < n; k++) min = Math.min(min, monde[k * 3 + 1]);
      return solY - min;
    }
    for (let k = 0; k < n; k++) ordre[k] = k;
    ordre.sort((a, b) => monde[a * 3 + 1] - monde[b * 3 + 1]);
    let b = -Infinity;
    for (let j = 0; j < Math.min(nbRayons, n); j++) {
      const k = ordre[j];
      depart.set(monde[k * 3], monde[k * 3 + 1] + 5, monde[k * 3 + 2]);
      rayon.set(depart, bas);
      rayon.far = 50;
      const touche = rayon.intersectObjects(plateformes, true)[0];
      if (touche) b = Math.max(b, touche.point.y - monde[k * 3 + 1]);
    }
    return b;
  }

  function appliquer() {
    modele.parent?.getWorldScale(echelle);
    modele.position.y = yBase + decalage / (modele.parent ? echelle.y : 1);
  }

  return {
    /** à appeler à chaque image, APRÈS le mixer. immediat = true après un saut dans le temps */
    update(dt, immediat = false) {
      const premier = decalage === null;
      const avant = decalage ?? 0;
      decalage = avant;
      appliquer();
      const b = besoin();
      if (!isFinite(b)) return; // rien sous elle : on garde la hauteur
      const cible = avant + b;
      if (immediat || premier || cible >= avant || lissage <= 0)
        decalage = cible;
      else decalage = avant + (cible - avant) * (1 - Math.exp(-dt / lissage));
      appliquer();
    },
    setSol(y) {
      solY = y;
      plateformes = null;
    },
    setPlateformes(liste) {
      plateformes = liste;
    },
  };
}
