// Crasse sous la chaussure : une empreinte de semelle sale, collée sur la peau
// (DecalGeometry), avec un peu de salissure qui déborde sur les côtés.
// La forme vient de la vraie semelle (les sommets du bas de la chaussure posée).
import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

const MARGE = 1; // place autour de la semelle dans le décalque (m)
const TAILLE_TEX = 1024;
const DEBORD_AVANT = 0.032; // de la mi-chaussure à la pointe, la crasse déborde de ça sur le côté (part de la longueur)
const RESSERRE = 0.95; // contour de l'empreinte un peu rentré (1 = semelle exacte)

// hasard à graine fixe : l'empreinte est la même à chaque chargement
let graine = 7319;
const hasard = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296;

export function creerCrasseChaussure(chaussure, peau, camera) {
  graine = 7319;
  const maillage = chaussure.scene.getObjectByName("chaussure_web");
  if (!maillage || !peau) return null;
  chaussure.scene.updateMatrixWorld(true);
  peau.updateMatrixWorld(true);

  // --- 1. la semelle : sommets du bas de la chaussure (au repos), en coordonnées monde ---
  const pos = maillage.geometry.attributes.position,
    v = new THREE.Vector3();
  const tous = [];
  let yMin = Infinity,
    yMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(maillage.matrixWorld);
    tous.push(v.clone());
    yMin = Math.min(yMin, v.y);
    yMax = Math.max(yMax, v.y);
  }
  const semelle = tous.filter((p) => p.y < yMin + (yMax - yMin) * 0.12);

  // --- 2. repère de la semelle : centre + axe de la longueur (ACP au sol) ---
  const centre = semelle
    .reduce((a, p) => a.add(p), new THREE.Vector3())
    .divideScalar(semelle.length);
  let xx = 0,
    zz = 0,
    xz = 0;
  for (const p of semelle) {
    const dx = p.x - centre.x,
      dz = p.z - centre.z;
    xx += dx * dx;
    zz += dz * dz;
    xz += dx * dz;
  }
  const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
  const axeX = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)); // longueur
  const axeZ = new THREE.Vector3(0, 1, 0); // projette depuis le haut
  const axeY = new THREE.Vector3().crossVectors(axeZ, axeX); // largeur
  let lMin = Infinity,
    lMax = -Infinity,
    wMin = Infinity,
    wMax = -Infinity;
  for (const p of semelle) {
    const d = v.subVectors(p, centre);
    const l = d.dot(axeX),
      w = d.dot(axeY);
    lMin = Math.min(lMin, l);
    lMax = Math.max(lMax, l);
    wMin = Math.min(wMin, w);
    wMax = Math.max(wMax, w);
  }
  centre
    .addScaledVector(axeX, (lMin + lMax) / 2)
    .addScaledVector(axeY, (wMin + wMax) / 2);
  const taille = new THREE.Vector3(
    lMax - lMin + 2 * MARGE,
    wMax - wMin + 2 * MARGE,
    0.6,
  );

  // --- 3. le décalque collé sur la peau ---
  const orientation = new THREE.Euler().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(axeX, axeY, axeZ),
  );
  const geo = new DecalGeometry(peau, centre, orientation, taille);

  // --- 4. la texture : empreinte dessinée au même endroit que la semelle ---
  const projecteur = new THREE.Matrix4()
    .makeRotationFromEuler(orientation)
    .setPosition(centre)
    .invert();
  const versTex = (p) => {
    const q = v.copy(p).applyMatrix4(projecteur);
    return [
      (0.5 + q.x / taille.x) * TAILLE_TEX,
      (1 - (0.5 + q.y / taille.y)) * TAILLE_TEX,
    ];
  };
  // le talon : du côté du col de la chaussure (ses sommets les plus hauts)
  const col = tous.filter((p) => p.y > yMin + (yMax - yMin) * 0.85);
  const talonX =
    col.reduce((s, p) => s + versTex(p)[0], 0) / Math.max(1, col.length);
  // le côté de la chaussure tourné vers la caméra (celui qu'on voit)
  const versCamera = new THREE.Vector3(0, -1, 0);           // bas de l'écran, au sol
  if (camera) versCamera.applyQuaternion(camera.quaternion);
  versCamera.y = 0;
  const visibleEnHaut = axeY.dot(versCamera) > 0;           // +Y projecteur = haut de la texture
  const tex = dessinerEmpreinte(semelle.map(versTex), talonX, visibleEnHaut);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  const crasse = new THREE.Mesh(geo, mat);
  crasse.receiveShadow = true; // l'ombre de la chaussure tombe aussi dessus
  crasse.renderOrder = 1;
  return crasse;
}

/** bruit doux (0..1) : une grille de valeurs au hasard, agrandie et lissée */
function bruit(T, cases) {
  const petit = document.createElement("canvas");
  petit.width = petit.height = cases;
  const p = petit.getContext("2d");
  const im = p.createImageData(cases, cases);
  for (let i = 0; i < cases * cases; i++) {
    const v = hasard() * 255;
    im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v;
    im.data[i * 4 + 3] = 255;
  }
  p.putImageData(im, 0, 0);
  const grand = document.createElement("canvas");
  grand.width = grand.height = T;
  const q = grand.getContext("2d");
  q.imageSmoothingEnabled = true;
  q.imageSmoothingQuality = "high";
  q.filter = `blur(${T / cases / 3}px)`;
  q.drawImage(petit, 0, 0, T, T);
  const src = q.getImageData(0, 0, T, T).data,
    out = new Float32Array(T * T);
  for (let i = 0; i < T * T; i++) out[i] = src[i * 4] / 255;
  return out;
}

/**
 * Contour de la semelle qui suit ses creux (la cambrure) : la semelle est découpée
 * en tranches le long de la chaussure, et pour chacune on garde son bord gauche et
 * son bord droit. Les tranches sans sommet sont interpolées, puis le tout est lissé.
 */
function contourSemelle(points, N = 36) {
  let x0 = Infinity, x1 = -Infinity;
  for (const [x] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const haut = new Array(N).fill(null), bas = new Array(N).fill(null);
  for (const [x, y] of points) {
    const i = Math.min(N - 1, Math.floor(((x - x0) / (x1 - x0)) * N));
    haut[i] = haut[i] === null ? y : Math.min(haut[i], y);
    bas[i] = bas[i] === null ? y : Math.max(bas[i], y);
  }
  // tranches vides : interpolation entre les voisines pleines
  const remplir = (t) => {
    for (let i = 0; i < N; i++) {
      if (t[i] !== null) continue;
      let a = i - 1; while (a >= 0 && t[a] === null) a--;
      let b = i + 1; while (b < N && t[b] === null) b++;
      if (a < 0) t[i] = t[b]; else if (b >= N) t[i] = t[a];
      else t[i] = t[a] + ((t[b] - t[a]) * (i - a)) / (b - a);
    }
  };
  remplir(haut); remplir(bas);
  const lisser = (t) => t.map((v, i) => (t[Math.max(0, i - 1)] + 2 * v + t[Math.min(N - 1, i + 1)]) / 4);
  return { x0, x1, haut: lisser(lisser(haut)), bas: lisser(lisser(bas)) };
}

/**
 * dessine l'empreinte sale : organique (plaques, trous propres au hasard), plus
 * dense au centre, contour du talon plus sale, et un débord sur le côté de la
 * mi-chaussure vers l'avant. La forme suit les creux de la semelle.
 */
function dessinerEmpreinte(points, talonX, visibleEnHaut) {
  const T = TAILLE_TEX;
  const semelle = contourSemelle(points);
  const { x0, x1 } = semelle;
  const N = semelle.haut.length, longueur = x1 - x0;
  const lisse = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // position le long de la chaussure : 0 au talon, 1 à la pointe
  const talonAuDebut = Math.abs(talonX - x0) < Math.abs(talonX - x1);
  const versAvant = (x) => { const u = (x - x0) / longueur; return talonAuDebut ? u : 1 - u; };
  // côté visible : de la mi-chaussure vers l'avant, la crasse déborde plus à l'extérieur
  const avant = (i) => lisse(0.4, 0.65, versAvant(x0 + ((i + 0.5) / N) * longueur));
  const debord = (i) => longueur * DEBORD_AVANT * avant(i);
  const haut = semelle.haut.map((v, i) => (visibleEnHaut ? v - debord(i) : v));
  const bas = semelle.bas.map((v, i) => (visibleEnHaut ? v : v + debord(i)));

  /** remplit la semelle (chaque tranche resserrée vers son milieu de k) et lit son alpha */
  const lire = (k, flou) => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = T;
    const x = cv.getContext("2d");
    x.filter = `blur(${flou}px)`;
    const xi = (i) => x0 + ((i + 0.5) / N) * longueur;
    const xm = (x0 + x1) / 2;
    const X = (v) => xm + (v - xm) * k;
    const Y = (i, v) => { const mi = (haut[i] + bas[i]) / 2; return mi + (v - mi) * k; };
    x.beginPath();
    x.moveTo(X(x0), Y(0, (haut[0] + bas[0]) / 2));
    for (let i = 0; i < N; i++) x.lineTo(X(xi(i)), Y(i, haut[i]));
    x.lineTo(X(x1), Y(N - 1, (haut[N - 1] + bas[N - 1]) / 2));
    for (let i = N - 1; i >= 0; i--) x.lineTo(X(xi(i)), Y(i, bas[i]));
    x.closePath();
    x.fillStyle = "#000";
    x.fill();
    return x.getImageData(0, 0, T, T).data;
  };
  const masque = lire(RESSERRE, T * 0.003);           // la semelle (bord doux)
  const coeur = lire(RESSERRE, longueur * 0.12);      // fort au centre, faible au bord
  // taille des plaques calée sur la semelle (pas sur toute la texture)
  const k = T / longueur;
  const bruit1 = bruit(T, Math.round(7 * k)), bruit2 = bruit(T, Math.round(11 * k)), bruit3 = bruit(T, Math.round(28 * k));

  const c = document.createElement("canvas");
  c.width = c.height = T;
  const g = c.getContext("2d");
  const img = g.createImageData(T, T), d = img.data;
  // bruit combiné, normalisé sur la semelle : toujours la même part de sale / propre
  const brut = new Float32Array(T * T);
  let somme = 0, somme2 = 0, nb = 0;
  for (let i = 0; i < T * T; i++) {
    if (masque[i * 4 + 3] === 0) continue;
    const v = bruit1[i] * 0.6 + bruit2[i] * 0.3 + bruit3[i] * 0.1;
    brut[i] = v; somme += v; somme2 += v * v; nb++;
  }
  const moyenne = somme / nb, ecart = Math.sqrt(Math.max(1e-6, somme2 / nb - moyenne * moyenne));
  for (let i = 0; i < T * T; i++) {
    const m = masque[i * 4 + 3] / 255;
    if (m === 0) continue;
    const grain = 0.75 + hasard() * 0.25;
    const centre = lisse(0.35, 0.8, coeur[i * 4 + 3] / 255);
    // bruit contrasté : des zones sales, d'autres propres (trous au hasard)
    const n = 0.5 + ((brut[i] - moyenne) / ecart) * 0.28;
    const tache = lisse(0.55, 0.8, n + centre * 0.12);
    let a = m * tache * (0.2 + 0.8 * centre) * grain * 0.6;          // discret
    // + le contour du talon : une bordure de crasse, irrégulière elle aussi
    const talon = 1 - lisse(longueur * 0.08, longueur * 0.42, Math.abs((i % T) - talonX));
    a = Math.min(1, a + m * (1 - centre) * talon * lisse(0.15, 0.45, n) * grain * 1.1);
    // + le bord du côté visible, de la mi-chaussure vers l'avant (là où ça déborde)
    const px = i % T, py = Math.floor(i / T);
    // tranche (fractionnaire) et position en travers : transitions douces, sans marches
    const fs = Math.min(N - 1, Math.max(0, ((px - x0) / longueur) * N - 0.5));
    const i0 = Math.floor(fs), i1 = Math.min(N - 1, i0 + 1), f = fs - i0;
    const milieu = ((haut[i0] + bas[i0]) * (1 - f) + (haut[i1] + bas[i1]) * f) / 2;
    const demi = Math.max(1, ((bas[i0] - haut[i0]) * (1 - f) + (bas[i1] - haut[i1]) * f) / 2);
    const travers = (py - milieu) / demi * (visibleEnHaut ? -1 : 1);   // 1 = bord visible
    const cote = lisse(0.2, 0.85, travers) * lisse(0.4, 0.65, versAvant(px));
    a = Math.min(1, a + m * (1 - centre) * cote * lisse(0.08, 0.45, n) * grain * 0.75);
    const teinte = bruit2[i];                                        // boue sombre ↔ terre plus claire
    d[i * 4] = 32 + teinte * 40;
    d[i * 4 + 1] = 24 + teinte * 30;
    d[i * 4 + 2] = 17 + teinte * 20;
    d[i * 4 + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
