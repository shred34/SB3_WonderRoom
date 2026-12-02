// L'œil (oeil_scene.glb, exporté de Blender par creer_oeil.py) + le laser (en code).
//   activer()    : l'œil s'ouvre, regarde autour de lui (et cligne), puis le laser
//                  arrive d'une source fixe hors champ, balaie la peau en la
//                  noircissant (fumée), et finit sur l'œil, qui noircit
//   desactiver() : le laser repart, l'œil se ferme
// Chaque appel réagit tout de suite, même au milieu d'une animation.
import * as THREE from "three";

const DUREE_REGARD = 1.6;       // l'œil regarde autour avant le laser (s)
const RAYON_GLOBE = 0.2805;     // rayon du globe (creer_oeil.py)
const ANGLE_REGARD = THREE.MathUtils.degToRad(35);   // au repos, regarde vers la caméra

/** poids des shape keys successives (ouvert_1 ... ouvert_4) pour une ouverture 0..1 */
function poids(valeur, nb) {
  const w = new Array(nb).fill(0);
  const x = Math.min(Math.max(valeur, 0), 1) * nb;
  const i = Math.floor(x), f = x - i;
  if (i >= nb) w[nb - 1] = 1;
  else {
    if (i >= 1) w[i - 1] = 1 - f;
    w[i] = f;
  }
  return w;
}

export function creerOeil(gltf, { scene, peau }) {
  const racine = gltf.scene;
  const globe = racine.getObjectByName("oeil_globe");
  const paupieres = [];
  racine.traverse((o) => {
    if (o.isMesh && o.morphTargetDictionary && "ouvert_1" in o.morphTargetDictionary) paupieres.push(o);
  });

  // matériaux du globe : copiés pour pouvoir les noircir sans toucher aux autres
  const matsGlobe = [];
  globe.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    matsGlobe.push({ m: o.material, couleur: o.material.color.clone() });
  });
  const NOIR = new THREE.Color(0.10, 0.06, 0.05);
  const qRepos = globe.quaternion.clone();
  const dirIris = new THREE.Vector3(0, Math.cos(ANGLE_REGARD), Math.sin(ANGLE_REGARD));

  const laser = creerLaser(scene, peau);

  let etat = "repos";             // repos | ouverture | regard | laser | fermeture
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

  return {
    activer() {
      if (etat === "repos" || etat === "fermeture") { etat = "ouverture"; t = 0; }
    },
    desactiver() {
      if (etat !== "repos" && etat !== "fermeture") { etat = "fermeture"; t = 0; laser.arreter(); }
    },
    get etat() { return etat; },
    update(dt) {
      t += dt; temps += dt;

      // --- enchaînement ---
      if (etat === "ouverture" && ouverture > 0.97) { etat = "regard"; t = 0; }
      if (etat === "regard" && t > DUREE_REGARD) { etat = "laser"; t = 0; laser.demarrer(pointOeil()); }
      if (etat === "fermeture" && ouverture < 0.02) etat = "repos";

      // --- ouverture des paupières (fluide) ---
      const ouvert = etat === "ouverture" || etat === "regard" || etat === "laser";
      let cibleOuv = ouvert ? 1 : 0;
      if (laser.surOeil) cibleOuv = 0.78 + 0.06 * Math.sin(temps * 21);       // plisse sous le laser
      ouverture += (cibleOuv - ouverture) * (1 - Math.exp(-dt * (cibleOuv > ouverture ? 5 : 8)));

      // --- clignements quand l'œil est ouvert ---
      let o = ouverture;
      if (etat === "regard" || etat === "laser") {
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
      if (laser.surOeil) {
        regardCible.set(-0.22 + Math.sin(temps * 31) * 0.03, 0.12 + Math.sin(temps * 27) * 0.03);
      } else if (etat === "regard" || etat === "laser") {
        prochainRegard -= dt;
        if (prochainRegard <= 0) {
          regardCible.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.7);
          prochainRegard = 0.45 + Math.random() * 0.9;
        }
      } else {
        regardCible.set(0, 0);
      }
      regard.lerp(regardCible, 1 - Math.exp(-dt * 10));
      euler.set(regard.x, regard.y, 0);
      globe.quaternion.copy(qRepos).multiply(qRegard.setFromEuler(euler));

      // --- l'œil noircit sous le laser, puis récupère ---
      brule = laser.surOeil ? Math.min(1, brule + dt / 3) : Math.max(0, brule - dt / 4);
      for (const { m, couleur } of matsGlobe) m.color.copy(couleur).lerp(NOIR, brule * 0.85);

      laser.update(dt, pointOeil());
    },
  };
}

// =============================================================================
// LE LASER : source fixe hors champ, balaie la peau (brûlures + fumée), puis l'œil
// =============================================================================
const SOURCE = new THREE.Vector3(-4.5, 7.5, -4.0);   // hors champ, en haut à gauche
const DUREE_BALAYAGE = 1.9, DUREE_ARRIVEE = 0.45, DUREE_DEPART = 0.35;
const MAX_BRULURES = 160;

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

function creerLaser(scene, peau) {
  const groupe = new THREE.Group();
  scene.add(groupe);

  // faisceau : un cœur blanc + un halo rouge (additif)
  const cylindre = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0);
  const coeur = new THREE.Mesh(cylindre, new THREE.MeshBasicMaterial({ color: 0xfff2f0 }));
  const halo = new THREE.Mesh(cylindre, new THREE.MeshBasicMaterial({
    color: 0xff2a10, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  const impact = new THREE.Sprite(new THREE.SpriteMaterial({
    map: textureRonde("rgba(255,240,220,1)", "rgba(255,40,10,0)"), blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true }));
  const lumiere = new THREE.PointLight(0xff3010, 0, 1.6);
  groupe.add(coeur, halo, impact, lumiere);

  // brûlures sur la peau (instances de petites taches sombres)
  const matBrulure = new THREE.MeshBasicMaterial({
    map: textureRonde("rgba(20,8,4,0.85)", "rgba(40,15,5,0)"), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4 });
  const brulures = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), matBrulure, MAX_BRULURES);
  brulures.count = 0;
  brulures.frustumCulled = false;
  groupe.add(brulures);

  // fumée
  const matFumee = new THREE.SpriteMaterial({
    map: textureRonde("rgba(90,85,80,0.55)", "rgba(90,85,80,0)"), transparent: true, depthWrite: false });
  const fumees = Array.from({ length: 40 }, () => {
    const s = new THREE.Sprite(matFumee.clone());
    s.visible = false;
    s.userData = { vie: 0 };
    groupe.add(s);
    return s;
  });

  const rayon = new THREE.Raycaster();
  const bas = new THREE.Vector3(0, -1, 0);
  const haut = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), depart = new THREE.Vector3(), centre = new THREE.Vector3();
  const normale = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const axeZ = new THREE.Vector3(0, 0, 1), echelle = new THREE.Vector3();
  let phase = null, t = 0, temps = 0, a0 = 0, prochaineBrulure = 0, prochaineFumee = 0, fondu = 0;

  function surPeau(point) {           // pose le point sur la peau (et lit sa normale)
    rayon.set(new THREE.Vector3(point.x, 10, point.z), bas);
    const hit = rayon.intersectObject(peau, false)[0];
    if (hit) {
      point.y = hit.point.y;
      normale.copy(hit.face.normal).transformDirection(peau.matrixWorld);
    }
    return point;
  }

  function brule(point) {
    if (brulures.count >= MAX_BRULURES) return;
    const s = 0.05 + Math.random() * 0.05;
    q.setFromUnitVectors(axeZ, normale);
    m4.compose(point.clone().addScaledVector(normale, 0.004), q, echelle.set(s, s, s));
    brulures.setMatrixAt(brulures.count++, m4);
    brulures.instanceMatrix.needsUpdate = true;
  }

  function fume(point, force) {
    const s = fumees.find((f) => !f.visible);
    if (!s) return;
    s.visible = true;
    s.position.copy(point);
    s.userData = { vie: 0, duree: 1.0 + Math.random() * 0.6, derive: new THREE.Vector3(
      (Math.random() - 0.5) * 0.15, 0.35 + Math.random() * 0.2, (Math.random() - 0.5) * 0.15), force };
  }

  function placerFaisceau(fin, longueurDepuisSource = 1) {
    const dir = fin.clone().sub(SOURCE);
    const longueur = dir.length() * longueurDepuisSource;
    q.setFromUnitVectors(haut, dir.normalize());
    const vibre = 1 + Math.sin(temps * 60) * 0.12;
    for (const [m, r] of [[coeur, 0.011], [halo, 0.045 * vibre]]) {
      m.position.copy(SOURCE);
      m.quaternion.copy(q);
      m.scale.set(r, longueur, r);
    }
  }

  groupe.visible = false;

  return {
    get surOeil() { return phase === "oeil"; },
    demarrer(pointOeil) {
      centre.copy(pointOeil);
      a0 = Math.random() * Math.PI * 2;
      phase = "balayage"; t = 0; fondu = 0;
      brulures.count = 0;
      matBrulure.opacity = 1;
      groupe.visible = true;
    },
    arreter() {
      if (phase && phase !== "depart") { phase = "depart"; t = 0; }
    },
    update(dt, pointOeil) {
      temps += dt; t += dt;

      // la fumée et l'effacement des brûlures continuent après le laser
      for (const s of fumees) {
        if (!s.visible) continue;
        const u = (s.userData.vie += dt) / s.userData.duree;
        if (u >= 1) { s.visible = false; continue; }
        s.position.addScaledVector(s.userData.derive, dt);
        const taille = 0.06 + u * 0.32;
        s.scale.set(taille, taille, taille);
        s.material.opacity = (1 - u) * 0.6 * s.userData.force;
      }
      if (!phase) {
        if (brulures.count > 0) {           // les brûlures s'effacent doucement
          fondu += dt;
          matBrulure.opacity = Math.max(0, 1 - fondu / 4);
          if (fondu > 4) { brulures.count = 0; groupe.visible = fumees.some((f) => f.visible); }
        }
        coeur.visible = halo.visible = impact.visible = false;
        lumiere.intensity = 0;
        return;
      }
      coeur.visible = halo.visible = impact.visible = true;

      if (phase === "balayage") {          // tourne sur la peau en se rapprochant de l'œil
        const k = Math.min(t / DUREE_BALAYAGE, 1);
        const ang = a0 + k * Math.PI * 1.7;
        const r = 0.95 + (0.42 - 0.95) * k;
        surPeau(p.set(centre.x + Math.cos(ang) * r, centre.y, centre.z + Math.sin(ang) * r));
        prochaineBrulure -= dt;
        if (prochaineBrulure <= 0) { brule(p); prochaineBrulure = 0.022; }
        if (k >= 1) { phase = "arrivee"; t = 0; depart.copy(p); }
      } else if (phase === "arrivee") {    // saute sur l'œil
        const k = Math.min(t / DUREE_ARRIVEE, 1);
        p.lerpVectors(depart, pointOeil, k * k * (3 - 2 * k));
        if (k >= 1) phase = "oeil";
      } else if (phase === "oeil") {       // reste sur l'œil, avec un léger tremblement
        p.copy(pointOeil).add(new THREE.Vector3(Math.sin(temps * 37), 0, Math.cos(temps * 29)).multiplyScalar(0.008));
      }

      if (phase === "depart") {            // le faisceau se rétracte vers la source
        const k = Math.min(t / DUREE_DEPART, 1);
        const fin = p.clone().lerp(SOURCE, k);
        placerFaisceau(fin);
        impact.visible = false;
        lumiere.intensity = 0;
        if (k >= 1) { phase = null; fondu = 0; }
        return;
      }

      placerFaisceau(p);
      const flicker = 0.85 + Math.random() * 0.3;
      impact.position.copy(p);
      impact.scale.setScalar(0.22 * flicker);
      lumiere.position.copy(p).addScaledVector(normale, 0.08);
      lumiere.intensity = 3.5 * flicker;
      prochaineFumee -= dt;
      if (prochaineFumee <= 0) { fume(p, phase === "oeil" ? 1 : 0.7); prochaineFumee = 0.05; }
    },
  };
}
