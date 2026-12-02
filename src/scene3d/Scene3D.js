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
import { creerBouche } from "./bouche.js";
import { creerOeil } from "./oeil.js";
import { creerSparadrap } from "./sparadrap.js";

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

// quel bouton correspond à quelle animation
// marche / arrêt : le bouton reste enfoncé tant que l'animation est active
// barbie : 1er clic = elle se retourne et plante son canon, 2e clic = retour à l'envers
const BOUTON_DE = {
  chaussure: "rose",
  nez: "jaune",
  barbie: "orange",
  bouche: "rouge",
  oeil: "bleu",
  sparadrap: "vert",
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
    this.animations.chaussure = creerChaussure(chaussure);
    this.preparerNez(nez, plateforme);
    this.preparerOeil(oeil, plateforme);
    this.animations.nez = creerNez(nez);
    // la bouche : posée sur la peau, trou découpé dans la plateforme (avant la Barbie)
    this.animations.bouche = creerBouche(bouche, plateforme);
    // la Barbie se pose sur la peau de la plateforme de la scène (pas sur les poils)
    const peau = plateforme.scene.getObjectByName("WEB_plateforme");
    this.animations.barbie = creerBarbie(barbie, [peau]);
    this.scene.add(this.animations.barbie.objet);
    // sparadrap + mouche : posé sur la peau (position / taille : PLACEMENT dans sparadrap.js)
    this.animations.sparadrap = creerSparadrap(sparadrap, { peau });
    this.boutons = creerBoutons(
      boutons,
      this.camera,
      this.rendu.domElement,
      (nom) => this.onBoutonClique?.(nom),
    );

    this.polirMateriaux();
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
    for (const [nom, actif] of Object.entries(this.voulu))
      if (actif) this.setAnimation(nom, true);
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
