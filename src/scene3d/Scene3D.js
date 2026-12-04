// Scène 3D : plateforme de peau, basket + mouche, sparadrap + chewing-gum, 6 boutons.
// Aucun import Firebase ici : App.js pilote la scène avec les méthodes publiques.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { creerChaussure } from "./chaussure.js";
import { creerCrasseChaussure } from "./crasse.js";
import { creerBoutons, nomBoutonDepuisModele } from "./boutons.js";
import { creerNez, ajouterPointsNoirs } from "./nez.js";
import { creerSons } from "./sons.js";
import { creerBarbie } from "./barbie.js";
import { creerBouche, REGLAGES_BOUCHE } from "./bouche.js";
import { DEPLACEMENTS } from "./deplacements.js";
import { creerOeil } from "./oeil.js";
import { creerCrachatEcran } from "./crachatEcran.js";
import { creerPoils, zoneDuvetLevres } from "./poils.js";
import {
  creerSparadrap,
  PLACEMENT as PLACEMENT_SPARADRAP,
} from "./sparadrap.js";

// nez_scene.glb : nez (scan "Nose" par tracyn198, Sketchfab, CC-BY 4.0), souflet,
// morve, poils — exporté de Blender par creer_nez.py / refaire_morve.py
// barbie.glb : la Barbie et son animation (contact au sol inclus ; posée une fois sur la peau par barbie.js)
// bouche_crachat.glb : bouche d'ado + appareil dentaire, clip "crachat" (incrustée par bouche.js)
// oeil_scene.glb : l'œil (creer_oeil.py), déjà placé sur la plateforme ; le laser est en code (oeil.js)
// sparadrap.glb : sparadrap rose + mouche, clips Ouverture / Vol_Boucle / Fermeture.
//   Animations interverties : la mouche, la plaie et le jus passent sous le talon de
//   la basket (chaussure.js), le chewing-gum de chaussure.glb passe sous le sparadrap
//   (sparadrap.js, réglages dans PLACEMENT et REGLAGES_CHEWING_GUM)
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

// Pink board below the platform (scene background)
const PLANCHE = {
  centre: "#ff9bca", // gradient from very light pink below the platform…
  bord: "rgb(251, 197, 222)", // … to a deeper pink toward the edge
  luminosite: 1, // compense l'éclairage de la scène (plus haut = plus clair)
  hauteur: -0.44, // dessus de la planche = dessous de la plateforme (recalé au chargement)
  epaisseur: 0.3,
  bordAvant: 1.5, // bord avant hors de l'image : la planche remplit tout le fond
  // relief de la planche : image de grain utilisée comme carte de profondeur (bumpMap)
  // (clair = bosse, sombre = creux). Fichier à mettre dans public/.
  grain: {
    image: "/grain.jpg",
    taille: 3, // largeur couverte par une image, en unités de scène (plus petit = grain plus fin)
    relief: 1, // force du relief (bumpScale)
  },
};

// duvet au-dessus des lèvres (poils.js) : bande de poils fins qui suit le contour de la
// lèvre supérieure (trouvée dans le modèle : sommets rouges de Bouche_peau)
const DUVET_LEVRES = {
  ecart: 0.14, // distance entre le bord de la lèvre et la rangée de duvet
  hauteur: 0.04, // épaisseur de la rangée (petit = une seule ligne)
  largeur: 1.05, // part du contour couverte (1 = d'un coin à l'autre, > 1 = déborde un peu)
  milieu: 0.55, // densité au milieu (sous le nez) par rapport aux côtés
  inclinaison: 1.15, // angle des poils des coins le long de la lèvre (radians, 0 = tous vers la lèvre)
  nombre: 220,
};

// party horn du nez (souflet_papier) : son papier est métallique (metalness 1 dans le
// GLB) et la scène n'a pas d'environnement -> il ne reflète rien et paraît noir.
const LUMIERE_SOUFLET = {
  reflets: 0.3, // force des reflets de la pièce sur le papier argenté (0 = noir comme avant)
  couleur: "#fff2f9",
  intensite: 0.01, // petite lampe posée juste devant le souflet
  portee: 0.8, // au-delà, elle n'éclaire plus rien (n'abîme pas le reste de la scène)
  decalage: [0, 0.25, 0.25], // position de la lampe par rapport au centre du souflet (x, haut, vers l'avant)
};

// de combien la chaussure (+ chewing-gum + crasse) est poussée vers le coin (0 = place d'origine)
const DEPLACEMENT_CHAUSSURE = 0.35;

// quel bouton correspond à quelle animation
// marche / arrêt : le bouton reste enfoncé tant que l'animation est active
// barbie : activé = elle se retourne et plante la fourchette, et reste plantée ;
//          désactivé = retour à la pose de départ (le sang s'efface)
const BOUTON_DE = {
  chaussure: "pink",
  nez: "green",
  barbie: "orange",
  bouche: "red",
  oeil: "blue",
  sparadrap: "black", // (App.js: the black button controls the sparadrap)
};

export default class Scene3D {
  /** @param {HTMLElement} container élément (avec une taille CSS) où dessiner */
  constructor(container) {
    this.container = container;
    this.onBoutonClique = null; // (name) => {}: pink, black, orange, green, red, blue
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
    // la planche tout de suite : visible dès la 1re image, avant le chargement des modèles
    this.creerPlanche();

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
  setAnimation(nom, actif, synchroniserBouton = true) {
    if (!(nom in this.voulu))
      return console.warn(`Animation inconnue : ${nom}`);
    this.voulu[nom] = Boolean(actif);
    if (synchroniserBouton) {
      const bouton = BOUTON_DE[nom];
      if (bouton) this.boutons?.setEnfonce(bouton, this.voulu[nom]);
    }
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

  setBoutonEnfonce(nom, enfonce) {
    this.boutons?.setEnfonce(nom, enfonce);
  }

  dispose() {
    if (this.detruit) return;
    this.detruit = true;
    this.rendu.setAnimationLoop(null);
    this.observateur.disconnect();
    this.boutons?.dispose();
    this.sons?.dispose();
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
    // this.scene.environment = this.environnement.texture;
    // this.scene.environmentIntensity = 0.5;

    // key : lumière principale, ombres douces
    const key = new THREE.DirectionalLight(0xfff3e6, 2.8);
    key.position.set(3, 2, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 14; // ombres floues (diffuses)
    key.shadow.intensity = 0.05; // and lighter (1 = black)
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
    // this.scene.add(key);

    // rim : contre-jour froid, fait briller les bords
    const rim = new THREE.DirectionalLight(0x9ec5ff, 2.0);
    rim.position.set(-4, 3, -5);
    rim.castShadow = true;
    rim.shadow.mapSize.set(2048, 2048);
    rim.shadow.radius = 14; // ombres floues (diffuses)
    rim.shadow.intensity = 0.55; // and lighter (1 = black)
    rim.shadow.bias = -0.0003;
    rim.shadow.normalBias = 0.02;
    // this.scene.add(rim);

    // fill : adoucit les ombres, côté caméra
    const fill = new THREE.DirectionalLight(0xffd9c0, 2);
    fill.position.set(-3, 5, 10);
    fill.castShadow = true;
    fill.shadow.mapSize.set(4096, 4096);
    fill.shadow.radius = 20; // ombres floues (diffuses)
    fill.shadow.intensity = 0.35; // and lighter (1 = black)
    fill.shadow.bias = -0.0003;
    fill.shadow.normalBias = 0.02;
    // this.scene.add(fill);

    this.scene.add(key);
    this.scene.add(rim);
    this.scene.add(fill);
  }

  /** Rend les matières glossy + active les ombres. */
  polirMateriaux() {
    this.scene.traverse((o) => {
      if (!o.isMesh || o.name === "planche") return; // la planche garde sa matière mate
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
    this.tournerAutourDuCentre(
      chaussure.scene,
      DEPLACEMENTS.chaussure.rotation,
    );
    this.deplacerSurPeau(chaussure.scene, DEPLACEMENTS.chaussure, peauSol);
    this.tournerAutourDuCentre(nez.scene, DEPLACEMENTS.nez.rotation);
    this.deplacerSurPeau(nez.scene, DEPLACEMENTS.nez, peauSol);
    this.tournerAutourDuCentre(oeil.scene, DEPLACEMENTS.oeil.rotation);
    this.deplacerSurPeau(oeil.scene, DEPLACEMENTS.oeil, peauSol);
    // la basket prend la mouche, la plaie et le jus du sparadrap (sous son talon)
    // et rend son chewing-gum (animations.chaussure.chewingGum) pour le sparadrap
    this.animations.chaussure = creerChaussure(chaussure, {
      mouche: sparadrap,
      peau: peauSol,
    });
    this.preparerNez(nez, plateforme);
    this.preparerOeil(oeil, plateforme);
    this.animations.nez = creerNez(nez);
    ajouterPointsNoirs(nez, this.camera); // points noirs sur le bout du nez
    // la bouche : posée sur la peau, trou découpé dans la plateforme (avant la Barbie)
    const db = this.versSol(DEPLACEMENTS.bouche);
    const [bx, by] = REGLAGES_BOUCHE.positionBlender;
    this.animations.bouche = creerBouche(bouche, plateforme, {
      ...REGLAGES_BOUCHE,
      positionBlender: [bx + db.x, by - db.z], // Blender : y = -z
      // la bouche tourne déjà autour de son centre
      rotationDeg:
        REGLAGES_BOUCHE.rotationDeg + (DEPLACEMENTS.bouche.rotation || 0),
    });
    // la Barbie se pose sur la peau de la plateforme de la scène (pas sur les poils)
    const peau = plateforme.scene.getObjectByName("WEB_plateforme");
    this.animations.barbie = creerBarbie(barbie, [peau]);
    // déplacée à plat et recalée sur la peau (sa hauteur n'est plus recalée en direct :
    // le contact au sol est dans l'animation, les dents de la fourchette s'enfoncent exprès)
    this.deplacerSurPeau(
      this.animations.barbie.objet,
      DEPLACEMENTS.barbie,
      peau,
    );
    this.tournerAutourDuCentre(
      this.animations.barbie.objet,
      DEPLACEMENTS.barbie.rotation,
    );
    this.scene.add(this.animations.barbie.objet);
    // sparadrap + chewing-gum dessous : posé sur la peau (position / taille : PLACEMENT dans sparadrap.js)
    const dsp = this.versSol(DEPLACEMENTS.sparadrap);
    this.animations.sparadrap = creerSparadrap(sparadrap, {
      peau,
      chewingGum: this.animations.chaussure.chewingGum,
      placement: {
        x: PLACEMENT_SPARADRAP.x + dsp.x,
        z: PLACEMENT_SPARADRAP.z + dsp.z,
      },
    });
    this.tournerAutourDuCentre(
      this.animations.sparadrap.objet,
      DEPLACEMENTS.sparadrap.rotation,
    );
    // posé juste au-dessus de la peau : aucun bout ne traverse
    this.poserAuDessusDeLaPeau(this.animations.sparadrap.objet, peau, (o) =>
      o.name.startsWith("Sparadrap"),
    );
    // boutons : petits déplacements à plat, ils gardent leur inclinaison
    boutons.scene.traverse((o) => {
      if (o.isMesh && o.name.startsWith("bouton_"))
        this.deplacerSurPeau(
          o,
          DEPLACEMENTS.boutons[nomBoutonDepuisModele(o.name.slice(7))],
          peau,
        );
    });
    // poils de la plateforme (poils.js) : semés sur la peau en évitant tout ce qui est
    // posé dessus, ils ondulent doucement (les anciens WEB_poils restent masqués)
    const boiteSparadrapPoils = new THREE.Box3();
    this.animations.sparadrap.objet.updateMatrixWorld(true);
    this.animations.sparadrap.objet.traverse((o) => {
      if (o.isMesh && o.name.startsWith("Sparadrap"))
        boiteSparadrapPoils.expandByObject(o);
    });
    const boutonsPoils = [];
    boutons.scene.traverse((o) => {
      if (o.isMesh && o.name.startsWith("bouton_")) boutonsPoils.push(o);
    });
    // duvet juste au-dessus de la lèvre supérieure
    const zoneDuvet = zoneDuvetLevres(bouche.scene, DUVET_LEVRES);
    const zonesDuvet = zoneDuvet ? [zoneDuvet] : [];
    this.poils = creerPoils(peau, {
      scene: this.scene,
      zones: zonesDuvet,
      obstacles: [
        chaussure.scene,
        this.animations.chaussure.objetMouche,
        nez.scene,
        oeil.scene,
        bouche.scene,
        this.animations.barbie.objet,
        boiteSparadrapPoils,
        ...boutonsPoils,
      ],
    });
    this.boutons = creerBoutons(
      boutons,
      this.camera,
      this.rendu.domElement,
      (nom, position) => {
        // clic sur un pimple : petit son d'appui / de relâchement
        // position : true = enfoncé, false = relâché (le 2e clic)
        const relache = position === false || position === "up";
        this.sons?.jouer(relache ? "bouton_relache" : "bouton_appuye");
        this.onBoutonClique?.(nom, position);
      },
    );

    this.polirMateriaux();
    // party horn : petite lumière + reflets (après le polissage)
    this.eclairerSouflet(nez);
    // la planche (créée au démarrage) : son dessus exactement sous la plateforme
    // crachat puissant : part des lèvres de la bouche et s'écrase sur l'écran ;
    // On the second press of the red button, the slime slides off the screen.
    this.crachatEcran = creerCrachatEcran(this.scene, this.camera, this.rendu);
    const animBouche = this.animations.bouche;
    animBouche.surCrachat = (origine) => this.crachatEcran.lancer(origine);
    // la glaire coule toute seule de l'écran : le petit crachat disparaît en même temps
    this.crachatEcran.surGlisse = () => animBouche.effacerResidu();
    const desactiverBouche = animBouche.desactiver;
    animBouche.desactiver = () => {
      desactiverBouche();
      this.crachatEcran.glisser();
    };
    const dessousPlateforme = new THREE.Box3().setFromObject(plateforme.scene)
      .min.y;
    if (this.planche)
      this.planche.position.y = dessousPlateforme - PLANCHE.epaisseur / 2;
    // poils de la plateforme masqués pour l'instant (on les replacera mieux plus tard) ;
    // ceux du nez restent. Pour les remettre : passer POILS_PLATEFORME à true.
    const poilsPlateforme = plateforme.scene.getObjectByName("WEB_poils");
    if (poilsPlateforme) poilsPlateforme.visible = POILS_PLATEFORME;
    // le tissu du sparadrap reste mat (le clearcoat effaçait les cœurs)
    this.animations.sparadrap.finaliserMateriaux();
    // la plaie sous le talon (décalque) et le jus de mouche
    this.animations.chaussure.finaliserMateriaux();
    // poils de la plateforme : satinés (pas vernis), sans ombre portée
    this.poils.finaliserMateriaux();
    // le sang de la Barbie : reflets nets mais sans vernis (sinon il devient rose laiteux)
    this.animations.barbie.finaliserMateriaux();
    // fourchette un peu argentée : métal qui reflète la pièce (seulement elle)
    const fourchette = this.animations.barbie.objet.getObjectByName("Fork");
    if (fourchette) {
      Object.assign(fourchette.material, {
        metalness: 1,
        roughness: 0.2,
        envMap: this.environnement.texture,
        envMapIntensity: 1,
      });
      fourchette.material.color.set(0xd4d8de);
      fourchette.material.needsUpdate = true;
      // la mouche ne traverse pas la fourchette (plantée dans la peau)
      this.animations.chaussure.obstacles.push(fourchette);
    }
    // le souflet ne projette pas d'ombre réelle : le contre-jour, rasant, l'étirait
    // jusque sur la planche en bas à droite (enroulement à l'envers)
    nez.scene.traverse((o) => {
      if (o.isMesh && o.name.startsWith("souflet")) o.castShadow = false;
    });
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
      if (o.isMesh && o.name.startsWith("Sparadrap"))
        boiteSparadrap.expandByObject(o);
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
      chaussure: [
        chaussure.scene,
        crasse,
        this.animations.chaussure.objetMouche,
      ].filter(Boolean),
      nez: [nez.scene],
      bouche: [bouche.scene],
      barbie: [this.animations.barbie.objet],
      sparadrap: [
        this.animations.sparadrap.objet,
        this.animations.sparadrap.chewingGum,
      ].filter(Boolean),
      "oeil + laser": [oeil.scene, this.animations.oeil.laser.objet],
      poils: [this.poils.objet],
    };
    for (const m of meshesBoutons) this.objets[m.name.replace("_", " ")] = [m];
    if (import.meta.env.DEV) {
      window.__scene3d = this;
      // outil de placement : ouvrir la page avec ?analyse
      if (new URLSearchParams(location.search).has("analyse"))
        import("./analyse.js").then((m) => m.afficherAnalyse(this));
    }
    this.relierSons();
    for (const [nom, actif] of Object.entries(this.voulu))
      if (actif) this.setAnimation(nom, true);
  }

  /**
   * Sons : chaque animation signale ses moments (surSon) et on choisit ici quel
   * son jouer. Volumes et fichiers : SONS dans sons.js.
   */
  relierSons() {
    const sons = (this.sons = creerSons());
    const a = this.animations;
    const reactions = {
      // Barbie : envoie directement le nom du son (articulations, fourchette) ;
      // quand la fourchette se plante, la bouche crie (même bouton rouge pas enfoncé)
      barbie: (nom) => {
        sons.jouer(nom);
        if (nom === "fourchette_plantee") {
          a.oeil?.sursaut(); // l'œil s'ouvre d'un coup, pile au moment de la fourchette (s'il est fermé)
          a.bouche?.crier(); // le cri suit un peu après
        }
      },
      nez: {
        souffle: () => sons.jouer("nez_souffle"),
        boucle: () => sons.boucle("party_horn"), // en continu tant que c'est sorti
        retour: () => {
          sons.arreter("party_horn");
          sons.jouer("retrait_partyhorn");
          sons.jouer("sniff_revient");
        },
      },
      bouche: {
        raclement: () => sons.jouer("raclement"),
        crachat: () => sons.jouer("crachat"),
        toux: () => sons.jouer(Math.random() < 0.5 ? "toux1" : "toux2"),
        cri: () => sons.jouer("cri"),
        couperToux: () => {
          // la toux qui vient de partir est remplacée par le cri
          sons.couper("toux1");
          sons.couper("toux2");
        },
      },
      oeil: {
        laser: () => sons.boucle("laser"),
        laserFin: () => sons.arreter("laser"),
      },
      sparadrap: {
        decolle: () => sons.jouer("sparadrap_decolle"),
        recolle: () => sons.jouer("sparadrap_recolle"),
      },
      chaussure: {
        leve: () => sons.jouer("pied_leve"),
        // la descente du talon ne joue rien : foot_down part à l'écrasement, 2 ms
        // avant le bruit de la mouche écrasée
        volDebut: () => sons.boucle("mouche_vol"),
        volFin: () => sons.arreter("mouche_vol"),
        ecrasee: () => {
          sons.jouer("pied_baisse");
          sons.jouer("mouche_ecrasee", undefined, 0.002);
        },
      },
    };
    for (const [nom, reaction] of Object.entries(reactions)) {
      if (!a[nom]) continue;
      a[nom].surSon =
        typeof reaction === "function" ? reaction : (ev) => reaction[ev]?.();
    }
  }

  /**
   * Large pink plastic board below the platform. It fills the entire background
   * l'image (ses bords sont hors champ).
   */
  creerPlanche() {
    const dessus = PLANCHE.hauteur; // recalé sous la plateforme une fois chargée
    // ce que voit la caméra sur le plan du dessus : on y cale la planche
    const plan = new THREE.Plane(new THREE.Vector3(0, 1, 0), -dessus);
    const rayon = new THREE.Raycaster();
    const surPlan = (x, y) => {
      rayon.setFromCamera(new THREE.Vector2(x, y), this.camera);
      return rayon.ray.intersectPlane(plan, new THREE.Vector3());
    };
    this.camera.updateMatrixWorld(true);
    const avant = surPlan(0, 1 - 2 * PLANCHE.bordAvant); // bord avant dans l'image
    const fond = surPlan(0, 1.6); // bien au-delà du haut de l'image
    const gauche = surPlan(-1.6, 0),
      droite = surPlan(1.6, 0);
    if (!avant || !fond || !gauche || !droite) return;
    // repère de la planche : axe « profondeur » = de l'avant vers le fond, au sol
    const profondeur = new THREE.Vector3().subVectors(fond, avant).setY(0);
    const longueur = profondeur.length();
    profondeur.normalize();
    const largeur = gauche.distanceTo(droite) * 1.4;
    const geo = new THREE.BoxGeometry(largeur, PLANCHE.epaisseur, longueur);
    // matière douce et mate, comme une moquette de bureau à poils ras : reflet
    // « tissu » (sheen) et grain très fin (on devine la matière sans voir de détail)
    const mat = new THREE.MeshPhysicalMaterial({
      map: textureDegrade(),
      color: new THREE.Color(
        PLANCHE.luminosite,
        PLANCHE.luminosite,
        PLANCHE.luminosite,
      ),
      roughness: 0.95,
      metalness: 0,
      sheen: 0.6,
      sheenColor: new THREE.Color("#ffe3ef"),
      sheenRoughness: 0.8,
      bumpMap: textureGrain(
        largeur,
        longueur,
        this.rendu.capabilities.getMaxAnisotropy(),
      ),
      bumpScale: PLANCHE.grain.relief,
      toneMapped: false, // preserves the pink (scene rendering desaturates colors)
    });
    const planche = new THREE.Mesh(geo, mat);
    planche.name = "planche";
    planche.receiveShadow = true;
    const centre = avant.clone().addScaledVector(profondeur, longueur / 2);
    planche.position.set(centre.x, dessus - PLANCHE.epaisseur / 2, centre.z);
    planche.rotation.y = Math.atan2(profondeur.x, profondeur.z);
    this.scene.add(planche);
    this.planche = planche;
  }

  /**
   * Décalage { x, y } de deplacements.js -> vecteur au sol en coordonnées de la scène :
   * x vers la droite de l'écran, y vers le fond (le haut de l'écran).
   */
  versSol(d = {}) {
    const droite = new THREE.Vector3(1, 0, 0).applyQuaternion(
      this.camera.quaternion,
    );
    const fond = new THREE.Vector3(0, 1, 0).applyQuaternion(
      this.camera.quaternion,
    );
    droite.y = 0;
    droite.normalize();
    fond.y = 0;
    fond.normalize();
    return droite.multiplyScalar(d.x || 0).addScaledVector(fond, d.y || 0);
  }

  /**
   * Tourne un objet à plat (autour de la verticale) de « degres », autour du CENTRE
   * de l'objet (pas de son point d'origine) : il reste au même endroit, à la même hauteur.
   */
  tournerAutourDuCentre(objet, degres) {
    if (!objet || !degres) return;
    objet.updateMatrixWorld(true);
    const c = new THREE.Box3()
      .setFromObject(objet)
      .getCenter(new THREE.Vector3());
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      THREE.MathUtils.degToRad(degres),
    );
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
    objet.traverse((m) => {
      if (m.isMesh && filtre(m)) b.expandByObject(m);
    });
    if (b.isEmpty()) return;
    const rayon = new THREE.Raycaster(),
      bas = new THREE.Vector3(0, -1, 0),
      o = new THREE.Vector3();
    let plusHaut = -Infinity;
    for (const fx of [0.1, 0.5, 0.9])
      for (const fz of [0.1, 0.5, 0.9]) {
        rayon.set(
          o.set(
            b.min.x + (b.max.x - b.min.x) * fx,
            50,
            b.min.z + (b.max.z - b.min.z) * fz,
          ),
          bas,
        );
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
    const c = new THREE.Box3()
      .setFromObject(objet)
      .getCenter(new THREE.Vector3());
    const avant = hauteur(c.x, c.z),
      apres = hauteur(c.x + v.x, c.z + v.z);
    objet.position.x += v.x;
    objet.position.z += v.z;
    if (avant !== undefined && apres !== undefined)
      objet.position.y += apres - avant;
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
    const dir = new THREE.Vector3(
      coin.x - centre.x,
      0,
      coin.z - centre.z,
    ).normalize();
    // hauteur de la peau avant / après : la chaussure reste posée dessus
    const rayon = new THREE.Raycaster();
    const hauteur = (x, z) => {
      rayon.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
      return rayon.intersectObject(peau, false)[0]?.point.y;
    };
    const avant = hauteur(centre.x, centre.z);
    const nx = centre.x + dir.x * DEPLACEMENT_CHAUSSURE,
      nz = centre.z + dir.z * DEPLACEMENT_CHAUSSURE;
    const apres = hauteur(nx, nz);
    chaussure.scene.position.x += dir.x * DEPLACEMENT_CHAUSSURE;
    chaussure.scene.position.z += dir.z * DEPLACEMENT_CHAUSSURE;
    if (avant !== undefined && apres !== undefined)
      chaussure.scene.position.y += apres - avant;
    chaussure.scene.updateMatrixWorld(true);
  }

  /**
   * Le nez prend la peau de la plateforme (même texture, ses UV sont projetées
   * sur la plateforme dans Blender) x ses couleurs (redness), et les poils de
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
      // le grand contour de l'œil se fond dans la peau (paupière, cils, pupille intacts)
      fondreContourOeil(o, peau);
    });
    if (!matiere) console.warn("Œil : matière OEIL_peau introuvable");
  }

  /**
   * Le party horn (souflet_papier) : on lui donne la pièce à refléter (envMap,
   * seulement à lui) et une petite lampe juste devant, qui suit le nez.
   */
  eclairerSouflet(nez) {
    const papier = nez.scene.getObjectByName("souflet_papier");
    if (!papier) return console.warn("Souflet : souflet_papier introuvable");
    const R = LUMIERE_SOUFLET;
    for (const m of [papier.material].flat()) {
      m.envMap = this.environnement.texture;
      m.envMapIntensity = R.reflets;
      m.needsUpdate = true;
    }
    // la lampe : au centre du souflet (au repos), un peu au-dessus et vers la caméra
    nez.scene.updateMatrixWorld(true);
    const centre = new THREE.Box3()
      .setFromObject(papier)
      .getCenter(new THREE.Vector3());
    const lampe = new THREE.PointLight(R.couleur, R.intensite, R.portee, 2);
    lampe.name = "lumiere_souflet";
    lampe.castShadow = false;
    lampe.position.set(
      centre.x + R.decalage[0],
      centre.y + R.decalage[1],
      centre.z + R.decalage[2],
    );
    nez.scene.worldToLocal(lampe.position); // enfant du nez : suit ses déplacements
    nez.scene.add(lampe);
  }

  boucle() {
    this.horloge.update();
    const dt = Math.min(this.horloge.getDelta(), 0.1);
    for (const anim of Object.values(this.animations)) anim.update(dt);
    this.boutons?.update(dt);
    this.poils?.update(dt); // poils de la plateforme qui ondulent
    this.crachatEcran?.update(dt);
    this.rendu.render(this.scene, this.camera);
    this.crachatEcran?.dessiner(this.rendu); // la glaire, par-dessus l'image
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

/** Soft radial gradient: very light pink in the center -> pink at the edge */
function textureDegrade() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  const d = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  d.addColorStop(0, PLANCHE.centre);
  d.addColorStop(0.2, PLANCHE.centre);
  d.addColorStop(1, PLANCHE.bord);
  g.fillStyle = d;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Relief de la planche (l'aspect « moquette rase ») : l'image de grain sert de
 * carte de profondeur, répétée sans déformer ses pixels.
 */
function textureGrain(largeur, longueur, anisotropie = 1) {
  const { image, taille } = PLANCHE.grain;
  const t = new THREE.TextureLoader().load(image, (tex) => {
    // garde les proportions de l'image (pixels carrés sur la planche)
    const ratio = tex.image.height / tex.image.width;
    tex.repeat.set(largeur / taille, longueur / (taille * ratio));
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(largeur / taille, longueur / taille); // provisoire, avant chargement
  t.anisotropy = anisotropie; // vue rasante : évite que le grain se brouille au fond
  return t;
}

// Raccord du grand contour de l'œil avec la peau de la plateforme.
const CONTOUR_OEIL = {
  largeur: 0.04, // bande fondue depuis le bord extérieur (unités scène)
  // les sommets qui bougent plus que ça au clignement (paupière, cils) ne sont jamais touchés
  mouvementMax: 0.05,
};

/**
 * Fond le bord extérieur de la peau de l'œil dans la plateforme :
 *  - la texture de l'œil est recalée sur celle de la peau (décalage constant, l'œil a
 *    été déplacé sans que ses UV suivent) ;
 *  - sur une bande étroite depuis le bord, les sommets prennent peu à peu la hauteur,
 *    l'orientation (normale) et la couleur neutre (blanc) de la peau en dessous.
 * Seul le bord extérieur (sommets immobiles au clignement) sert de référence ; la
 * paupière, les cils et la pupille ne changent pas.
 */
function fondreContourOeil(oeil, peau) {
  const R = CONTOUR_OEIL;
  oeil.updateWorldMatrix(true, false);
  peau.updateWorldMatrix(true, false);
  const g = oeil.geometry;
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color;
  const morphs = g.morphAttributes.position ?? [];
  if (!g.index || !U) return;
  const mouvement = (i) => {
    let m = 0;
    for (const a of morphs) m = Math.max(m, Math.hypot(a.getX(i), a.getY(i), a.getZ(i)));
    return m;
  };
  // bord = arêtes d'un seul triangle ; bord extérieur = celles qui ne bougent pas
  const I = g.index.array, aretes = new Map();
  for (let t = 0; t < I.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = I[t + k], b = I[t + ((k + 1) % 3)];
      const cle = a < b ? a * 1e6 + b : b * 1e6 + a;
      aretes.set(cle, (aretes.get(cle) || 0) + 1);
    }
  const bord = new Set();
  for (const [cle, n] of aretes)
    if (n === 1) bord.add(Math.floor(cle / 1e6)).add(cle % 1e6);
  const exterieur = [...bord].filter((i) => mouvement(i) < 1e-4);
  if (!exterieur.length) return;

  // la peau juste en dessous d'un point (monde) : position, normale lissée, UV
  const rayon = new THREE.Raycaster(), bas = new THREE.Vector3(0, -1, 0);
  const pg = peau.geometry, normalePeau = new THREE.Matrix3().getNormalMatrix(peau.matrixWorld);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), bc = new THREE.Vector3();
  const sous = (p) => {
    rayon.set(p.clone().setY(p.y + 0.5), bas);
    const h = rayon.intersectObject(peau, false)[0];
    if (!h) return null;
    const f = h.face, ids = [f.a, f.b, f.c];
    A.fromBufferAttribute(pg.attributes.position, f.a).applyMatrix4(peau.matrixWorld);
    B.fromBufferAttribute(pg.attributes.position, f.b).applyMatrix4(peau.matrixWorld);
    Cc.fromBufferAttribute(pg.attributes.position, f.c).applyMatrix4(peau.matrixWorld);
    THREE.Triangle.getBarycoord(h.point, A, B, Cc, bc);
    const n = new THREE.Vector3();
    ids.forEach((j, k) => n.addScaledVector(new THREE.Vector3().fromBufferAttribute(pg.attributes.normal, j), bc.getComponent(k)));
    return { point: h.point, normale: n.applyMatrix3(normalePeau).normalize(), uv: h.uv };
  };
  const monde = (i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(oeil.matrixWorld);

  // 1. texture recalée (même décalage partout)
  let du = 0, dv = 0, n = 0;
  for (const i of exterieur) {
    const h = sous(monde(i));
    if (!h?.uv) continue;
    du += h.uv.x - U.getX(i);
    dv += h.uv.y - U.getY(i);
    n++;
  }
  if (n) for (let i = 0; i < U.count; i++) U.setXY(i, U.getX(i) + du / n, U.getY(i) + dv / n);

  // 2. bande près du bord extérieur : hauteur, normale, couleur de la peau
  const bordMonde = exterieur.map(monde);
  const inverse = oeil.matrixWorld.clone().invert();
  const normaleLocale = new THREE.Matrix3().getNormalMatrix(inverse);
  const n0 = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    if (mouvement(i) > R.mouvementMax) continue;
    const p = monde(i);
    let d = Infinity;
    for (const q of bordMonde) d = Math.min(d, p.distanceTo(q));
    if (d >= R.largeur) continue;
    const t = d / R.largeur;
    const w = 1 - t * t * (3 - 2 * t); // 1 au bord, 0 à la fin de la bande
    const h = sous(p);
    if (!h) continue;
    n0.fromBufferAttribute(N, i).lerp(h.normale.clone().applyMatrix3(normaleLocale).normalize(), w).normalize();
    N.setXYZ(i, n0.x, n0.y, n0.z);
    if (C) C.setXYZ(i, C.getX(i) + (1 - C.getX(i)) * w, C.getY(i) + (1 - C.getY(i)) * w, C.getZ(i) + (1 - C.getZ(i)) * w);
    p.y += (h.point.y - p.y) * w;
    p.applyMatrix4(inverse);
    P.setXYZ(i, p.x, p.y, p.z);
  }
  for (const a of [P, N, U, C]) if (a) a.needsUpdate = true;
}
