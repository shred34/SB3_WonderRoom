// Les boutons : clic, compression (morph "appuie") avec rebond.
// Fichier sans Firebase : il signale seulement les clics via surClic(nom).
import * as THREE from "three";

// Convert the existing Blender mesh suffixes to the English IDs used by the app.
const NOMS_BOUTONS_MODELE = {
  rose: "pink",
  jaune: "green",
  rouge: "red",
  bleu: "blue",
  noir: "black",
};

export function nomBoutonDepuisModele(nom) {
  return NOMS_BOUTONS_MODELE[nom] ?? nom;
}

// Le modèle a un bouton jaune, mais c'est un bouton vert : on ne repeint que la part
// « jaune » de chaque sommet. Le centre devient vert ; l'anneau rougeâtre et le bord
// couleur peau du bouton gardent leur dégradé d'origine (comme un vrai bouton).
const COULEURS_REPEINTES = { green: "#6e8a3f" }; // vert sale, un peu olive

function repeindre(mesh, hex) {
  const c = mesh.geometry.attributes.color;
  if (!c) return;
  const vert = new THREE.Color(hex); // (linéaire)
  // couleurs du modèle (linéaires) : bord peau et centre jaune
  const peau = [0.67, 0.34, 0.33], centre = [0.88, 0.46, 0.04];
  const dir = centre.map((v, k) => v - peau[k]);
  const dir2 = dir.reduce((a, v) => a + v * v, 0);
  const ecart = [vert.r - centre[0], vert.g - centre[1], vert.b - centre[2]];
  for (let i = 0; i < c.count; i++) {
    const v = [c.getX(i), c.getY(i), c.getZ(i)];
    // part de jaune de ce sommet : 1 au centre, 0 sur la peau et la rougeur
    const w = Math.min(1, Math.max(0, v.reduce((a, x, k) => a + (x - peau[k]) * dir[k], 0) / dir2));
    c.setXYZ(i, ...v.map((x, k) => Math.min(1, Math.max(0, x + w * ecart[k]))));
  }
  c.needsUpdate = true;
}

export function creerBoutons(gltf, camera, element, surClic = () => {}) {
  const boutons = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.name.startsWith("bouton_")) return;
    o.morphTargetInfluences.fill(0);
    o.material.depthWrite = true;
    o.material.polygonOffset = true; // évite le scintillement au raccord peau
    o.material.polygonOffsetFactor = -2;
    const couleur = COULEURS_REPEINTES[nomBoutonDepuisModele(o.name.slice(7))];
    if (couleur) repeindre(o, couleur);
    boutons.push({
      nom: nomBoutonDepuisModele(o.name.slice(7)),
      objet: o,
      v: 0,
      vitesse: 0,
      tenu: false,
      minimum: 0,
      enfonce: false,
    });
  });

  const rayon = new THREE.Raycaster(),
    souris = new THREE.Vector2();
  const ecoutes = new AbortController(); // pour tout retirer dans dispose()
  const options = { signal: ecoutes.signal };
  function sous(e) {
    const r = element.getBoundingClientRect();
    souris.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      (-(e.clientY - r.top) / r.height) * 2 + 1,
    );
    rayon.setFromCamera(souris, camera);
    const touche = rayon.intersectObjects(
      boutons.map((b) => b.objet),
      false,
    )[0];
    return touche && boutons.find((b) => b.objet === touche.object);
  }

  let presse = null,
    x0 = 0,
    y0 = 0;
  element.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      presse = sous(e);
      x0 = e.clientX;
      y0 = e.clientY;
      if (presse) {
        presse.tenu = true;
        presse.minimum = 0.12;
      }
    },
    options,
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (!presse) return;
      presse.tenu = false;
      // un glisser n'est pas un clic. Un clic bascule le bouton : il reste
      // enfoncé, et un second clic le relâche.
      if (
        Math.hypot(e.clientX - x0, e.clientY - y0) < 8 &&
        sous(e) === presse
      ) {
        presse.enfonce = !presse.enfonce;
        surClic(presse.nom, presse.enfonce);
      }
      presse = null;
    },
    options,
  );
  window.addEventListener(
    "pointercancel",
    () => {
      if (presse) presse.tenu = false;
      presse = null;
    },
    options,
  );
  element.addEventListener(
    "pointermove",
    (e) => {
      element.style.cursor = sous(e) ? "pointer" : "";
    },
    options,
  );

  return {
    appuyer(nom) {
      // enfonce un bouton sans clic (à distance)
      const b = boutons.find((x) => x.nom === nom);
      if (b) b.minimum = 0.18;
    },
    setEnfonce(nom, enfonce) {
      // fixe l'état enfoncé / relâché
      const b = boutons.find((x) => x.nom === nom);
      if (b) b.enfonce = Boolean(enfonce);
    },
    estEnfonce: (nom) => Boolean(boutons.find((x) => x.nom === nom)?.enfonce),
    dispose: () => ecoutes.abort(),
    update(dt) {
      // à appeler à chaque image
      dt = Math.min(dt, 0.05);
      for (const b of boutons) {
        b.minimum = Math.max(0, b.minimum - dt);
        const cible = b.tenu || b.enfonce || b.minimum > 0 ? 1 : 0;
        // ressort : s'enfonce vite, remonte avec un petit rebond
        const raideur = cible ? 900 : 320,
          frein = cible ? 48 : 13;
        for (let i = 0; i < 4; i++) {
          b.vitesse += (((cible - b.v) * raideur - b.vitesse * frein) * dt) / 4;
          b.v += (b.vitesse * dt) / 4;
        }
        b.objet.morphTargetInfluences[0] = b.v;
      }
    },
    liste: boutons,
  };
}
