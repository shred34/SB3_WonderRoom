// L'œil (oeil_scene.glb, exporté de Blender par creer_oeil.py) + le laser (en code).
//   activer()    : l'œil s'ouvre, regarde autour de lui (et cligne), puis le laser
//                  arrive d'une source fixe hors champ, balaie la peau en la
//                  darkening the skin with smoke, and ends at the eye, which darkens
//   desactiver() : le laser repart, l'œil se ferme
// Chaque appel réagit tout de suite, même au milieu d'une animation.
import * as THREE from "three";

const DUREE_REGARD = 1.6;
const OUVERTURE_CHOC = 1.14;    // > 1 : plus ouvert que la normale quand le laser touche l'œil       // l'œil regarde autour avant le laser (s)
// coucou : au repos, l'œil s'ouvre tout seul de temps en temps, regarde, et se referme
const COUCOU = {
  intervalle: [15, 25], // s entre deux coucous (au hasard)
  duree: 1.5, // s ouvert (regard compris)
  vitesse: 12, // vitesse d'ouverture (plus haut = plus rapide ; l'ouverture normale : 5)
  ecartRegards: [0.25, 0.5], // s entre deux mouvements de pupille
};
// sursaut : quand la fourchette de la Barbie se plante, l'œil fermé s'ouvre d'un coup
// en convulsion (écarquillé, il tremble comme sous le laser), pupille vers le haut,
// et se referme (s'il est déjà ouvert, rien ne change)
export const SURSAUT = {
  duree: 0.9, // s ouvert
  vitesse: 22, // ouverture très rapide
  convulsion: true,
  haut: [-0.45, 0], // regard pendant le sursaut (x négatif = pupille vers le haut, y = gauche / droite)
};
const RAYON_GLOBE = 0.2805;     // rayon du globe (creer_oeil.py)
const ANGLE_REGARD = THREE.MathUtils.degToRad(35);   // au repos, regarde vers la caméra

/** poids des shape keys successives (ouvert_1 ... ouvert_4) pour une ouverture 0..1 */
function poids(valeur, nb) {
  const w = new Array(nb).fill(0);
  if (valeur > 1) {               // au-delà de « ouvert » : on prolonge le dernier mouvement
    const e = (valeur - 1) * nb;
    w[nb - 1] = 1 + e;
    w[nb - 2] = -e;
    return w;
  }
  const x = Math.max(valeur, 0) * nb;
  const i = Math.floor(x), f = x - i;
  if (i >= nb) w[nb - 1] = 1;
  else {
    if (i >= 1) w[i - 1] = 1 - f;
    w[i] = f;
  }
  return w;
}

export function creerOeil(gltf, { scene, peau, obstacles = [], camera }) {
  const racine = gltf.scene;
  const globe = racine.getObjectByName("oeil_globe");
  const paupieres = [];
  racine.traverse((o) => {
    if (o.isMesh && o.morphTargetDictionary && "ouvert_1" in o.morphTargetDictionary) paupieres.push(o);
  });

  // Clone the globe materials so they can be darkened independently.
  const matsGlobe = [];
  globe.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    matsGlobe.push({ m: o.material, couleur: o.material.color.clone() });
  });
  const NOIR = new THREE.Color(0.10, 0.06, 0.05);
  const qRepos = globe.quaternion.clone();
  const dirIris = new THREE.Vector3(0, Math.cos(ANGLE_REGARD), Math.sin(ANGLE_REGARD));

  let etat = "repos";             // repos | coucou | ouverture | regard | laser | fermeture
  const entre = ([a, b]) => a + Math.random() * (b - a);
  let prochainCoucou = entre(COUCOU.intervalle);
  let coucou = COUCOU; // réglages du coucou en cours (COUCOU ou SURSAUT)
  let t = 0, temps = 0;
  let ouverture = 0;              // 0 = fermé, 1 = ouvert
  let clignement = -1, prochainClin = 2.5;
  let prochainRegard = 0, brule = 0;
  const regard = new THREE.Vector2(), regardCible = new THREE.Vector2();
  const qRegard = new THREE.Quaternion(), euler = new THREE.Euler();
  const cible = new THREE.Vector3();

  function pointOeil() {          // centre de l'iris, dans le monde
    return globe.localToWorld(cible.copy(dirIris).multiplyScalar(RAYON_GLOBE * 0.98));
  }

  function appliquerOuverture(o) {
    const w = poids(o, 4);
    for (const p of paupieres) {
      for (let k = 0; k < 4; k++) p.morphTargetInfluences[p.morphTargetDictionary[`ouvert_${k + 1}`]] = w[k];
    }
  }
  appliquerOuverture(0);

  // Globe burn: a spot darkens where the laser hits (center of the iris).
  // et s'étend tant qu'il reste. Couleurs de sommets, dans le repère du globe :
  // la tache suit l'œil quand il bouge.
  racine.updateMatrixWorld(true);
  const versGlobe = new THREE.Matrix4().copy(globe.matrixWorld).invert();
  const tachesGlobe = [];
  globe.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    const col = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    o.geometry.setAttribute("color", col);
    o.material.vertexColors = true;
    const rel = new THREE.Matrix4().multiplyMatrices(versGlobe, o.matrixWorld);
    const angle = new Float32Array(pos.count), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) angle[i] = v.fromBufferAttribute(pos, i).applyMatrix4(rel).angleTo(dirIris);
    tachesGlobe.push({ col, angle });
  });
  function bruleGlobe(k) {
    const rayon = 0.2 + 0.5 * k;                 // la tache s'étend avec le temps
    for (const { col, angle } of tachesGlobe) {
      for (let i = 0; i < angle.length; i++) {
        const f = k * 0.88 * (1 - THREE.MathUtils.smoothstep(angle[i], rayon * 0.35, rayon));
        col.setXYZ(i, 1 - f * 0.88, 1 - f * 0.92, 1 - f * 0.93);
      }
      col.needsUpdate = true;
    }
  }

  const laser = creerLaser(scene, peau, pointOeil().clone(), obstacles, camera);
  let bruleAppliquee = 0;

  const api = {
    /** sons : (évènement) => {} avec "laser" (le tir commence) et "laserFin" (il repart) */
    surSon: null,
    laser,                               // (pour l'outil d'analyse du placement)
    /** compile les shaders du laser au chargement (sinon petit freeze au 1er tir) */
    prechauffer(rendu, camera) {
      laser.montrerPourCompiler(true);
      rendu.compile(scene, camera);
      laser.montrerPourCompiler(false);
    },
    /** sursaut (la bouche crie) : seulement si l'œil est fermé ou en train de se fermer */
    sursaut() {
      if (etat !== "repos" && etat !== "fermeture") return; // déjà ouvert : rien à faire
      etat = "coucou";
      coucou = SURSAUT;
      t = 0;
      prochainRegard = 0.1;
    },
    activer() {
      // pendant un coucou, l'œil déjà ouvert le reste : l'animation enchaîne directement
      if (etat === "coucou") { etat = ouverture > 0.9 ? "regard" : "ouverture"; t = 0; return; }
      if (etat === "repos" || etat === "fermeture") { etat = "ouverture"; t = 0; }
    },
    desactiver() {
      if (etat !== "repos" && etat !== "fermeture") {
        if (etat === "laser") api.surSon?.("laserFin");
        etat = "fermeture"; t = 0; laser.arreter();
      }
    },
    get etat() { return etat; },
    update(dt) {
      t += dt; temps += dt;

      // --- enchaînement ---
      if (etat === "ouverture" && ouverture > 0.97) { etat = "regard"; t = 0; }
      if (etat === "regard" && t > DUREE_REGARD) {
        etat = "laser"; t = 0; laser.demarrer(pointOeil());
        api.surSon?.("laser");
      }
      if (etat === "fermeture" && ouverture < 0.02) { etat = "repos"; prochainCoucou = entre(COUCOU.intervalle); }
      if (etat === "repos" && (prochainCoucou -= dt) <= 0) { etat = "coucou"; coucou = COUCOU; t = 0; prochainRegard = 0.15; }
      if (etat === "coucou" && t > coucou.duree) etat = "fermeture";

      // --- ouverture des paupières (fluide) ---
      const ouvert = etat === "ouverture" || etat === "regard" || etat === "laser" || etat === "coucou";
      let cibleOuv = ouvert ? 1 : 0;
      // sous le laser : l'œil s'écarquille d'un coup (la paupière du haut remonte), en tremblant
      // sursaut (cri) : pareil, en convulsion
      const choc = etat === "coucou" && coucou.convulsion;
      if (laser.surOeil || choc) cibleOuv = OUVERTURE_CHOC + 0.03 * Math.sin(temps * 23);
      const vitesse = laser.surOeil ? 14 : etat === "coucou" ? coucou.vitesse : cibleOuv > ouverture ? 5 : 8;
      ouverture += (cibleOuv - ouverture) * (1 - Math.exp(-dt * vitesse));

      // --- clignements quand l'œil est ouvert ---
      let o = ouverture;
      if ((etat === "regard" || etat === "laser") && !laser.surOeil) {   // pas de clignement sous le laser
        prochainClin -= dt;
        if (prochainClin <= 0 && clignement < 0) { clignement = 0; prochainClin = 2 + Math.random() * 3.5; }
      }
      if (clignement >= 0) {
        clignement += dt;
        const k = clignement / 0.22;
        o *= 1 - Math.sin(Math.PI * Math.min(k, 1));
        if (k >= 1) clignement = -1;
      }
      appliquerOuverture(o);

      // --- regard : regarde autour, puis tremble face au laser ---
      if (laser.surOeil) {             // convulsions : secousses rapides et irrégulières
        regardCible.set(
          -0.2 + Math.sin(temps * 37) * 0.06 + (Math.random() - 0.5) * 0.16,
          0.1 + Math.sin(temps * 29) * 0.07 + (Math.random() - 0.5) * 0.2);
      } else if (choc) {               // sursaut : convulsions, pupille révulsée vers le haut
        regardCible.set(
          SURSAUT.haut[0] + Math.sin(temps * 37) * 0.05 + (Math.random() - 0.5) * 0.12,
          SURSAUT.haut[1] + Math.sin(temps * 29) * 0.06 + (Math.random() - 0.5) * 0.16);
      } else if (etat === "regard" || etat === "laser") {
        prochainRegard -= dt;
        if (prochainRegard <= 0) {
          regardCible.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.7);
          prochainRegard = 0.45 + Math.random() * 0.9;
        }
      } else if (etat === "coucou") {  // coucou : la pupille bouge vite, deux ou trois fois
        prochainRegard -= dt;
        if (prochainRegard <= 0) {
          regardCible.set((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.8);
          prochainRegard = entre(COUCOU.ecartRegards);
        }
      } else {
        regardCible.set(0, 0);
      }
      regard.lerp(regardCible, 1 - Math.exp(-dt * (laser.surOeil || choc ? 30 : 10)));
      euler.set(regard.x, regard.y, 0);
      globe.quaternion.copy(qRepos).multiply(qRegard.setFromEuler(euler));

      // --- Under the laser, the globe darkens gradually (especially at impact), then recovers. ---
      brule = laser.surOeil ? Math.min(1, brule + dt / 4) : Math.max(0, brule - dt / 4);
      if (Math.abs(brule - bruleAppliquee) > 0.01 || (brule === 0 && bruleAppliquee !== 0)) {
        bruleAppliquee = brule;
        for (const { m, couleur } of matsGlobe) m.color.copy(couleur).lerp(NOIR, brule * 0.25);
        bruleGlobe(brule);
      }

      laser.update(dt, pointOeil());
    },
  };
  return api;
}

// =============================================================================
// LE LASER : source fixe hors champ, balaie la peau en la brûlant, puis l'œil
// =============================================================================
const SOURCE = new THREE.Vector3(-4.5, 7.5, -4.0);   // hors champ, en haut à gauche
const VITESSE_LASER = 1.9;        // m/s le long du tracé
const DUREE_ARRIVEE = 0.45, DUREE_DEPART = 0.35;
const MAX_BRULURES = 260;
const PAS_BRULURE = 0.032;      // une tache tous les 3.2 cm de trajet (continu, même si ça rame)
const OPACITE_BRULURE = 0.45;     // slightly subtle black trail
const RAYON_ZONE = 2.6;          // zone de peau autour de l'œil où le laser peut aller
const NB_FUMEES = 24;
const R_FIN = 0.46;              // le balayage finit à cette distance de l'œil (au-dessus de la paupière du haut)
const MARGE_OBSTACLE = 0.1;      // distance gardée entre la trace et un obstacle
const MARGE_BORD = 0.35;         // distance gardée avec le bord de la plateforme

function textureRonde(interieur, exterieur) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  d.addColorStop(0, interieur);
  d.addColorStop(1, exterieur);
  g.fillStyle = d;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** halo de la « lumière » au sol : fort au centre, bord qui s'estompe très progressivement */
function textureLueur() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  d.addColorStop(0.0, "rgba(120,225,255,0.9)");
  d.addColorStop(0.2, "rgba(60,200,255,0.55)");
  d.addColorStop(0.45, "rgba(50,180,255,0.22)");
  d.addColorStop(0.7, "rgba(70,160,255,0.07)");
  d.addColorStop(1.0, "rgba(70,160,255,0)");
  g.fillStyle = d;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** dégradé en travers du rayon : centre blanc -> jaune électrique -> halo bleu flou */
function textureFaisceau() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 4;
  const g = c.getContext("2d");
  const d = g.createLinearGradient(0, 0, 128, 0);
  // centre blanc, qui glisse progressivement vers un jaune électrique,
  // puis se fond dans un halo bleu léger et flou (aucun bord net)
  const stops = [
    [0.0, 60, 190, 255, 0],
    [0.08, 60, 190, 255, 0.07],
    [0.17, 60, 190, 255, 0.2],
    [0.25, 80, 200, 255, 0.4],
    [0.31, 170, 230, 230, 0.6],
    [0.36, 255, 245, 150, 0.85], // jaune électrique
    [0.42, 255, 252, 210, 1],
    [0.5, 255, 255, 255, 1], // centre blanc
  ];
  for (const [x, r, v, b, a] of stops) {
    d.addColorStop(x, `rgba(${r},${v},${b},${a})`);
    d.addColorStop(1 - x, `rgba(${r},${v},${b},${a})`);
  }
  g.fillStyle = d;
  g.fillRect(0, 0, 128, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Copie (en coordonnées monde) des seuls triangles de la peau proches de l'œil.
 * Le laser lance un rayon sur la peau à chaque image : sur toute la plateforme
 * ce serait lent (saccades), sur ce petit morceau c'est quasi gratuit.
 */
function zoneDePeau(peau, centre) {
  peau.updateMatrixWorld(true);
  const pos = peau.geometry.attributes.position, index = peau.geometry.index;
  const n = index ? index.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const r2 = RAYON_ZONE * RAYON_ZONE, garde = [];
  for (let i = 0; i < n; i += 3) {
    const i0 = index ? index.getX(i) : i, i1 = index ? index.getX(i + 1) : i + 1, i2 = index ? index.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(peau.matrixWorld);
    const dx = a.x - centre.x, dz = a.z - centre.z;
    if (dx * dx + dz * dz > r2) continue;
    b.fromBufferAttribute(pos, i1).applyMatrix4(peau.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(peau.matrixWorld);
    garde.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(garde, 3));
  g.computeBoundingSphere();
  // jamais ajoutée à la scène : sert seulement au raycast
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}

/** point du tracé à l'instant k (0 → 1), à vitesse régulière le long de la courbe */
function pointTrace(tr, c, k, sortie) {
  tr.courbe.getPointAt(k, sortie);
  return sortie;
}

/**
 * Tracé FIXE du laser, calculé une seule fois au chargement (toujours le même) :
 *  - il part de la gauche (zone vide), passe sous l'œil, remonte à sa droite,
 *    puis revient sur l'œil par derrière (par le haut, vu de la caméra) : la trace
 *    s'arrête sous la paupière du haut, discrète ;
 *  - il ne passe JAMAIS sur un obstacle (boutons, nez, chaussure, bouche, Barbie) et
 *    reste sur la plateforme. Si la forme exacte touche quelque chose, on essaie de
 *    petites variations et on garde la première qui passe.
 */
function choisirTrace(c, obstacles, camera, peau) {
  // directions de l'écran ramenées au sol : haut (vers le fond) et droite
  const H = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(1, 0, 0);
  if (camera) { H.applyQuaternion(camera.quaternion); D.applyQuaternion(camera.quaternion); }
  H.y = 0; H.normalize(); D.y = 0; D.normalize();
  const p = new THREE.Vector3(), v = new THREE.Vector3();
  const bord = new THREE.Box3().setFromObject(peau);           // reste sur la plateforme

  // grille au sol : cases interdites = sous un obstacle (forme réelle, + marge)
  const CASE = 0.04;
  const nx = Math.ceil((bord.max.x - bord.min.x) / CASE), nz = Math.ceil((bord.max.z - bord.min.z) / CASE);
  const interdit = new Uint8Array(nx * nz);
  const rc = Math.ceil(MARGE_OBSTACLE / CASE);
  function bloquer(x, z) {
    const cx = Math.floor((x - bord.min.x) / CASE), cz = Math.floor((z - bord.min.z) / CASE);
    for (let dz = -rc; dz <= rc; dz++) for (let dx = -rc; dx <= rc; dx++) {
      if (dx * dx + dz * dz > rc * rc) continue;
      const X = cx + dx, Z = cz + dz;
      if (X >= 0 && Z >= 0 && X < nx && Z < nz) interdit[Z * nx + X] = 1;
    }
  }
  for (const o of obstacles) {
    if (o.isBox3) {                    // obstacle donné par sa boîte (ex. le sparadrap)
      if (o.isEmpty()) continue;
      for (let x = o.min.x; x <= o.max.x; x += CASE / 2)
        for (let z = o.min.z; z <= o.max.z; z += CASE / 2) bloquer(x, z);
      continue;
    }
    // seulement la partie qui dépasse de la peau (pas la base qui s'y fond)
    o.updateMatrixWorld(true);
    let yMin = Infinity, yMax = -Infinity;
    o.traverse((m) => {
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        yMin = Math.min(yMin, v.y); yMax = Math.max(yMax, v.y);
      }
    });
    const seuil = yMin + (yMax - yMin) * 0.3;
    o.traverse((m) => {
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        if (v.y > seuil) bloquer(v.x, v.z);
      }
    });
  }
  const libre = (q) => {
    if (q.x < bord.min.x + MARGE_BORD || q.x > bord.max.x - MARGE_BORD ||
        q.z < bord.min.z + MARGE_BORD || q.z > bord.max.z - MARGE_BORD) return false;
    if (Math.hypot(q.x - c.x, q.z - c.z) < R_FIN - 0.04) return false;     // pas à travers l'œil
    return !interdit[Math.floor((q.z - bord.min.z) / CASE) * nx + Math.floor((q.x - bord.min.x) / CASE)];
  };

  let graine = 20271;                                          // hasard fixe : toujours le même tracé
  const hasard = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296;
  // point à (droite, haut) de l'œil, en mètres, vu de la caméra
  const ecran = (d, h) => new THREE.Vector3(c.x + D.x * d + H.x * h, c.y, c.z + D.z * d + H.z * h);

  // le parcours voulu (voir FORME), puis arrivée sur l'œil par le haut. On essaie des petites
  // variations de cette forme et on garde la première qui ne touche aucun obstacle.
  // starts on the left, passes around the black button on the right (underneath, then along its side
  // droit), remonte le long de la gauche de l'œil, passe au-dessus et entre par le haut
  const FORME = [[-1.45, 0.05], [-1.2, -0.8], [-0.6, -0.95], [-0.3, -0.5], [-0.5, 0.05], [-0.38, 0.55]];
  let meilleur = null, score = -Infinity;
  for (let essai = 0; essai < 1500 && score < 10; essai++) {
    const ampleur = essai === 0 ? 0 : Math.min(0.6, 0.05 + essai / 1500);    // d'abord la forme exacte
    const pts = FORME.map(([d, h]) => ecran(d + (hasard() - 0.5) * 2 * ampleur, h + (hasard() - 0.5) * 2 * ampleur));
    pts.push(ecran(0, R_FIN + 0.2), ecran(0, R_FIN));          // au-dessus de l'œil, puis entre par le haut
    const courbe = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    let touches = 0;
    for (let i = 0; i <= 200; i++) if (!libre(courbe.getPoint(i / 200, p))) touches++;
    const s = touches === 0 ? 10 : -touches;
    if (s > score) { score = s; meilleur = { courbe, longueur: courbe.getLength() }; }
  }
  if (score < 0) console.warn("Laser : aucun tracé ne contourne tous les obstacles");
  return meilleur;
}

// Ordre d'affichage du laser (faisceau, point d'impact, halo, fumée) : APRÈS les
// objets transparents de la scène (boutons, salive…). Sinon Three.js les trie par la
// position de leur centre : celui du faisceau est à la source, loin hors champ, donc
// il était dessiné en premier et les boutons le recouvraient même quand il passe
// devant. Le test de profondeur reste actif : un objet réellement devant le cache.
const ORDRE_LASER = 10;

function creerLaser(scene, peau, centreOeil, obstacles, camera) {
  const groupe = new THREE.Group();
  scene.add(groupe);

  // faisceau : 3 plans croisés avec le dégradé (même couleur sur tout le rayon)
  const matFaisceau = new THREE.MeshBasicMaterial({
    map: textureFaisceau(), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const plan = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const faisceau = new THREE.Group();
  faisceau.name = "faisceau";
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(plan, matFaisceau);
    m.rotation.y = (i * Math.PI) / 3;
    m.renderOrder = ORDRE_LASER;
    faisceau.add(m);
  }
  // petit point chaud au contact
  const impact = new THREE.Sprite(new THREE.SpriteMaterial({
    map: textureRonde("rgba(255,255,255,1)", "rgba(40,190,255,0)"), depthWrite: false, transparent: true,
    toneMapped: false }));
  // « lumière » : un halo bleu sur la peau autour de l'impact. Ce n'est pas
  // une vraie lampe : pas d'ombre, pas de reflet sur la cornée, rien à recalculer
  const lueur = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({
    map: textureLueur(), transparent: true, depthWrite: false, opacity: 0.55,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6 }));
  impact.renderOrder = lueur.renderOrder = ORDRE_LASER;
  groupe.add(faisceau, impact, lueur);

  // fumée : quelques petits nuages clairs qui montent et s'étalent
  const texFumee = textureRonde("rgba(215,208,202,0.8)", "rgba(215,208,202,0)");
  const fumees = Array.from({ length: NB_FUMEES }, () => {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texFumee, transparent: true, depthWrite: false, toneMapped: false }));
    f.visible = false;
    f.renderOrder = ORDRE_LASER;
    f.userData = { vie: 0, duree: 1, derive: new THREE.Vector3(), force: 1 };
    groupe.add(f);
    return f;
  });
  let prochaineFumee = 0;

  // brûlures (instances de petites taches sombres)
  // brûlures : plusieurs calques qui s'effacent chacun à leur rythme. Si on relance
  // le laser pendant que l'ancienne trace s'efface, la nouvelle se dessine par-dessus
  // sur un autre calque, sans effacer l'ancienne.
  const texBrulure = textureRonde("rgba(20,8,4,0.85)", "rgba(40,15,5,0)");
  const geoBrulure = new THREE.CircleGeometry(1, 16);
  const calques = Array.from({ length: 3 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      map: texBrulure, transparent: true, depthWrite: false, opacity: OPACITE_BRULURE,
      polygonOffset: true, polygonOffsetFactor: -4 });
    const mesh = new THREE.InstancedMesh(geoBrulure, mat, MAX_BRULURES);
    mesh.count = 0;
    mesh.frustumCulled = false;
    groupe.add(mesh);
    return { mesh, mat, fondu: 0 };
  });
  let calque = calques[0], brulures = calque.mesh;

  /** fait s'effacer les calques qui ne sont plus dessinés ; renvoie true s'il en reste */
  function effacerCalques(dt) {
    let reste = false;
    for (const c of calques) {
      if (c.mesh.count === 0 || (phase && c === calque)) continue;
      c.fondu += dt;
      const k = Math.max(0, 1 - c.fondu / 4);
      c.mat.opacity = OPACITE_BRULURE * k;
      if (k <= 0) c.mesh.count = 0;
      else reste = true;
    }
    return reste;
  }

  // le rayon ne touche que la peau ; son tracé évite les obstacles
  const zone = zoneDePeau(peau, centreOeil);
  const trace = choisirTrace(centreOeil, obstacles, camera, peau);
  const dureeBalayage = THREE.MathUtils.clamp(trace.longueur / VITESSE_LASER, 1.6, 3.4);

  const rayon = new THREE.Raycaster();
  const bas = new THREE.Vector3(0, -1, 0), haut = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), depart = new THREE.Vector3(), centre = new THREE.Vector3();
  const sol = new THREE.Vector3(), fin = new THREE.Vector3(), dir = new THREE.Vector3();
  const normale = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const axeZ = new THREE.Vector3(0, 0, 1), echelle = new THREE.Vector3();
  let phase = null, t = 0, temps = 0, aDernier = false, surPeau = false;
  const dernier = new THREE.Vector3();

  /** pose le point sur la peau et lit sa normale */
  function poser(point) {
    rayon.set(sol.set(point.x, 10, point.z), bas);
    const hit = rayon.intersectObject(zone, false)[0];
    surPeau = !!hit;
    if (hit) {
      point.y = hit.point.y;
      normale.copy(hit.face.normal);          // la zone est déjà en coordonnées monde
    }
    return point;
  }

  function bruler(point) {
    if (!surPeau) { aDernier = false; return; }   // jamais de trace dans le vide
    if (!aDernier) { dernier.copy(point); aDernier = true; tache(point); return; }
    // taches régulières le long du trajet depuis la dernière
    let d = dernier.distanceTo(point);
    while (d >= PAS_BRULURE && brulures.count < MAX_BRULURES) {
      dernier.lerp(point, PAS_BRULURE / d);
      tache(dernier);
      d = dernier.distanceTo(point);
    }
  }

  function tache(point) {
    if (brulures.count >= MAX_BRULURES) return;
    const s = 0.05 + Math.random() * 0.04;
    q.setFromUnitVectors(axeZ, normale);
    m4.compose(sol.copy(point).addScaledVector(normale, 0.004), q, echelle.set(s, s, s));
    brulures.setMatrixAt(brulures.count++, m4);
    brulures.instanceMatrix.needsUpdate = true;
  }

  function fumer(point, force) {
    const f = fumees.find((x) => !x.visible);
    if (!f) return;
    f.visible = true;
    f.position.copy(point);
    const u = f.userData;
    u.vie = 0;
    u.duree = 0.9 + Math.random() * 0.6;
    u.force = force;
    u.derive.set((Math.random() - 0.5) * 0.12, 0.3 + Math.random() * 0.2, (Math.random() - 0.5) * 0.12);
  }

  function animerFumees(dt) {
    let reste = false;
    for (const f of fumees) {
      if (!f.visible) continue;
      const u = f.userData;
      const k = (u.vie += dt) / u.duree;
      if (k >= 1) { f.visible = false; continue; }
      reste = true;
      f.position.addScaledVector(u.derive, dt);
      f.scale.setScalar(0.05 + k * 0.28);
      f.material.opacity = Math.sin(Math.PI * Math.min(1, k * 1.6)) * (1 - k) * 1.0 * u.force;
    }
    return reste;
  }

  function placerFaisceau(bout) {
    dir.copy(bout).sub(SOURCE);
    const longueur = dir.length();
    q.setFromUnitVectors(haut, dir.normalize());
    const largeur = 0.11 * (1 + Math.sin(temps * 60) * 0.1);
    faisceau.position.copy(SOURCE);
    faisceau.quaternion.copy(q);
    faisceau.scale.set(largeur, longueur, largeur);
  }

  groupe.visible = false;

  return {
    objet: groupe,
    courbe: trace.courbe,              // tracé au sol (pour l'outil d'analyse)
    source: SOURCE,
    get surOeil() { return phase === "oeil"; },
    /** affiche tout le laser le temps de compiler ses shaders (pas de freeze au 1er tir) */
    montrerPourCompiler(oui) {
      groupe.visible = faisceau.visible = impact.visible = lueur.visible = oui;
      fumees[0].visible = oui;
    },
    demarrer(pointOeil) {
      centre.copy(pointOeil);
      phase = "balayage"; t = 0;
      // un calque vide, sinon celui qui est le plus effacé ; l'ancienne trace continue de s'effacer
      calque = calques.find((c) => c.mesh.count === 0) ??
        calques.reduce((a, b) => (a.mat.opacity <= b.mat.opacity ? a : b));
      calque.mesh.count = 0;
      calque.fondu = 0;
      calque.mat.opacity = OPACITE_BRULURE;
      brulures = calque.mesh;
      aDernier = false;
      groupe.visible = true;
    },
    arreter() {
      if (phase && phase !== "depart") { phase = "depart"; t = 0; }
    },
    update(dt, pointOeil) {
      if (!phase) {
        if (!groupe.visible) return;
        const fumeeEnCours = animerFumees(dt);
        const traceEnCours = effacerCalques(dt);      // la trace s'efface doucement
        if (!traceEnCours && !fumeeEnCours) groupe.visible = false;
        return;
      }
      temps += dt; t += dt;
      animerFumees(dt);
      effacerCalques(dt);                // les anciennes traces continuent de s'effacer
      faisceau.visible = impact.visible = true;
      lueur.visible = phase === "balayage" || phase === "arrivee";

      if (phase === "balayage") {        // suit le tracé fixe jusqu'au-dessus de l'œil
        const k = Math.min(t / dureeBalayage, 1);
        poser(pointTrace(trace, centreOeil, k, p));
        bruler(p);
        if (k >= 1) { phase = "arrivee"; t = 0; depart.copy(p); }
      } else if (phase === "arrivee") {  // vire vers l'œil en brûlant jusqu'au bout
        const k = Math.min(t / DUREE_ARRIVEE, 1);
        p.lerpVectors(depart, pointOeil, k * k * (3 - 2 * k));
        bruler(poser(fin.copy(p)));
        if (k >= 1) phase = "oeil";
      } else if (phase === "oeil") {     // reste sur l'œil, avec un léger tremblement
        p.copy(pointOeil);
        p.x += Math.sin(temps * 37) * 0.008;
        p.z += Math.cos(temps * 29) * 0.008;
      } else if (phase === "depart") {   // le faisceau se rétracte vers la source
        const k = Math.min(t / DUREE_DEPART, 1);
        placerFaisceau(fin.copy(p).lerp(SOURCE, k));
        impact.visible = lueur.visible = false;
        if (k >= 1) { phase = null; calque.fondu = 0; faisceau.visible = false; }
        return;
      }

      placerFaisceau(p);
      const flicker = 0.85 + Math.random() * 0.3;
      impact.position.copy(p);
      impact.scale.setScalar((phase === "oeil" ? 0.05 : 0.1) * flicker);
      if (lueur.visible) {               // halo posé sur la peau, sous le point d'impact
        const surSol = phase === "arrivee" ? fin : p;
        lueur.position.copy(surSol).addScaledVector(normale, 0.006);
        lueur.quaternion.setFromUnitVectors(axeZ, normale);
        lueur.scale.setScalar(0.26 * (0.93 + flicker * 0.07));
      }
      prochaineFumee -= dt;              // fumée (plus forte sur l'œil)
      if (prochaineFumee <= 0) {
        fumer(phase === "arrivee" ? fin : p, phase === "oeil" ? 1 : 0.7);
        prochaineFumee = 0.06;
      }
    },
  };
}
