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

export function creerBoutons(gltf, camera, element, surClic = () => {}) {
  const boutons = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.name.startsWith("bouton_")) return;
    o.morphTargetInfluences.fill(0);
    o.material.depthWrite = true;
    o.material.polygonOffset = true; // évite le scintillement au raccord peau
    o.material.polygonOffsetFactor = -2;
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
