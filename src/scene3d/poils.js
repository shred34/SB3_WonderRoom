// Poils de la plateforme : fins, courbés, en touffes, couchés sur la peau ; ils
// ondulent doucement (calculé dans le shader : aucun coût en JavaScript à chaque image).
// Ils sont semés sur la peau en évitant les objets posés dessus (basket, nez, œil,
// bouche, Barbie, sparadrap, boutons...).
import * as THREE from "three";

export const REGLAGES_POILS = {
  touffes: 40, // nombre de touffes
  parTouffe: [4, 9], // poils par touffe (min, max)
  isoles: 230, // poils seuls, répartis régulièrement sur toute la peau
  ecartMin: 0.13, // distance minimale entre deux poils isolés (répartition régulière)
  rayonTouffe: 0.08, // étalement d'une touffe (unités scène)
  longueur: [0.14, 0.3], // longueur d'un poil
  epaisseur: 0.0035, // rayon à la racine (s'affine vers la pointe)
  couche: [0.3, 0.7], // angle avec la peau (radians) : poils plutôt couchés
  courbure: 0.6, // courbure du poil (0 = droit)
  couleur: 0x0d0907,
  margeObjets: 0.06, // distance gardée autour des objets (unités scène)
  // petit vent régulier : les poils penchent dans le sens du vent, des vagues passent
  vent: [1, 0, 0.35], // direction du vent (à plat)
  amplitude: 0.03, // déplacement de la pointe (unités scène)
  inclinaison: 0.55, // part du penché permanent (0 = oscille autour de la position, 1 = toujours penché)
  vitesse: 1.8, // vitesse des vagues (radians par seconde)
  longueurVague: 1.6, // distance entre deux vagues de vent (unités scène)
  frisson: 0.2, // petit frémissement en plus
  graine: 7,
};

/**
 * @param {THREE.Mesh} peau        le maillage de peau (WEB_plateforme)
 * @param {object} [opts]
 * @param {Array<THREE.Object3D|THREE.Box3>} [opts.obstacles] objets à ne pas traverser
 * @param {THREE.Object3D} [opts.scene] où ajouter les poils (sinon le parent de la peau)
 * @param {object} [opts.reglages] surcharge de REGLAGES_POILS
 */
export function creerPoils(peau, { obstacles = [], scene = null, reglages = {} } = {}) {
  const R = { ...REGLAGES_POILS, ...reglages };
  let graine = R.graine * 7919 + 1;
  const alea = () => ((graine = (graine * 16807) % 2147483647) - 1) / 2147483646;
  const entre = (a, b) => a + (b - a) * alea();

  // ---- triangles de la peau en coordonnées monde (pondérés par leur aire)
  peau.updateWorldMatrix(true, false);
  const g = peau.geometry;
  const pos = g.attributes.position;
  const idx = g.index ? g.index.array : [...Array(pos.count).keys()];
  const tris = [];
  let aireTotale = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(pos, idx[i]).applyMatrix4(peau.matrixWorld);
    b.fromBufferAttribute(pos, idx[i + 1]).applyMatrix4(peau.matrixWorld);
    c.fromBufferAttribute(pos, idx[i + 2]).applyMatrix4(peau.matrixWorld);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const aire = n.length() / 2;
    if (aire < 1e-9) continue;
    n.normalize();
    if (n.y < 0) n.negate(); // dessus et bords, pas le dessous
    if (n.y < 0.15) continue;
    aireTotale += aire;
    tris.push({ a: a.clone(), b: b.clone(), c: c.clone(), n, cumul: aireTotale });
  }
  const tirerPoint = () => {
    const r = alea() * aireTotale;
    let lo = 0, hi = tris.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (tris[m].cumul < r) lo = m + 1;
      else hi = m;
    }
    const t = tris[lo];
    let u = alea(), v = alea();
    if (u + v > 1) (u = 1 - u), (v = 1 - v);
    return {
      p: t.a.clone().addScaledVector(new THREE.Vector3().subVectors(t.b, t.a), u).addScaledVector(new THREE.Vector3().subVectors(t.c, t.a), v),
      n: t.n,
    };
  };

  // ---- empreintes des objets à éviter (boîtes à plat, élargies d'une marge)
  const sources = obstacles.filter(Boolean);
  const boites = sources.map((o) => {
    if (o.isBox3) return o.clone();
    o.updateWorldMatrix?.(true, true);
    // précis : la forme réelle au repos (les morph targets gonflent sinon la boîte)
    return new THREE.Box3().setFromObject(o, true);
  });
  for (let i = boites.length - 1; i >= 0; i--)
    if (boites[i].isEmpty()) boites.splice(i, 1), sources.splice(i, 1);
    else boites[i].expandByScalar(R.margeObjets);
  // garde-fou : une boîte qui couvre une grande partie de la plateforme (pièce invisible
  // géante dans un modèle...) empêcherait tout poil de pousser : on l'ignore
  const boitePeau = new THREE.Box3().setFromObject(peau);
  const airePeau = (boitePeau.max.x - boitePeau.min.x) * (boitePeau.max.z - boitePeau.min.z);
  for (let i = boites.length - 1; i >= 0; i--) {
    const bx = boites[i];
    const aire = (bx.max.x - bx.min.x) * (bx.max.z - bx.min.z);
    if (aire > airePeau / 3) {
      console.warn("Poils : obstacle trop grand ignoré (il couvrirait la plateforme)", sources[i]);
      boites.splice(i, 1);
      sources.splice(i, 1);
    }
  }
  const libre = (p) => !boites.some((bx) => p.x > bx.min.x && p.x < bx.max.x && p.z > bx.min.z && p.z < bx.max.z);
  // point de la peau le plus proche (pour les poils d'une touffe)
  const rayon = new THREE.Raycaster();
  const surPeau = (x, z) => {
    rayon.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
    const t = rayon.intersectObject(peau, false)[0];
    if (!t) return null;
    const n = t.face.normal.clone().transformDirection(peau.matrixWorld);
    if (n.y < 0) n.negate();
    return { p: t.point, n };
  };

  // ---- sens du poil : un champ doux (les poils d'une zone partent dans le même sens)
  const champ = (p) => 1.3 * Math.sin(p.x * 0.9 + 0.7) + 1.1 * Math.cos(p.z * 1.1 - 0.4) + 0.5 * Math.sin((p.x + p.z) * 2.1);

  // ---- semis : touffes + poils isolés
  const racines = [];
  for (let k = 0; k < R.touffes * 4 && racines.length < R.touffes * R.parTouffe[1]; k++) {
    if (racines.filter((r) => r.touffe).length >= R.touffes * ((R.parTouffe[0] + R.parTouffe[1]) / 2)) break;
    const centre = tirerPoint();
    if (!libre(centre.p) || centre.n.y < 0.5) continue;
    const nb = Math.round(entre(R.parTouffe[0], R.parTouffe[1]));
    const angle = champ(centre.p);
    for (let i = 0; i < nb; i++) {
      const r = R.rayonTouffe * Math.sqrt(alea()), t = alea() * Math.PI * 2;
      const s = surPeau(centre.p.x + Math.cos(t) * r, centre.p.z + Math.sin(t) * r);
      if (!s || !libre(s.p)) continue;
      racines.push({ ...s, angle: angle + entre(-0.35, 0.35), touffe: true });
    }
  }
  // poils isolés : répartis régulièrement (un poil n'est jamais trop près d'un autre)
  let isoles = 0;
  const ecart2 = R.ecartMin * R.ecartMin;
  for (let k = 0; k < R.isoles * 30 && isoles < R.isoles; k++) {
    const s = tirerPoint();
    if (!libre(s.p)) continue;
    if (racines.some((r) => (r.p.x - s.p.x) ** 2 + (r.p.z - s.p.z) ** 2 < ecart2)) continue;
    racines.push({ ...s, angle: champ(s.p) + entre(-0.6, 0.6), touffe: false });
    isoles++;
  }

  // ---- géométrie : un tube effilé et courbé par poil
  const SEG = 6, COTES = 3;
  const nbV = (SEG + 1) * COTES;
  const positions = new Float32Array(racines.length * nbV * 3);
  const longueurs = new Float32Array(racines.length * nbV); // 0 à la racine, 1 à la pointe
  const phases = new Float32Array(racines.length * nbV);
  const index = [];
  const vent = new THREE.Vector3(...R.vent).setY(0).normalize();
  const pt = new THREE.Vector3(), tg = new THREE.Vector3(), u1 = new THREE.Vector3(), u2 = new THREE.Vector3(), w = new THREE.Vector3();
  racines.forEach((r, h) => {
    const n = r.n;
    // direction à plat dans le plan de la peau, puis relevée de l'angle « couche »
    const plat = new THREE.Vector3(Math.cos(r.angle), 0, Math.sin(r.angle));
    plat.addScaledVector(n, -plat.dot(n)).normalize();
    const leve = entre(R.couche[0], R.couche[1]);
    const dir = plat.clone().multiplyScalar(Math.cos(leve)).addScaledVector(n, Math.sin(leve)).normalize();
    const L = entre(R.longueur[0], R.longueur[1]) * (r.touffe ? 1 : 0.8);
    // courbe : le poil retombe vers la peau et tourne un peu sur le côté
    const cote = new THREE.Vector3().crossVectors(n, plat).normalize();
    const p0 = r.p.clone().addScaledVector(n, -0.002);
    const p1 = p0.clone().addScaledVector(dir, L * 0.55).addScaledVector(n, L * 0.08);
    const p2 = p0.clone().addScaledVector(plat, L * 0.95).addScaledVector(n, L * Math.sin(leve) * (1 - R.courbure)).addScaledVector(cote, entre(-0.25, 0.25) * L);
    // position le long du vent : les vagues traversent la plateforme dans ce sens
    const phase = ((r.p.x * vent.x + r.p.z * vent.z) / R.longueurVague) * Math.PI * 2 + entre(0, 0.5);
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG;
      pt.copy(p0).multiplyScalar((1 - t) ** 2).addScaledVector(p1, 2 * t * (1 - t)).addScaledVector(p2, t * t);
      tg.copy(p1).sub(p0).multiplyScalar(2 * (1 - t)).addScaledVector(w.copy(p2).sub(p1), 2 * t).normalize();
      u1.crossVectors(tg, n);
      if (u1.lengthSq() < 1e-8) u1.set(1, 0, 0);
      u1.normalize();
      u2.crossVectors(tg, u1).normalize();
      const ep = R.epaisseur * (1 - 0.85 * t);
      for (let k = 0; k < COTES; k++) {
        const ang = (k / COTES) * Math.PI * 2;
        const j = h * nbV + i * COTES + k;
        w.copy(pt).addScaledVector(u1, Math.cos(ang) * ep).addScaledVector(u2, Math.sin(ang) * ep);
        positions.set([w.x, w.y, w.z], j * 3);
        longueurs[j] = t;
        phases[j] = phase;
      }
    }
    for (let i = 0; i < SEG; i++)
      for (let k = 0; k < COTES; k++) {
        const k2 = (k + 1) % COTES, d = h * nbV;
        const p = d + i * COTES + k, q = d + i * COTES + k2;
        index.push(p, q, p + COTES, q, q + COTES, p + COTES);
      }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aLongueur", new THREE.BufferAttribute(longueurs, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();

  // ---- matière : MeshPhysical d'emblée (polirMateriaux la garde au lieu de la remplacer)
  const uniformes = {
    uPoilsTemps: { value: 0 },
    uPoilsAmp: { value: R.amplitude },
    uPoilsVent: { value: vent },
    uPoilsPenche: { value: R.inclinaison },
    uPoilsFrisson: { value: R.frisson },
  };
  const mat = new THREE.MeshPhysicalMaterial({ name: "Poils_plateforme" });
  const regler = () => {
    mat.color.set(R.couleur);
    Object.assign(mat, { roughness: 0.45, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.4, envMapIntensity: 0.6 });
    mat.needsUpdate = true;
  };
  regler();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniformes);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aLongueur;
        attribute float aPhase;
        uniform float uPoilsTemps, uPoilsAmp, uPoilsPenche, uPoilsFrisson;
        uniform vec3 uPoilsVent;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          // la racine ne bouge pas, la pointe est poussée par le vent :
          // penchée en permanence + vagues régulières qui traversent la plateforme
          float k = aLongueur * aLongueur;
          float vague = 0.5 + 0.5 * sin(aPhase - uPoilsTemps); // 0..1, se déplace dans le sens du vent
          float pousse = uPoilsPenche + (1.0 - uPoilsPenche) * vague;
          float frisson = uPoilsFrisson * sin(uPoilsTemps * 4.7 + aPhase * 3.1);
          vec3 cote = normalize(cross(vec3(0.0, 1.0, 0.0), uPoilsVent) + 1e-5);
          transformed += (uPoilsVent * (pousse + frisson) + cote * frisson * 0.6) * uPoilsAmp * k;
          transformed.y -= uPoilsAmp * 0.3 * k * pousse; // couché un peu plus par le souffle
        }`,
      );
  };
  mat.customProgramCacheKey = () => "poils_plateforme";

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "poils_plateforme";
  mesh.frustumCulled = false;
  (scene ?? peau.parent).add(mesh);

  return {
    objet: mesh,
    nombre: racines.length,
    /** À appeler APRÈS polirMateriaux : poils satinés, sans ombre portée */
    finaliserMateriaux() {
      regler();
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    },
    update(dt) {
      uniformes.uPoilsTemps.value = (uniformes.uPoilsTemps.value + dt * R.vitesse) % (Math.PI * 2000);
    },
    activer() {},
    desactiver() {},
  };
}
