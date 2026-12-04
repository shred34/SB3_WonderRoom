// Pink sparadrap: black button toggles the animation like the others.
//   activer()    -> le sparadrap se décolle à moitié : dessous, un chewing-gum
//                   reste collé et s'étire entre la peau et le rabat
//   desactiver() -> le sparadrap se recolle (le chewing-gum s'écrase dessous)
// sparadrap.glb contient 3 clips : "Ouverture", "Vol_Boucle", "Fermeture".
// La mouche, la plaie et le jus de ce GLB sont passés sous la basket (chaussure.js) :
// ici on ne garde que les pistes du rabat.
// Le chewing-gum est fabriqué ici en code (flaque sur la peau, pâte sous le rabat,
// gros fils qui s'amincissent au milieu, fins filaments, poils noirs) et recalculé
// à chaque image d'après la position du rabat.
import * as THREE from "three";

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

export const REGLAGES_CHEWING_GUM = {
  // l'os du rabat auquel le chewing-gum est collé (Rabat_00 = charnière, Rabat_19 = bout) :
  // Rabat_06 est au repos près du milieu du pansement, sous la compresse
  os: "Rabat_06",
  couleur: "#ff2a85", // rose bonbon (paraît plus clair une fois éclairé)
  flaque: 0.14, // rayon de la flaque sur la peau (unités scène)
  epaisseurFlaque: 0.026,
  pate: 0.1, // rayon de la pâte collée sous le rabat
  epaisseurPate: 0.013,
  // gros fils : [rayon aux bouts, rayon au milieu], en unités scène
  fils: [
    [0.047, 0.015],
    [0.038, 0.012],
    [0.027, 0.0085],
  ],
  filaments: 5, // fils très fins en plus
  ondule: 0.004, // frémissement des fils quand c'est ouvert
  // poils noirs pris dans la gomme
  poils: 14,
  longueurPoils: [0.02, 0.045],
  epaisseurPoil: 0.0015,
};

/**
 * @param {object} gltf   résultat de GLTFLoader pour sparadrap.glb
 * @param {object} opts
 * @param {THREE.Object3D} [opts.peau]  maillage de peau : le sparadrap est posé dessus
 * @param {THREE.Mesh} [opts.chewingGum] le chewing-gum (rendu par creerChaussure)
 * @param {object} [opts.placement]     surcharge de PLACEMENT
 * @param {number} [opts.fondu]         durée des fondus entre clips (s)
 */
export function creerSparadrap(
  gltf,
  { peau = null, chewingGum = null, placement = {}, fondu = 0.3 } = {},
) {
  const p = { ...PLACEMENT, ...placement };
  const objet = gltf.scene;
  objet.name = "sparadrap_mouche";

  // si la mouche / la plaie / le jus n'ont pas été pris par la basket, on les retire
  for (const nom of ["Mouche", "Jus", "Plaie"])
    objet.getObjectByName(nom)?.removeFromParent();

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

  // le rabat sort des boîtes englobantes de la pose de repos
  objet.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  // ---- clips : seulement les pistes qui ont encore un objet (le rabat)
  const mixer = new THREE.AnimationMixer(objet);
  const action = (nom) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, nom);
    if (!clip) throw new Error(`Sparadrap : clip "${nom}" introuvable`);
    const c = clip.clone();
    c.tracks = c.tracks.filter((t) =>
      Boolean(
        objet.getObjectByName(
          THREE.PropertyBinding.parseTrackName(t.name).nodeName,
        ),
      ),
    );
    return mixer.clipAction(c);
  };
  const ouverture = action("Ouverture");
  const vol = action("Vol_Boucle");
  const fermeture = action("Fermeture");
  for (const a of [ouverture, fermeture]) {
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
  }
  vol.setLoop(THREE.LoopRepeat, Infinity);
  // dans "Fermeture", le rabat attendait que la mouche se pose (~1,2 s) : on saute ce temps
  const DEBUT_FERMETURE = 1.15;

  let courant = null;
  let etat = "ferme"; // 'ferme' | 'ouverture' | 'vol' | 'fermeture'

  function jouer(suivante, duree, debut = 0) {
    suivante.reset().setEffectiveWeight(1).play();
    suivante.time = debut;
    if (courant && courant !== suivante) {
      if (duree > 0) courant.crossFadeTo(suivante, duree, false);
      else courant.stop();
    }
    courant = suivante;
  }

  mixer.addEventListener("finished", (e) => {
    if (e.action === ouverture && etat === "ouverture") {
      jouer(vol, 0);
      etat = "vol";
    } else if (e.action === fermeture && etat === "fermeture") {
      etat = "ferme";
    }
  });

  // ---- chewing-gum collé sous le rabat
  // (l'ancien chewing-gum de la basket n'est plus utilisé)
  chewingGum?.removeFromParent();
  const gum = creerChewingGum(objet, peau);

  const api = {
    /** sons : (évènement) => {} avec "decolle" et "recolle" */
    surSon: null,
    objet,
    chewingGum: gum?.mesh ?? null,
    /**
     * À appeler APRÈS Scene3D.polirMateriaux() : le tissu du sparadrap reste
     * mat (le clearcoat le délave et efface les cœurs).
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
      gum?.finaliserMateriaux();
    },
    get etat() {
      return etat;
    },
    activer() {
      if (etat === "ouverture" || etat === "vol") return;
      jouer(ouverture, etat === "ferme" ? 0 : fondu);
      etat = "ouverture";
      api.surSon?.("decolle");
    },
    desactiver() {
      if (etat === "fermeture" || etat === "ferme") return;
      jouer(fermeture, fondu, DEBUT_FERMETURE);
      etat = "fermeture";
      api.surSon?.("recolle");
    },
    update(dt) {
      mixer.update(dt);
      gum?.update(dt);
    },
  };
  return api;
}

/**
 * Chewing-gum mâché collé sous le rabat, fabriqué en code (inspiré d'un chewing-gum
 * collé sous une semelle) : une flaque irrégulière sur la peau, une pâte écrasée
 * sous le rabat, 3 gros fils épais aux bouts et fins au milieu, quelques filaments
 * très fins, des poils noirs pris dedans. Tout est recalculé à chaque image.
 */
function creerChewingGum(objet, peau) {
  const R = REGLAGES_CHEWING_GUM;
  const os = objet.getObjectByName(R.os);
  if (!os) {
    console.warn(`Sparadrap : os "${R.os}" introuvable, pas de chewing-gum`);
    return null;
  }
  const numero = Number(R.os.split("_").pop());
  const nomOs = (i) => `Rabat_${String(i).padStart(2, "0")}`;
  const osAvant = objet.getObjectByName(nomOs(Math.max(0, numero - 1))) ?? os;
  const osApres = objet.getObjectByName(nomOs(numero + 1)) ?? os;

  // hasard reproductible : le même chewing-gum à chaque chargement
  let graine = 20261203;
  const alea = () =>
    ((graine = (graine * 16807) % 2147483647) - 1) / 2147483646;
  const entre = (a, b) => a + (b - a) * alea();

  // ---------- topologie (fixe) ----------
  const ANNEAUX = 9,
    SECTEURS = 36; // flaque et pâte
  const S = 36,
    K = 12; // fils : sections le long, côtés autour
  const fils = [
    ...R.fils.map(([bout, milieu]) => ({ bout, milieu, fin: false })),
    ...Array.from({ length: R.filaments }, () => ({
      bout: entre(0.0065, 0.011),
      milieu: entre(0.0028, 0.004),
      fin: true,
    })),
  ];
  // les gros fils sont bien écartés en largeur (comme deux ou trois fils séparés)
  const ecarts = [-0.6, 0.55, 0.05];
  fils.forEach((f, i) => {
    const e = f.fin ? entre(-0.7, 0.7) : ecarts[i % ecarts.length];
    f.base = [entre(-0.35, 0.35), e + entre(-0.1, 0.1)]; // dans la flaque (x rayon)
    f.haut = [entre(-0.3, 0.3), e * 0.8 + entre(-0.1, 0.1)]; // dans la pâte (x rayon)
    f.creux = f.fin ? entre(0.05, 0.2) : entre(0.0, 0.06); // les filaments pendent plus
    f.cote = entre(-1, 1) * (f.fin ? 0.12 : 0.04); // écart latéral au milieu
    f.phase = entre(0, 6.28);
    // irrégularités de la section, lissées le long du fil
    f.bosses = Array.from({ length: (S + 1) * K }, () => entre(-1, 1));
    for (let p = 0; p < 2; p++)
      for (let i = 1; i < S; i++)
        for (let k = 0; k < K; k++)
          f.bosses[i * K + k] =
            (f.bosses[(i - 1) * K + k] +
              f.bosses[i * K + k] * 2 +
              f.bosses[(i + 1) * K + k]) /
            4;
  });
  const blobIrr = () => {
    const t = Array.from({ length: SECTEURS }, () => entre(-1, 1));
    // contour doux : moyenne avec les voisins
    return t.map(
      (v, i) =>
        (t[(i + SECTEURS - 1) % SECTEURS] + v * 2 + t[(i + 1) % SECTEURS]) / 4,
    );
  };
  const flaqueIrr = blobIrr(),
    pateIrr = blobIrr();

  const nbBlob = (ANNEAUX + 1) * SECTEURS;
  const nbFil = (S + 1) * (K + 1);
  const total = 2 * nbBlob + fils.length * nbFil;
  const positions = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const index = [];
  const debutFlaque = 0,
    debutPate = nbBlob,
    debutFils = 2 * nbBlob;
  for (const d of [debutFlaque, debutPate])
    for (let i = 0; i < ANNEAUX; i++)
      for (let a = 0; a < SECTEURS; a++) {
        const a2 = (a + 1) % SECTEURS;
        const p = d + i * SECTEURS + a,
          q = d + i * SECTEURS + a2;
        index.push(p, p + SECTEURS, q, q, p + SECTEURS, q + SECTEURS);
      }
  fils.forEach((_, f) => {
    const d = debutFils + f * nbFil;
    for (let i = 0; i < S; i++)
      for (let k = 0; k < K; k++) {
        const p = d + i * (K + 1) + k;
        index.push(p, p + 1, p + K + 1, p + 1, p + K + 2, p + K + 1);
      }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(index);

  const matiere = new THREE.MeshPhysicalMaterial({
    name: "ChewingGum",
    side: THREE.DoubleSide,
  });
  const reglerMatiere = () => {
    Object.assign(matiere, {
      // glossy : surface lisse et vernie, reflets nets
      roughness: 0.18,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      sheen: 0.15,
      sheenRoughness: 0.5,
      envMapIntensity: 1.3,
      specularIntensity: 1,
      bumpScale: 0.35,
    });
    matiere.color.set(R.couleur);
    matiere.sheenColor.set("#ffc2dc");
    matiere.needsUpdate = true;
  };
  matiere.bumpMap = textureStries();
  reglerMatiere();
  const mesh = new THREE.Mesh(geo, matiere);
  mesh.name = "CHEWINGGUM";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  const parent = objet.parent ?? objet;
  parent.add(mesh);

  // ---------- poils ----------
  const PS = 4,
    PK = 3; // sections, côtés
  const poilsDef = Array.from({ length: R.poils }, () => {
    const ou = alea();
    return {
      // 55 % dans les gros fils, le reste dans la flaque et la pâte
      fil: ou < 0.55 ? Math.floor(alea() * R.fils.length) : ou < 0.85 ? -1 : -2,
      t: entre(0.08, 0.92),
      ang: entre(0, Math.PI * 2),
      rho: entre(0.15, 0.8),
      long: entre(R.longueurPoils[0], R.longueurPoils[1]),
      a: entre(-1, 1),
      b: entre(-1, 1),
      boucle: entre(-1, 1),
    };
  });
  const nbPoil = (PS + 1) * PK;
  const posPoils = new Float32Array(R.poils * nbPoil * 3);
  const indPoils = [];
  for (let h = 0; h < R.poils; h++)
    for (let i = 0; i < PS; i++)
      for (let k = 0; k < PK; k++) {
        const k2 = (k + 1) % PK,
          d = h * nbPoil;
        const p = d + i * PK + k,
          q = d + i * PK + k2;
        indPoils.push(p, q, p + PK, q, q + PK, p + PK);
      }
  const geoPoils = new THREE.BufferGeometry();
  geoPoils.setAttribute("position", new THREE.BufferAttribute(posPoils, 3));
  geoPoils.setIndex(indPoils);
  const matPoils = new THREE.MeshPhysicalMaterial({
    name: "Poils_chewing_gum",
  });
  const reglerPoils = () => {
    Object.assign(matPoils, {
      roughness: 0.3,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.8,
    });
    matPoils.color.set(0x070606);
    matPoils.needsUpdate = true;
  };
  reglerPoils();
  const poils = R.poils ? new THREE.Mesh(geoPoils, matPoils) : null;
  if (poils) {
    poils.name = "CHEWINGGUM_poils";
    poils.frustumCulled = false;
    mesh.add(poils); // caché avec le chewing-gum
  }

  // ---------- état ----------
  const A = new THREE.Vector3(),
    nPeau = new THREE.Vector3(0, 1, 0);
  const P = new THREE.Vector3();
  let ancre = false,
    temps = 0;
  let ecartRepos = null; // distance peau -> dessous du rabat quand il est collé (mesurée)
  const poseAncrage = new THREE.Matrix4(); // où était le sparadrap lors de l'ancrage
  const bx = new THREE.Vector3(),
    bz = new THREE.Vector3();
  const tangente = new THREE.Vector3(),
    largeur = new THREE.Vector3(),
    normaleRabat = new THREE.Vector3();
  const q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    w = new THREE.Vector3();
  // centres et repères des fils (pour accrocher les poils)
  const centres = fils.map(() =>
    Array.from({ length: S + 1 }, () => new THREE.Vector3()),
  );
  const tangentes = fils.map(() =>
    Array.from({ length: S + 1 }, () => new THREE.Vector3()),
  );
  const normales = fils.map(() =>
    Array.from({ length: S + 1 }, () => new THREE.Vector3()),
  );
  const binormales = fils.map(() =>
    Array.from({ length: S + 1 }, () => new THREE.Vector3()),
  );
  const rayons = fils.map(() => new Float32Array(S + 1));

  function ancrer() {
    objet.updateMatrixWorld(true);
    os.getWorldPosition(A);
    if (peau) {
      const t = new THREE.Raycaster(
        A.clone().setY(A.y + 2),
        new THREE.Vector3(0, -1, 0),
      ).intersectObject(peau, false)[0];
      if (t) {
        A.copy(t.point);
        nPeau.copy(t.face.normal).transformDirection(peau.matrixWorld);
        if (nPeau.y < 0) nPeau.negate();
      }
    }
    ancre = true;
  }

  const ecrire = (n, p) => positions.set([p.x, p.y, p.z], n * 3);

  /** dôme irrégulier (flaque ou pâte) : centre, axes du plan, normale, rayon, épaisseur */
  function dome(debut, c, e1, e2, n, rayon, epaisseur, irr) {
    for (let i = 0; i <= ANNEAUX; i++) {
      const rho = i / ANNEAUX;
      const h =
        epaisseur * Math.pow(Math.max(0, 1 - rho * rho), 0.55) -
        (i === ANNEAUX ? 0.0015 : 0);
      for (let a = 0; a < SECTEURS; a++) {
        const ang = (a / SECTEURS) * Math.PI * 2;
        const r = rayon * rho * (1 + 0.2 * irr[a]);
        v.copy(c)
          .addScaledVector(e1, Math.cos(ang) * r)
          .addScaledVector(e2, Math.sin(ang) * r)
          .addScaledVector(n, h);
        ecrire(debut + i * SECTEURS + a, v);
        uvs.set([a / SECTEURS, rho * 2], (debut + i * SECTEURS + a) * 2);
      }
    }
  }

  function majPoils(ouvert) {
    if (!poils) return;
    const dir = new THREE.Vector3(),
      cote = new THREE.Vector3(),
      o = new THREE.Vector3(),
      T = new THREE.Vector3();
    const racine = new THREE.Vector3(),
      p1 = new THREE.Vector3(),
      p2 = new THREE.Vector3();
    const pt = new THREE.Vector3(),
      seg = new THREE.Vector3(),
      u1 = new THREE.Vector3(),
      u2 = new THREE.Vector3();
    poilsDef.forEach((h, n) => {
      if (h.fil >= 0) {
        const i = Math.round(h.t * S);
        o.copy(normales[h.fil][i])
          .multiplyScalar(Math.cos(h.ang))
          .addScaledVector(binormales[h.fil][i], Math.sin(h.ang));
        T.copy(tangentes[h.fil][i]);
        racine
          .copy(centres[h.fil][i])
          .addScaledVector(o, rayons[h.fil][i] * 0.5);
      } else {
        const flaque = h.fil === -1;
        const c = flaque ? A : P;
        const e1 = flaque ? bx : tangente,
          e2 = flaque ? bz : largeur;
        const nn = flaque ? nPeau : v.copy(normaleRabat).negate();
        const rayon = (flaque ? R.flaque : R.pate) * h.rho;
        T.copy(e1)
          .multiplyScalar(Math.cos(h.ang))
          .addScaledVector(e2, Math.sin(h.ang));
        racine.copy(c).addScaledVector(T, rayon).addScaledVector(nn, 0.004);
        o.copy(nn).addScaledVector(T, 0.7).normalize();
      }
      // un poil pris dans la gomme est surtout tiré dans le sens du fil
      dir
        .copy(o)
        .multiplyScalar(h.fil >= 0 ? 0.45 : 1)
        .addScaledVector(T, h.a * (h.fil >= 0 ? 1.6 : 0.9));
      cote.crossVectors(o, T);
      if (cote.lengthSq() < 1e-8) cote.set(1, 0, 0);
      cote.normalize();
      dir.addScaledVector(cote, h.b * 0.5).normalize();
      const long = h.long * (0.15 + 0.85 * ouvert); // rentrés quand ça se referme
      p1.copy(racine)
        .addScaledVector(dir, long * 0.5)
        .addScaledVector(cote, h.boucle * long * 0.45);
      p2.copy(racine)
        .addScaledVector(dir, long * 0.9)
        .addScaledVector(cote, -h.boucle * long * 0.15);
      racine.addScaledVector(dir, -0.003); // le pied est dans la gomme
      for (let i = 0; i <= PS; i++) {
        const t = i / PS;
        // Bézier quadratique racine -> p1 -> p2
        pt.copy(racine)
          .multiplyScalar((1 - t) * (1 - t))
          .addScaledVector(p1, 2 * t * (1 - t))
          .addScaledVector(p2, t * t);
        seg
          .copy(p1)
          .sub(racine)
          .multiplyScalar(2 * (1 - t))
          .addScaledVector(v.copy(p2).sub(p1), 2 * t)
          .normalize();
        u1.crossVectors(seg, cote);
        if (u1.lengthSq() < 1e-8) u1.set(0, 1, 0).cross(seg);
        u1.normalize();
        u2.crossVectors(seg, u1);
        const r = R.epaisseurPoil * (1 - 0.55 * t);
        for (let k = 0; k < PK; k++) {
          const ang = (k / PK) * Math.PI * 2;
          w.copy(pt)
            .addScaledVector(u1, Math.cos(ang) * r)
            .addScaledVector(u2, Math.sin(ang) * r);
          posPoils.set([w.x, w.y, w.z], (n * nbPoil + i * PK + k) * 3);
        }
      }
    });
    geoPoils.attributes.position.needsUpdate = true;
    geoPoils.computeVertexNormals();
  }

  return {
    mesh,
    poils,
    finaliserMateriaux() {
      // après polirMateriaux : on remet les réglages de la gomme (glossy, rose bonbon)
      reglerMatiere();
      reglerPoils();
    },
    update(dt) {
      temps += dt;
      objet.updateMatrixWorld(true);
      // sparadrap déplacé depuis l'ancrage (ex. recalé sur la peau) : on ré-ancre
      if (ancre && !poseAncrage.equals(objet.matrixWorld)) {
        ancre = false;
        ecartRepos = null;
      }
      if (!ancre) {
        ancrer();
        poseAncrage.copy(objet.matrixWorld);
      }
      // repère du rabat à l'endroit du chewing-gum
      os.getWorldPosition(P);
      osAvant.getWorldPosition(tangente);
      osApres.getWorldPosition(v);
      tangente.subVectors(v, tangente).normalize();
      objet.getWorldQuaternion(q);
      largeur.set(0, 0, 1).applyQuaternion(q);
      normaleRabat.crossVectors(largeur, tangente).normalize();
      largeur.crossVectors(tangente, normaleRabat);
      P.addScaledVector(normaleRabat, -0.004); // sous le rabat
      // repère de la flaque, à plat sur la peau
      bx.set(1, 0, 0).applyQuaternion(q);
      bx.addScaledVector(nPeau, -bx.dot(nPeau)).normalize();
      bz.crossVectors(bx, nPeau);

      const L = P.distanceTo(A);
      // l'écart au repos dépend de la pose sur la peau (plateforme bombée) : on le mesure
      // à la 1re image, sparadrap fermé, et on ne compte que ce qui est en plus
      if (ecartRepos === null) ecartRepos = L;
      const decolle = L - ecartRepos;
      if (decolle < 0.008) {
        mesh.visible = false; // fermé : rien ne doit traverser le sparadrap
        return;
      }
      mesh.visible = true;
      // les fils s'amincissent quand on tire (volume à peu près conservé)
      const amincir = THREE.MathUtils.clamp(Math.sqrt(0.1 / L), 0.5, 1.3);
      // presque fermé : tout s'aplatit sous le rabat (épaisseurs, fils, poils)
      const ouvert = THREE.MathUtils.clamp((decolle - 0.008) / 0.07, 0, 1);
      const ecrase = 0.12 + 0.88 * ouvert;

      dome(
        debutFlaque,
        A,
        bx,
        bz,
        nPeau,
        R.flaque,
        R.epaisseurFlaque * ecrase,
        flaqueIrr,
      );
      v.copy(normaleRabat).negate();
      dome(
        debutPate,
        P,
        tangente,
        largeur,
        v,
        R.pate * (0.7 + 0.3 * ouvert),
        R.epaisseurPate * ecrase,
        pateIrr,
      );

      const Ai = new THREE.Vector3(),
        Pi = new THREE.Vector3(),
        C = new THREE.Vector3();
      const lat = new THREE.Vector3(),
        N = new THREE.Vector3(),
        B = new THREE.Vector3(),
        T = new THREE.Vector3();
      fils.forEach((f, fi) => {
        Ai.copy(A)
          .addScaledVector(bx, f.base[0] * R.flaque)
          .addScaledVector(bz, f.base[1] * R.flaque)
          .addScaledVector(nPeau, 0.004);
        Pi.copy(P)
          .addScaledVector(tangente, f.haut[0] * R.pate)
          .addScaledVector(largeur, f.haut[1] * R.pate)
          .addScaledVector(normaleRabat, -0.004);
        lat.subVectors(Pi, Ai).cross(bz);
        if (lat.lengthSq() < 1e-10) lat.copy(bx);
        lat.normalize();
        // point de contrôle : affaissé vers le bas, un peu écarté sur le côté, qui frémit
        C.addVectors(Ai, Pi).multiplyScalar(0.5);
        C.y -= f.creux * L;
        C.addScaledVector(bz, f.cote * L).addScaledVector(
          lat,
          R.ondule * ouvert * Math.sin(temps * 6 + f.phase),
        );
        const ctr = centres[fi];
        for (let i = 0; i <= S; i++) {
          const t = i / S;
          ctr[i]
            .copy(Ai)
            .multiplyScalar((1 - t) * (1 - t))
            .addScaledVector(C, 2 * t * (1 - t))
            .addScaledVector(Pi, t * t);
          // épais aux bouts, fin au milieu, et évasé là où il rejoint la flaque / la pâte
          const m = f.milieu * amincir;
          let r = m + (f.bout - m) * Math.pow(Math.abs(2 * t - 1), 2.4);
          if (t < 0.14) r += f.bout * 0.9 * (1 - t / 0.14) ** 2;
          if (t > 0.9) r += f.bout * 0.5 * ((t - 0.9) / 0.1) ** 2;
          rayons[fi][i] = r * (0.2 + 0.8 * ouvert);
        }
        const d = debutFils + fi * nbFil;
        for (let i = 0; i <= S; i++) {
          T.subVectors(
            ctr[Math.min(S, i + 1)],
            ctr[Math.max(0, i - 1)],
          ).normalize();
          N.copy(bz).addScaledVector(T, -bz.dot(T));
          if (N.lengthSq() < 1e-8) N.copy(bx);
          N.normalize();
          B.crossVectors(T, N);
          tangentes[fi][i].copy(T);
          normales[fi][i].copy(N);
          binormales[fi][i].copy(B);
          for (let k = 0; k <= K; k++) {
            const ang = (k / K) * Math.PI * 2;
            const r = rayons[fi][i] * (1 + 0.22 * f.bosses[i * K + (k % K)]);
            v.copy(ctr[i])
              .addScaledVector(N, Math.cos(ang) * r)
              .addScaledVector(B, Math.sin(ang) * r * 0.85);
            ecrire(d + i * (K + 1) + k, v);
            uvs.set([k / K, (i / S) * L * 14], (d + i * (K + 1) + k) * 2);
          }
        }
      });
      geo.attributes.position.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
      geo.computeVertexNormals();
      majPoils(ouvert);
      // positions calculées en coordonnées monde
      mesh.matrix.copy(parent.matrixWorld).invert();
      mesh.matrixWorldNeedsUpdate = true;
    },
  };
}

/** relief de la gomme : fines stries dans le sens de l'étirement */
function textureStries() {
  const T = 128;
  const c = document.createElement("canvas");
  c.width = c.height = T;
  const g = c.getContext("2d");
  const img = g.createImageData(T, T);
  // une valeur par colonne (autour du fil), lissée, + un léger grain
  let col = Array.from({ length: T }, () => Math.random());
  for (let p = 0; p < 2; p++)
    col = col.map((x, i) => (col[(i + T - 1) % T] + x + col[(i + 1) % T]) / 3);
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const val =
        90 +
        col[x] * 120 +
        Math.sin(y * 0.4 + col[x] * 9) * 12 +
        Math.random() * 14;
      const i = (y * T + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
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
