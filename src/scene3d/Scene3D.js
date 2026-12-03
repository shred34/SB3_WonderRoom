// Scène 3D : plateforme de peau, chaussure + chewing-gum, 6 boutons.
// Aucun import Firebase ici : App.js pilote la scène avec les méthodes publiques.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { creerChaussure } from "./chaussure.js";
import { creerCrasseChaussure } from "./crasse.js";
import { creerBoutons } from "./boutons.js";
import { creerNez } from "./nez.js";
import { creerBarbie } from "./barbie.js";
import { creerBouche, REGLAGES_BOUCHE } from "./bouche.js";
import { DEPLACEMENTS } from "./deplacements.js";
import { creerOeil } from "./oeil.js";
import { creerSparadrap, PLACEMENT as PLACEMENT_SPARADRAP } from "./sparadrap.js";

// nez_scene.glb : nez (scan "Nose" par tracyn198, Sketchfab, CC-BY 4.0), souflet,
// morve, poils — exporté de Blender par creer_nez.py / refaire_morve.py
// barbie.glb : la Barbie et son animation (posée sur la plateforme par sol.js)
// bouche_crachat.glb : bouche d'ado + appareil dentaire, clip "crachat" (incrustée par bouche.js)
// oeil_scene.glb : l'œil (creer_oeil.py), déjà placé sur la plateforme ; le laser est en code (oeil.js)
// sparadrap_mouche.glb : sparadrap rose + mouche, clips Ouverture / Vol_Boucle / Fermeture
//   (posé sur la peau par sparadrap.js, réglages dans PLACEMENT)
const MODELES = [
  "/plateforme_web.glb",
  "/chaussure.glb",
  "/boutons.glb",
  "/nez_scene.glb",
  "/barbie.glb",
  "/bouche_crachat.glb",
  "/oeil_scene.glb",
  "/sparadrap.glb",
];

// Caméra reprise telle quelle de plateforme_peau_v2.blend (objet "Camera") :
// orthographique, ortho_scale 6, rendu 1200 x 800 -> cadre de 6 x 4 unités.
// Valeurs en coordonnées Blender (Z en haut), converties plus bas.
const CAMERA = {
  positionBlender: [3.84947, -8.0295, 5.88096], // x, y, z
  rotationBlender: [0.866467, 0.445792, 0.102814, 0.199836], // w, x, y, z
  largeur: 6,
  hauteur: 4,
};

// Blender (Z en haut) -> Three.js (Y en haut) : rotation de -90° autour de X.
// Les caméras regardent vers -Z dans les deux logiciels, donc seule la
// rotation du monde s'applique.
function cameraDepuisBlender(camera) {
  const [x, y, z] = CAMERA.positionBlender;
  camera.position.set(x, z, -y);
  const [w, qx, qy, qz] = CAMERA.rotationBlender;
  const monde = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI / 2,
  );
  camera.quaternion.copy(monde.multiply(new THREE.Quaternion(qx, qy, qz, w)));
}

// poils de la plateforme visibles ou non (ceux du nez sont toujours là)
const POILS_PLATEFORME = false;

// de combien la chaussure (+ chewing-gum + crasse) est poussée vers le coin (0 = place d'origine)
const DEPLACEMENT_CHAUSSURE = 0.35;

// quel bouton correspond à quelle animation
// marche / arrêt : le bouton reste enfoncé tant que l'animation est active
// barbie : 1er clic = elle se retourne et plante son canon, 2e clic = retour à l'envers
const BOUTON_DE = {
  chaussure: "rose",
  nez: "jaune",
  barbie: "orange",
  bouche: "rouge",
  oeil: "bleu",
  sparadrap: "noir", // (App.js : le bouton noir pilote le sparadrap)
};

export default class Scene3D {
  /** @param {HTMLElement} container élément (avec une taille CSS) où dessiner */
  constructor(container) {
    this.container = container;
    this.onBoutonClique = null; // (nom) => {} : rose, noir, orange, jaune, rouge, bleu
    this.animations = {}; // nom -> contrôleur (activer / desactiver)
    this.voulu = {
      chaussure: false,
      nez: false,
      barbie: false,
      bouche: false,
      oeil: false,
      sparadrap: false,
    }; // état demandé, même avant la fin du chargement
    this.boutons = null;
    this.detruit = false;

    // alpha : le fond de la page (dégradé de style.css) se voit derrière la scène
    this.rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.rendu.setClearColor(0x000000, 0);
    this.rendu.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.rendu.toneMapping = THREE.AgXToneMapping;
    this.rendu.toneMappingExposure = 1.15;
    this.rendu.outputColorSpace = THREE.SRGBColorSpace;
    this.rendu.shadowMap.enabled = true;
    this.rendu.shadowMap.type = THREE.PCFSoftShadowMap;
    this.rendu.domElement.style.display = "block";
    this.rendu.domElement.style.touchAction = "none";
    container.appendChild(this.rendu.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = null; // transparent : le fond vient de style.css

    // caméra fixe, orthographique, comme dans Blender
    this.camera = new THREE.OrthographicCamera(-3, 3, 2, -2, 0.1, 100);
    cameraDepuisBlender(this.camera);

    this.creerLumieres();

    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(container);
    this.redimensionner();

    this.horloge = new THREE.Timer();
    this.rendu.setAnimationLoop(() => this.boucle());

    /** promesse résolue quand les modèles sont affichés */
    this.pret = this.charger();
  }

  // ------------------------------ méthodes publiques ------------------------------

  /** Démarre (actif = true) ou arrête (false) une animation. Ex : "chaussure". */
  setAnimation(nom, actif) {
    if (!(nom in this.voulu))
      return console.warn(`Animation inconnue : ${nom}`);
    this.voulu[nom] = Boolean(actif);
    // le bouton qui pilote l'animation reste enfoncé tant qu'elle est active
    const bouton = BOUTON_DE[nom];
    if (bouton) this.boutons?.setEnfonce(bouton, this.voulu[nom]);
    const anim = this.animations[nom];
    if (!anim) return;
    this.voulu[nom] ? anim.activer() : anim.desactiver();
  }

  basculerAnimation(nom) {
    this.setAnimation(nom, !this.voulu[nom]);
  }

  estActive(nom) {
    return Boolean(this.voulu[nom]);
  }

  /** Joue l'enfoncement d'un bouton sans clic (ex. déclenché à distance). */
  appuyerBouton(nom) {
    this.boutons?.appuyer(nom);
  }

  dispose() {
    if (this.detruit) return;
    this.detruit = true;
    this.rendu.setAnimationLoop(null);
    this.observateur.disconnect();
    this.boutons?.dispose();
    this.liberer(this.scene);
    this.environnement.dispose();
    this.rendu.dispose();
    this.rendu.forceContextLoss();
    this.rendu.domElement.remove();
  }

  // ------------------------------------ interne -----------------------------------
  creerLumieres() {
    const pmrem = new THREE.PMREMGenerator(this.rendu);
    const piece = new RoomEnvironment();
    this.environnement = pmrem.fromScene(piece, 0.02);
    piece.dispose();
    pmrem.dispose();
    this.scene.environment = this.environnement.texture;
    this.scene.environmentIntensity = 0.5;

    // key : lumière principale, ombres douces
    const key = new THREE.DirectionalLight(0xfff3e6, 2.8);
    key.position.set(3, 6, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, {
      left: -5,
      right: 5,
      top: 5,
      bottom: -5,
      near: 0.5,
      far: 20,
    });
    this.scene.add(key);

    // rim : contre-jour froid, fait briller les bords
    const rim = new THREE.DirectionalLight(0x9ec5ff, 2.0);
    rim.position.set(-4, 3, -5);
    this.scene.add(rim);

    // fill : adoucit les ombres, côté caméra
    const fill = new THREE.DirectionalLight(0xffd9c0, 2);
    fill.position.set(-5, 2, 4);
    this.scene.add(fill);
  }

  /** Rend les matières glossy + active les ombres. */
  polirMateriaux() {
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const liste = [o.material].flat();
      const neuves = liste.map((m) => {
        if (!m || !m.isMeshStandardMaterial) return m;
        const p = m.isMeshPhysicalMaterial
          ? m
          : new THREE.MeshPhysicalMaterial();
        if (p !== m) {
          THREE.MeshStandardMaterial.prototype.copy.call(p, m);
          m.dispose();
        }
        p.roughness = Math.min(p.roughness, 0.35);
        p.clearcoat = 1.0;
        p.clearcoatRoughness = 0.08;
        p.envMapIntensity = 1.2;
        p.specularIntensity = 1.0;
        p.needsUpdate = true;
        return p;
      });
      o.material = Array.isArray(o.material) ? neuves : neuves[0];
    });
  }

  async charger() {
    // MeshoptDecoder : bouche_crachat.glb est compressé (meshopt)
    const chargeur = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const modeles = await Promise.all(
      MODELES.map((url) => chargeur.loadAsync(url)),
    );
    const [
      plateforme,
      chaussure,
      boutons,
      nez,
      barbie,
      bouche,
      oeil,
      sparadrap,
    ] = modeles;
    if (this.detruit) {
      // détruite pendant le chargement
      modeles.forEach((g) => this.liberer(g.scene));
      return;
    }
    this.scene.add(...modeles.map((g) => g.scene));
    // chaussure + chewing-gum poussés vers le coin (la crasse et le laser suivent)
    this.placerChaussure(chaussure, plateforme);
    // décalages à plat réglés dans deplacements.js (0 = ne bouge pas)
    const peauSol = plateforme.scene.getObjectByName("WEB_plateforme");
    this.tournerAutourDuCentre(chaussure.scene, DEPLACEMENTS.chaussure.rotation);
    this.deplacerSurPeau(chaussure.scene, DEPLACEMENTS.chaussure, peauSol);
    this.tournerAutourDuCentre(nez.scene, DEPLACEMENTS.nez.rotation);
    this.deplacerSurPeau(nez.scene, DEPLACEMENTS.nez, peauSol);
    this.tournerAutourDuCentre(oeil.scene, DEPLACEMENTS.oeil.rotation);
    this.deplacerSurPeau(oeil.scene, DEPLACEMENTS.oeil, peauSol);
    this.animations.chaussure = creerChaussure(chaussure);
    this.preparerNez(nez, plateforme);
    this.preparerOeil(oeil, plateforme);
    this.animations.nez = creerNez(nez);
    // la bouche : posée sur la peau, trou découpé dans la plateforme (avant la Barbie)
    const db = this.versSol(DEPLACEMENTS.bouche);
    const [bx, by] = REGLAGES_BOUCHE.positionBlender;
    this.animations.bouche = creerBouche(bouche, plateforme, {
      ...REGLAGES_BOUCHE,
      positionBlender: [bx + db.x, by - db.z], // Blender : y = -z
      // la bouche tourne déjà autour de son centre
      rotationDeg: REGLAGES_BOUCHE.rotationDeg + (DEPLACEMENTS.bouche.rotation || 0),
    });
    // la Barbie se pose sur la peau de la plateforme de la scène (pas sur les poils)
    const peau = plateforme.scene.getObjectByName("WEB_plateforme");
    this.animations.barbie = creerBarbie(barbie, [peau]);
    const dbar = this.versSol(DEPLACEMENTS.barbie); // sa hauteur est recalée en direct (sol.js)
    this.animations.barbie.objet.position.x += dbar.x;
    this.animations.barbie.objet.position.z += dbar.z;
    this.tournerAutourDuCentre(this.animations.barbie.objet, DEPLACEMENTS.barbie.rotation);
    this.scene.add(this.animations.barbie.objet);
    // sparadrap + mouche : posé sur la peau (position / taille : PLACEMENT dans sparadrap.js)
    const dsp = this.versSol(DEPLACEMENTS.sparadrap);
    this.animations.sparadrap = creerSparadrap(sparadrap, {
      peau,
      placement: { x: PLACEMENT_SPARADRAP.x + dsp.x, z: PLACEMENT_SPARADRAP.z + dsp.z },
    });
    this.tournerAutourDuCentre(this.animations.sparadrap.objet, DEPLACEMENTS.sparadrap.rotation);
    // posé juste au-dessus de la peau : aucun bout ne traverse
    this.poserAuDessusDeLaPeau(this.animations.sparadrap.objet, peau, (o) => o.name.startsWith("Sparadrap"));
    // boutons : petits déplacements à plat, ils gardent leur inclinaison
    boutons.scene.traverse((o) => {
      if (o.isMesh && o.name.startsWith("bouton_"))
        this.deplacerSurPeau(o, DEPLACEMENTS.boutons[o.name.slice(7)], peau);
    });
    this.boutons = creerBoutons(
      boutons,
      this.camera,
      this.rendu.domElement,
      (nom) => this.onBoutonClique?.(nom),
    );

    this.polirMateriaux();
    // poils de la plateforme masqués pour l'instant (on les replacera mieux plus tard) ;
    // ceux du nez restent. Pour les remettre : passer POILS_PLATEFORME à true.
    const poilsPlateforme = plateforme.scene.getObjectByName("WEB_poils");
    if (poilsPlateforme) poilsPlateforme.visible = POILS_PLATEFORME;
    // le tissu du sparadrap reste mat (le clearcoat effaçait les cœurs)
    this.animations.sparadrap.finaliserMateriaux();
    // crasse sous la chaussure (après le polissage : mate, et ne projette pas d'ombre)
    const crasse = creerCrasseChaussure(chaussure, peau, this.camera);
    if (crasse) this.scene.add(crasse);
    // l'œil après le polissage : le laser (faisceau, brûlures) ne doit pas
    // devenir glossy ni projeter d'ombres
    const meshesBoutons = [];
    boutons.scene.traverse((o) => {
      if (o.isMesh && o.name.startsWith("bouton_")) meshesBoutons.push(o);
    });
    // le sparadrap (animé par des os) : on prend sa boîte au sol comme obstacle
    const boiteSparadrap = new THREE.Box3();
    this.animations.sparadrap.objet.updateMatrixWorld(true);
    this.animations.sparadrap.objet.traverse((o) => {
      if (o.isMesh && o.name.startsWith("Sparadrap")) boiteSparadrap.expandByObject(o);
    });
    // le laser suit un tracé fixe qui évite boutons, nez, chaussure, bouche, Barbie et sparadrap
    this.animations.oeil = creerOeil(oeil, {
      scene: this.scene,
      peau,
      obstacles: [
        ...meshesBoutons,
        nez.scene,
        chaussure.scene,
        bouche.scene,
        this.animations.barbie.objet,
        boiteSparadrap,
      ],
      camera: this.camera,
    });
    this.animations.oeil.prechauffer(this.rendu, this.camera);
    // objets de la scène, par élément (pour l'outil d'analyse du placement : analyse.js)
    this.objets = {
      "chaussure": [chaussure.scene, crasse].filter(Boolean),
      "nez": [nez.scene],
      "bouche": [bouche.scene],
      "barbie": [this.animations.barbie.objet],
      "sparadrap": [this.animations.sparadrap.objet],
      "oeil + laser": [oeil.scene, this.animations.oeil.laser.objet],
    };
    for (const m of meshesBoutons) this.objets[m.name.replace("_", " ")] = [m];
    if (import.meta.env.DEV) {
      window.__scene3d = this;
      // outil de placement : ouvrir la page avec ?analyse
      if (new URLSearchParams(location.search).has("analyse"))
        import("./analyse.js").then((m) => m.afficherAnalyse(this));
    }
    for (const [nom, actif] of Object.entries(this.voulu))
      if (actif) this.setAnimation(nom, true);
  }

  /**
   * Décalage { x, y } de deplacements.js -> vecteur au sol en coordonnées de la scène :
   * x vers la droite de l'écran, y vers le fond (le haut de l'écran).
   */
  versSol(d = {}) {
    const droite = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const fond = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    droite.y = 0; droite.normalize();
    fond.y = 0; fond.normalize();
    return droite.multiplyScalar(d.x || 0).addScaledVector(fond, d.y || 0);
  }

  /**
   * Tourne un objet à plat (autour de la verticale) de « degres », autour du CENTRE
   * de l'objet (pas de son point d'origine) : il reste au même endroit, à la même hauteur.
   */
  tournerAutourDuCentre(objet, degres) {
    if (!objet || !degres) return;
    objet.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(objet).getCenter(new THREE.Vector3());
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(degres));
    // l'objet est à la racine de la scène : sa position est en coordonnées monde
    const p = objet.position.clone().sub(c).applyQuaternion(q).add(c);
    objet.position.set(p.x, objet.position.y, p.z);
    objet.quaternion.premultiply(q);
    objet.updateMatrixWorld(true);
  }

  /**
   * Pose un objet plat (le sparadrap) sur la peau : mesure la peau en 9 points sous
   * lui et le place juste au-dessus du point le plus haut (rien ne traverse).
   */
  poserAuDessusDeLaPeau(objet, peau, filtre = () => true, ecart = 0.004) {
    if (!objet || !peau) return;
    objet.updateMatrixWorld(true);
    const b = new THREE.Box3();
    objet.traverse((m) => { if (m.isMesh && filtre(m)) b.expandByObject(m); });
    if (b.isEmpty()) return;
    const rayon = new THREE.Raycaster(), bas = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    let plusHaut = -Infinity;
    for (const fx of [0.1, 0.5, 0.9]) for (const fz of [0.1, 0.5, 0.9]) {
      rayon.set(o.set(b.min.x + (b.max.x - b.min.x) * fx, 50, b.min.z + (b.max.z - b.min.z) * fz), bas);
      const t = rayon.intersectObject(peau, false)[0];
      if (t) plusHaut = Math.max(plusHaut, t.point.y);
    }
    if (plusHaut > -Infinity) objet.position.y += plusHaut + ecart - b.min.y;
    objet.updateMatrixWorld(true);
  }

  /** déplace un objet à plat de { x, y } (deplacements.js) et le recale sur la peau */
  deplacerSurPeau(objet, d, peau) {
    if (!objet || !peau || !d || (!d.x && !d.y)) return;
    const v = this.versSol(d);
    const rayon = new THREE.Raycaster();
    const hauteur = (x, z) => {
      rayon.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
      return rayon.intersectObject(peau, false)[0]?.point.y;
    };
    objet.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(objet).getCenter(new THREE.Vector3());
    const avant = hauteur(c.x, c.z), apres = hauteur(c.x + v.x, c.z + v.z);
    objet.position.x += v.x;
    objet.position.z += v.z;
    if (avant !== undefined && apres !== undefined) objet.position.y += apres - avant;
    objet.updateMatrixWorld(true);
  }

  /**
   * Pousse la chaussure (et son chewing-gum) vers le coin de la plateforme le plus
   * proche, de DEPLACEMENT_CHAUSSURE, puis la recale en hauteur sur la peau.
   */
  placerChaussure(chaussure, plateforme) {
    const peau = plateforme.scene.getObjectByName("WEB_plateforme");
    if (!peau || DEPLACEMENT_CHAUSSURE <= 0) return;
    this.scene.updateMatrixWorld(true);
    const boite = new THREE.Box3().setFromObject(chaussure.scene);
    const centre = boite.getCenter(new THREE.Vector3());
    const bord = new THREE.Box3().setFromObject(peau);
    // coin de la plateforme le plus proche de la chaussure
    const coin = new THREE.Vector3(
      centre.x - bord.min.x < bord.max.x - centre.x ? bord.min.x : bord.max.x,
      0,
      centre.z - bord.min.z < bord.max.z - centre.z ? bord.min.z : bord.max.z,
    );
    const dir = new THREE.Vector3(coin.x - centre.x, 0, coin.z - centre.z).normalize();
    // hauteur de la peau avant / après : la chaussure reste posée dessus
    const rayon = new THREE.Raycaster();
    const hauteur = (x, z) => {
      rayon.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
      return rayon.intersectObject(peau, false)[0]?.point.y;
    };
    const avant = hauteur(centre.x, centre.z);
    const nx = centre.x + dir.x * DEPLACEMENT_CHAUSSURE, nz = centre.z + dir.z * DEPLACEMENT_CHAUSSURE;
    const apres = hauteur(nx, nz);
    chaussure.scene.position.x += dir.x * DEPLACEMENT_CHAUSSURE;
    chaussure.scene.position.z += dir.z * DEPLACEMENT_CHAUSSURE;
    if (avant !== undefined && apres !== undefined) chaussure.scene.position.y += apres - avant;
    chaussure.scene.updateMatrixWorld(true);
  }

  /**
   * Le nez prend la peau de la plateforme (même texture, ses UV sont projetées
   * sur la plateforme dans Blender) x ses couleurs (rougeurs), et les poils de
   * la plateforme qui passeraient à travers le nez sont retirés.
   */
  preparerNez(nez, plateforme) {
    let peau = null,
      poils = null,
      maillageNez = null;
    plateforme.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name.includes("poils")) poils = o;
      else peau = o;
    });
    nez.scene.traverse((o) => {
      if (o.isMesh && o.name === "nez") maillageNez = o;
    });
    if (!peau || !maillageNez)
      return console.warn("Nez : peau ou nez introuvable");

    const matiere = peau.material.clone(); // partage les mêmes textures
    matiere.vertexColors = true;
    maillageNez.material.dispose();
    maillageNez.material = matiere;

    if (!poils) return;
    // empreinte du nez (ellipse dans le repère du nez), à partir de la partie soulevée
    this.scene.updateMatrixWorld(true);
    const pos = maillageNez.geometry.attributes.position;
    const v = new THREE.Vector3();
    let xMin = Infinity,
      xMax = -Infinity,
      zMin = Infinity,
      zMax = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.y < 0.06) continue; // la partie plate (peau à ~0,035)
      xMin = Math.min(xMin, v.x);
      xMax = Math.max(xMax, v.x);
      zMin = Math.min(zMin, v.z);
      zMax = Math.max(zMax, v.z);
    }
    const cx = (xMin + xMax) / 2,
      cz = (zMin + zMax) / 2;
    const ax = (xMax - xMin) / 2,
      az = (zMax - zMin) / 2;
    const versNez = maillageNez.matrixWorld
      .clone()
      .invert()
      .multiply(poils.matrixWorld);
    const g = poils.geometry;
    const pp = g.attributes.position;
    const index = g.index ? g.index.array : [...Array(pp.count).keys()];
    const garde = [];
    const c = new THREE.Vector3();
    for (let i = 0; i < index.length; i += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++)
        c.add(v.fromBufferAttribute(pp, index[i + k]));
      c.multiplyScalar(1 / 3).applyMatrix4(versNez);
      const dedans = ((c.x - cx) / ax) ** 2 + ((c.z - cz) / az) ** 2 < 1;
      if (!dedans) garde.push(index[i], index[i + 1], index[i + 2]);
    }
    g.setIndex(garde);
  }

  /**
   * Comme le nez : la peau des paupières (matière "OEIL_peau", sans texture dans
   * le GLB) prend la matière de la plateforme (ses UV sont projetées sur l'atlas
   * de la plateforme dans Blender) x ses couleurs de sommets.
   */
  preparerOeil(oeil, plateforme) {
    const peau = plateforme.scene.getObjectByName("WEB_plateforme");
    if (!peau) return console.warn("Œil : peau de la plateforme introuvable");
    let matiere = null;
    oeil.scene.traverse((o) => {
      if (!o.isMesh || o.material?.name !== "OEIL_peau") return;
      if (!matiere) {
        matiere = peau.material.clone(); // partage les mêmes textures
        matiere.name = "OEIL_peau";
        matiere.vertexColors = true;
      }
      o.material.dispose();
      o.material = matiere;
    });
    if (!matiere) console.warn("Œil : matière OEIL_peau introuvable");
  }

  boucle() {
    this.horloge.update();
    const dt = Math.min(this.horloge.getDelta(), 0.1);
    for (const anim of Object.values(this.animations)) anim.update(dt);
    this.boutons?.update(dt);
    this.rendu.render(this.scene, this.camera);
  }

  redimensionner() {
    const l = this.container.clientWidth,
      h = this.container.clientHeight;
    if (!l || !h) return;
    const a = l / h;
    // tout le cadre de Blender (6 x 4) reste visible, quelle que soit la fenêtre
    const demiL = Math.max(CAMERA.largeur / 2, (CAMERA.hauteur / 2) * a);
    const demiH = demiL / a;
    Object.assign(this.camera, {
      left: -demiL,
      right: demiL,
      top: demiH,
      bottom: -demiH,
    });
    this.camera.updateProjectionMatrix();
    this.rendu.setSize(l, h);
  }

  liberer(racine) {
    racine.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
    });
  }
}
