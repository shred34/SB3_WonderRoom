// Scène 3D : plateforme de peau, chaussure + chewing-gum, 6 boutons.
// Aucun import Firebase ici : App.js pilote la scène avec les méthodes publiques.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { creerChaussure } from "./chaussure.js";
import { creerBoutons } from "./boutons.js";
import { creerNez } from "./nez.js";
import { pouet } from "./sons.js";

// "/nez.glb" retiré en attendant la nouvelle version du nez (validée dans Blender)
const MODELES = ["/plateforme_web.glb", "/chaussure.glb", "/boutons.glb"];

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
// chaussure : marche / arrêt (le bouton reste enfoncé) ; nez : un cycle par clic
const BOUTON_DE = { chaussure: "rose", nez: "jaune" };

export default class Scene3D {
  /** @param {HTMLElement} container élément (avec une taille CSS) où dessiner */
  constructor(container) {
    this.container = container;
    this.onBoutonClique = null; // (nom) => {} : rose, noir, orange, jaune, rouge, bleu
    this.animations = {}; // nom -> contrôleur (activer / desactiver)
    this.voulu = { chaussure: false }; // état demandé, même avant la fin du chargement
    this.boutons = null;
    this.detruit = false;

    this.rendu = new THREE.WebGLRenderer({ antialias: true });
    this.rendu.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.rendu.toneMapping = THREE.AgXToneMapping;
    this.rendu.domElement.style.display = "block";
    this.rendu.domElement.style.touchAction = "none";
    container.appendChild(this.rendu.domElement);

    this.scene = new THREE.Scene();
    // Background : dégradé de trois roses
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 512;

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 512);

    gradient.addColorStop(0, "#ff0059"); // rose très clair
    gradient.addColorStop(0.5, "#e27f9b"); // rose poudré
    gradient.addColorStop(1, "#ff0059"); // rose soutenu

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 512);

    this.scene.background = new THREE.CanvasTexture(canvas);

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
    if (anim) this.voulu[nom] ? anim.activer() : anim.desactiver();
  }

  basculerAnimation(nom) {
    this.setAnimation(nom, !this.voulu[nom]);
  }

  estActive(nom) {
    return Boolean(this.voulu[nom]);
  }

  /**
   * Joue une animation une fois (ex. "nez" : souflet + morve + son).
   * Son bouton reste enfoncé pendant le cycle ; un clic pendant le cycle est ignoré.
   */
  declencher(nom) {
    const anim = this.animations[nom];
    const bouton = BOUTON_DE[nom];
    if (!anim?.jouer)
      return console.warn(`Animation à déclencher inconnue : ${nom}`);
    if (bouton) this.boutons?.setEnfonce(bouton, true);
    const lance = anim.jouer(
      () => bouton && this.boutons?.setEnfonce(bouton, false),
    );
    if (lance && nom === "nez") pouet(6 / 24, 0.75); // le souflet part à la frame 6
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
    // Les lumières de Blender ne sont pas exportées : elles sont définies ici.
    const pmrem = new THREE.PMREMGenerator(this.rendu);
    const piece = new RoomEnvironment();
    this.environnement = pmrem.fromScene(piece, 0.04);
    piece.dispose();
    pmrem.dispose();
    this.scene.environment = this.environnement.texture;
    this.scene.environmentIntensity = 0.7; // lumière ambiante + reflets
    const soleil = new THREE.DirectionalLight(0xffffff, 1.6);
    soleil.position.set(3, 6, 3); // lumière principale
    this.scene.add(soleil);
  }

  async charger() {
    const chargeur = new GLTFLoader();
    const modeles = await Promise.all(
      MODELES.map((url) => chargeur.loadAsync(url)),
    );
    const [plateforme, chaussure, boutons, nez] = modeles;
    if (this.detruit) {
      // détruite pendant le chargement
      modeles.forEach((g) => this.liberer(g.scene));
      return;
    }
    this.scene.add(...modeles.map((g) => g.scene));
    this.animations.chaussure = creerChaussure(chaussure);
    if (nez) this.animations.nez = creerNez(nez);
    this.boutons = creerBoutons(
      boutons,
      this.camera,
      this.rendu.domElement,
      (nom) => this.onBoutonClique?.(nom),
    );
    for (const [nom, actif] of Object.entries(this.voulu))
      if (actif) this.setAnimation(nom, true);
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
