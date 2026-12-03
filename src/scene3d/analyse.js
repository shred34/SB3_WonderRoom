// Outil de développement : analyse du placement, VU DEPUIS LA CAMÉRA.
// Joue toutes les animations image par image et accumule, pour chaque élément,
// toute la zone d'écran qu'il occupe pendant son mouvement. Les zones de deux
// éléments qui se chevauchent sont marquées en rouge, avec la liste des conflits.
// Vérifie aussi en 3D si le faisceau du laser traverse un objet.
//
// Utilisation (console du navigateur, en mode dev) :
//   const m = await import("/src/scene3d/analyse.js");
//   const r = await m.analyserPlacement(window.__scene3d);
//   r.image (dataURL JPEG), r.conflits, r.faisceauBloque
import * as THREE from "three";

const COULEURS = [
  [255, 170, 0], [0, 170, 255], [170, 0, 255], [0, 200, 120], [255, 0, 170],
  [120, 120, 255], [200, 200, 0], [0, 230, 230], [255, 120, 80], [150, 80, 40],
  [80, 200, 80], [200, 80, 200],
];

export async function analyserPlacement(s3d, { duree = 11, retour = 5, pas = 1 / 20, largeur = 480 } = {}) {
  const { rendu, scene, camera } = s3d;
  const elements = Object.entries(s3d.objets);
  const taille = rendu.getSize(new THREE.Vector2());
  const W = largeur, H = Math.round((largeur * taille.y) / taille.x);
  const cible = new THREE.WebGLRenderTarget(W, H);
  const pixels = new Uint8Array(W * H * 4);
  const blanc = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });

  // chaque élément sur son propre calque (32 max : calques 1..)
  elements.forEach(([, objets], k) => objets.forEach((o) => o.traverse((x) => x.layers.enable(k + 1))));
  const masques = elements.map(() => new Uint8Array(W * H));
  const repos = elements.map(() => new Uint8Array(W * H));

  const camMasque = camera.clone();
  function capturer(dest) {
    const sprites = [];
    // sprites (fumée...) et faisceau du laser (en l'air, contrôlé à part en 3D) exclus
    scene.traverse((o) => { if ((o.isSprite || o.name === "faisceau") && o.visible) { sprites.push(o); o.visible = false; } });
    const fond = scene.background, ovr = scene.overrideMaterial;
    scene.background = null;
    scene.overrideMaterial = blanc;
    rendu.setRenderTarget(cible);
    elements.forEach((_, k) => {
      camMasque.layers.set(k + 1);
      rendu.setClearColor(0x000000, 0);
      rendu.clear();
      rendu.render(scene, camMasque);
      rendu.readRenderTargetPixels(cible, 0, 0, W, H, pixels);
      const m = dest[k];
      for (let i = 0; i < W * H; i++) if (pixels[i * 4 + 3] > 0) m[i] = 1;
    });
    rendu.setRenderTarget(null);
    scene.overrideMaterial = ovr;
    scene.background = fond;
    sprites.forEach((o) => (o.visible = true));
  }

  // --- pause de la boucle, puis lecture des animations à la main ---
  rendu.setAnimationLoop(null);
  const voulu = { ...s3d.voulu };
  const animer = (t) => {
    for (const a of Object.values(s3d.animations)) a.update(t);
    s3d.boutons?.update(t);
  };
  try {
    capturer(repos);
    capturer(masques);
    for (const nom of Object.keys(s3d.animations)) s3d.setAnimation(nom, true);
    for (let t = 0; t < duree; t += pas) { animer(pas); capturer(masques); await new Promise((r) => setTimeout(r)); }
    for (const nom of Object.keys(s3d.animations)) s3d.setAnimation(nom, false);
    for (let t = 0; t < retour; t += pas) { animer(pas); capturer(masques); await new Promise((r) => setTimeout(r)); }
  } finally {
    for (const [nom, actif] of Object.entries(voulu)) s3d.setAnimation(nom, actif);
    rendu.setAnimationLoop(() => s3d.boucle());
  }

  // --- conflits : pixels où deux zones se chevauchent ---
  const conflits = [];
  const compte = (m) => m.reduce((a, v) => a + v, 0);
  for (let a = 0; a < elements.length; a++) {
    for (let b = a + 1; b < elements.length; b++) {
      let n = 0;
      for (let i = 0; i < W * H; i++) if (masques[a][i] && masques[b][i]) n++;
      if (n === 0) continue;
      const part = n / Math.max(1, Math.min(compte(masques[a]), compte(masques[b])));
      conflits.push({ a: elements[a][0], b: elements[b][0], pixels: n, part: Math.round(part * 100) });
    }
  }
  conflits.sort((x, y) => y.part - x.part);

  // --- faisceau du laser : traverse-t-il un objet (en 3D) ? ---
  const laser = s3d.animations.oeil?.laser;
  const faisceauBloque = [];
  if (laser?.courbe) {
    // vrai lancer de rayon sur les maillages (pas sur les boîtes : trop grossier)
    const cibles = Object.entries(s3d.objets).filter(([nom]) => !nom.startsWith("oeil") && !nom.startsWith("bouton"));
    const p = new THREE.Vector3(), dir = new THREE.Vector3(), rc = new THREE.Raycaster();
    for (let i = 0; i <= 80; i++) {
      laser.courbe.getPoint(i / 80, p);
      dir.subVectors(p, laser.source);
      const L = dir.length();
      rc.set(laser.source, dir.normalize());
      rc.far = L - 0.03;
      for (const [nom, objets] of cibles) {
        if (rc.intersectObjects(objets, true).some((h) => h.object.visible)) {
          faisceauBloque.push({ k: i / 80, nom, point: p.clone() });
          break;
        }
      }
    }
  }

  // --- image : la vue normale + zones colorées + conflits en rouge ---
  rendu.setRenderTarget(cible);
  rendu.setClearColor(0xf2b6d6, 1);
  rendu.clear();
  rendu.render(scene, camera);
  rendu.readRenderTargetPixels(cible, 0, 0, W, H, pixels);
  rendu.setRenderTarget(null);
  rendu.setClearColor(0x000000, 0);
  cible.dispose();

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const src = ((H - 1 - y) * W + x) * 4, dst = (y * W + x) * 4, i = (H - 1 - y) * W + x;
      let r = pixels[src] * 0.55, gg = pixels[src + 1] * 0.55, b = pixels[src + 2] * 0.55, n = 0;
      elements.forEach((_, k) => {
        if (!masques[k][i]) return;
        n++;
        const [cr, cg, cb] = COULEURS[k % COULEURS.length];
        r = r * 0.6 + cr * 0.4; gg = gg * 0.6 + cg * 0.4; b = b * 0.6 + cb * 0.4;
      });
      if (n >= 2) { r = 255; gg = 0; b = 0; }
      img.data[dst] = r; img.data[dst + 1] = gg; img.data[dst + 2] = b; img.data[dst + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  // contour de la position au repos + nom de chaque élément
  g.font = "bold 11px sans-serif";
  g.textAlign = "center";
  elements.forEach(([nom], k) => {
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < W * H; i++) if (repos[k][i]) { sx += i % W; sy += H - 1 - Math.floor(i / W); n++; }
    if (!n) return;
    const [cr, cg, cb] = COULEURS[k % COULEURS.length];
    g.fillStyle = "rgba(0,0,0,0.65)";
    const w = g.measureText(nom).width + 8;
    g.fillRect(sx / n - w / 2, sy / n - 8, w, 15);
    g.fillStyle = `rgb(${cr},${cg},${cb})`;
    g.fillText(nom, sx / n, sy / n + 3);
  });
  // tracé du laser au sol + points où le faisceau traverse un objet
  if (laser?.courbe) {
    const v = new THREE.Vector3();
    const ecran = (q) => { v.copy(q).project(camera); return [(v.x * 0.5 + 0.5) * W, (1 - (v.y * 0.5 + 0.5)) * H]; };
    g.strokeStyle = "rgba(255,255,255,0.9)";
    g.lineWidth = 1.5;
    g.setLineDash([4, 3]);
    g.beginPath();
    for (let i = 0; i <= 80; i++) {
      const [x, y] = ecran(laser.courbe.getPoint(i / 80, new THREE.Vector3()));
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = "#ff0000";
    g.lineWidth = 2;
    for (const f of faisceauBloque) {
      const [x, y] = ecran(f.point);
      g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke();
    }
  }

  return {
    image: c.toDataURL("image/jpeg", 0.88),
    conflits,
    faisceauBloque: faisceauBloque.map((f) => `${Math.round(f.k * 100)}% du tracé : traverse ${f.nom}`),
  };
}

/** lance l'analyse et l'affiche par-dessus la page (clic pour fermer) */
export async function afficherAnalyse(s3d) {
  const attente = document.createElement("div");
  attente.textContent = "Analyse du placement en cours…";
  attente.style.cssText = "position:fixed;top:12px;left:12px;z-index:99999;background:#000c;color:#fff;padding:8px 12px;font:14px sans-serif;border-radius:6px";
  document.body.appendChild(attente);
  const r = await analyserPlacement(s3d, { largeur: 900 });
  attente.remove();

  const fond = document.createElement("div");
  fond.style.cssText = "position:fixed;inset:0;z-index:99999;background:#222;display:flex;gap:16px;padding:16px;box-sizing:border-box;cursor:pointer;font:13px sans-serif;color:#eee";
  const img = document.createElement("img");
  img.src = r.image;
  img.style.cssText = "flex:1;min-width:0;object-fit:contain";
  const liste = document.createElement("div");
  liste.style.cssText = "width:300px;overflow:auto";
  const ligne = (t, gras) => { const d = document.createElement("div"); d.textContent = t; d.style.cssText = `margin:3px 0;${gras ? "font-weight:bold;margin-top:12px" : ""}`; liste.appendChild(d); };
  ligne("Chevauchements (vus de la caméra, animations comprises)", true);
  for (const c of r.conflits.filter((c) => c.part >= 3)) ligne(`${c.a} ↔ ${c.b} : ${c.part} %`);
  ligne("Faisceau du laser qui traverse un objet", true);
  if (!r.faisceauBloque.length) ligne("aucun");
  for (const f of r.faisceauBloque) ligne(f);
  ligne("Clic pour fermer", true);
  fond.append(img, liste);
  fond.onclick = () => fond.remove();
  document.body.appendChild(fond);
  return r;
}
