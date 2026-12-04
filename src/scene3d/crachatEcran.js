// Le crachat puissant : il part des lèvres de la bouche, vole vers la caméra et
// s'écrase sur l'écran (« sur la vitre »). La glaire reste collée un instant (tenue),
// puis coule toute seule hors de l'écran : le bas d'abord, le haut suit.
//   lancer(origine) : départ du vol (point des lèvres, en coordonnées monde)
//   glisser()       : la glaire glisse et quitte l'écran
//   update(dt)      : à chaque image
//   dessiner(rendu) : après le rendu de la scène (calque par-dessus l'image)
import * as THREE from "three";

export const REGLAGES_GLAIRE = {
  impact: [0.6, 0.33], // où elle s'écrase sur l'écran (0..1, depuis le haut à gauche)
  taille: 1.5, // hauteur de la zone de la glaire (part de la hauteur de l'écran)
  largeur: 1.3, // étirement en largeur (1 = forme d'origine)
  flou: 1, // flou de mise au point (la netteté reste sur la plateforme) : 0 = net
  opaciteFine: 0.3, // opacité des parties fines (0 = transparentes, 1 = opaques)
  couleur: "#d9d1a6", // glaire sur l'écran : même teinte que le crachat en vol, tel qu'on le voit
  couleurVol: "#d6e23c", // salive du petit crachat au sol (bouche.js)
  // la boule en vol : même teinte qu'à l'écran une fois éclairée par la scène
  // (la lueur la rend moins dépendante des lumières ; translucide, on voit un peu à travers)
  couleurBoule: "#e8f2aa",
  lueurBoule: "#e6eaa8",
  forceLueurBoule: 0.55,
  opaciteBoule: 0.8,
  dureeVol: 0.38, // s
  dureeImpact: 0.32, // s : l'étalement
  tenue: 0.5, // s : la glaire reste collée un instant, puis coule toute seule
  dureeGlisse: 3.0, // s : la glissade jusqu'à sortir de l'écran
  retardHaut: 0.5, // s : le haut de l'écran commence à couler après le bas
  gravite: 2.2, // accélération de la coulée (écrans / s²)
};

// hasard à graine fixe : la glaire a toujours la même forme
let graine = 4242;
const hasard = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296;

/** bruit doux (0..1) sur une grille agrandie : sert à déformer la forme */
function bruitDoux(T, cases) {
  const v = Array.from({ length: (cases + 1) * (cases + 1) }, () => hasard());
  return (x, y) => {
    const fx = (x / T) * cases, fy = (y / T) * cases;
    const i = Math.min(cases - 1, Math.floor(fx)), j = Math.min(cases - 1, Math.floor(fy));
    const tx = fx - i, ty = fy - j;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v[j * (cases + 1) + i], b = v[j * (cases + 1) + i + 1];
    const c = v[(j + 1) * (cases + 1) + i], d = v[(j + 1) * (cases + 1) + i + 1];
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };
}

/**
 * carte de hauteur de la glaire (blanc = épais), forme organique en plusieurs parties :
 *  - une masse principale très déformée (amas qui serpente, puis tordu) ;
 *  - des masses secondaires irrégulières autour ;
 *  - des chemins de glaire courbes qui relient chaque masse à la principale ;
 *  - quelques gouttelettes et coulures ; puis une déformation douce (lissée).
 */
function textureForme() {
  graine = 4242;
  const T = 512, c = document.createElement("canvas");
  c.width = c.height = T;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, T, T);
  g.globalCompositeOperation = "lighter";
  const masse = (x, y, r, a = 1, etire = 1, angle = 0) => {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(etire, 1);
    const d = g.createRadialGradient(0, 0, 0, 0, 0, r);
    d.addColorStop(0, `rgba(255,255,255,${0.5 * a})`);
    d.addColorStop(0.55, `rgba(255,255,255,${0.3 * a})`);
    d.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = d;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  // amas qui serpente : une suite de masses le long d'un chemin au hasard
  const amas = (x, y, n, r, pas) => {
    let a = hasard() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      masse(x, y, r * (0.7 + hasard() * 0.6), 1, 1 + hasard() * 0.8, hasard() * Math.PI);
      a += (hasard() - 0.5) * 1.6;
      x += Math.cos(a) * pas * (0.5 + hasard());
      y += Math.sin(a) * pas * (0.5 + hasard());
    }
  };
  // chemin de glaire courbe entre deux points : fin au milieu, plus épais aux bouts
  const chemin = (x0, y0, x1, y1, epais) => {
    // toujours un peu arrondi : le milieu bombe sur le côté (jamais tout droit)
    const lx = x1 - x0, ly = y1 - y0, l = Math.hypot(lx, ly) || 1;
    const bombe = (hasard() < 0.5 ? -1 : 1) * (0.16 + 0.14 * hasard()) * l;
    const mx = (x0 + x1) / 2 - (ly / l) * bombe, my = (y0 + y1) / 2 + (lx / l) * bombe;
    const n = 34;
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      const x = u * u * x0 + 2 * u * t * mx + t * t * x1, y = u * u * y0 + 2 * u * t * my + t * t * y1;
      const largeur = epais * (0.62 + 0.38 * Math.pow(Math.abs(t - 0.5) * 2, 1.5)) * (0.85 + 0.3 * hasard());
      masse(x, y, largeur, 0.95);
    }
    if (hasard() < 0.7) { // une gouttelette qui pend du chemin
      const t = 0.3 + hasard() * 0.4, u = 1 - t;
      masse(u * u * x0 + 2 * u * t * mx + t * t * x1 + (hasard() - 0.5) * 14, u * u * y0 + 2 * u * t * my + t * t * y1 + 10, epais * 0.6, 1.1);
    }
  };

  const cx = T * 0.48, cy = T * 0.44;
  // masse principale : plusieurs amas qui serpentent depuis le centre
  for (let k = 0; k < 4; k++) amas(cx + (hasard() - 0.5) * T * 0.06, cy + (hasard() - 0.5) * T * 0.06, 6, T * 0.075, T * 0.045);
  // masses secondaires, reliées à la principale par des chemins
  const nb = 5;
  for (let m = 0; m < nb; m++) {
    const a = (m / nb) * Math.PI * 2 + (hasard() - 0.5) * 0.9;
    const d = T * (0.22 + hasard() * 0.1);
    const x = cx + Math.cos(a) * d * 1.1, y = cy + Math.sin(a) * d * 0.9;
    amas(x, y, 3 + Math.floor(hasard() * 3), T * (0.03 + hasard() * 0.03), T * 0.025);
    chemin(cx + Math.cos(a) * T * 0.08, cy + Math.sin(a) * T * 0.07, x, y, T * (0.024 + hasard() * 0.012));
  }
  // un ou deux chemins entre masses secondaires voisines (tout reste un peu connecté)
  // + quelques gouttelettes et une coulure
  for (let i = 0; i < 7; i++) {
    const a = hasard() * Math.PI * 2, d = T * (0.18 + hasard() * 0.2);
    masse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, T * (0.008 + hasard() * 0.012), 1.3);
  }
  const xc = cx + (hasard() - 0.5) * T * 0.1;
  for (let k = 0; k <= 14; k++) masse(xc + Math.sin(k * 0.7) * 3, cy + T * 0.1 + k * T * 0.011, T * (0.02 - 0.008 * (k / 14)), 0.8);
  masse(xc, cy + T * 0.1 + 15 * T * 0.011, T * 0.028, 1.1);

  // bulles : petits creux
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 8; i++) {
    const x = cx + (hasard() - 0.5) * T * 0.2, y = cy + (hasard() - 0.5) * T * 0.16, r = T * (0.005 + hasard() * 0.01);
    const dd = g.createRadialGradient(x, y, 0, x, y, r);
    dd.addColorStop(0, "rgba(0,0,0,0.45)");
    dd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = dd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";

  // lissage
  const c2 = document.createElement("canvas");
  c2.width = c2.height = T;
  const g2 = c2.getContext("2d");
  g2.fillStyle = "#000";
  g2.fillRect(0, 0, T, T);
  g2.filter = "blur(6px)";
  g2.drawImage(c, 0, 0);

  // déformation (tordue, distordue) : lecture LISSÉE de l'image -> pas de stries
  const src = g2.getImageData(0, 0, T, T).data;
  const out = g2.createImageData(T, T);
  const bx = bruitDoux(T, 4), by = bruitDoux(T, 4), mx = bruitDoux(T, 9), my = bruitDoux(T, 9);
  const lire = (x, y) => {
    x = Math.min(T - 1.001, Math.max(0, x)); y = Math.min(T - 1.001, Math.max(0, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    const v = (xx, yy) => src[(yy * T + xx) * 4];
    return (v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx) * (1 - ty) + (v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx) * ty;
  };
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const dx = (bx(x, y) - 0.5) * 60 + (mx(x, y) - 0.5) * 18;
      const dy = (by(x, y) - 0.5) * 60 + (my(x, y) - 0.5) * 18;
      const v = lire(x + dx, y + dy);
      const o = (y * T + x) * 4;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
      out.data[o + 3] = 255;
    }
  }
  g2.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c2);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * goutte de glaire en vol : une sphère déformée par des bosses irrégulières
 * (jamais un rond parfait)
 */
function geometrieGoutte(force = 0.35, bosses = 6) {
  const geo = new THREE.SphereGeometry(1, 40, 28);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  const centres = Array.from({ length: bosses }, () => ({
    dir: new THREE.Vector3(hasard() - 0.5, hasard() - 0.5, hasard() - 0.5).normalize(),
    taille: 0.4 + hasard() * 0.7,
    haut: (hasard() * 1.2 - 0.35) * force,
  }));
  const ph = Array.from({ length: 6 }, () => hasard() * Math.PI * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    for (const b of centres) {
      const d = v.distanceTo(b.dir);
      r += b.haut * Math.exp(-(d * d) / (b.taille * b.taille * 0.5));
    }
    r += force * 0.25 * Math.sin(v.x * 3.1 + ph[0]) * Math.sin(v.y * 2.7 + ph[1]) * Math.sin(v.z * 3.3 + ph[2]);
    r += force * 0.12 * Math.sin(v.x * 7.0 + ph[3]) * Math.sin(v.y * 6.3 + ph[4]) * Math.sin(v.z * 7.7 + ph[5]);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAGMENT = /* glsl */ `
  #define OPACITE_FINE ${REGLAGES_GLAIRE.opaciteFine.toFixed(3)}
  #define RETARD_HAUT ${REGLAGES_GLAIRE.retardHaut.toFixed(3)}
  #define GRAVITE ${REGLAGES_GLAIRE.gravite.toFixed(3)}
  uniform sampler2D tFond, tForme;
  uniform vec2 uCentre, uTaille, uPixel;
  uniform float uEtalement, uGlisse, uTrace, uTemps, uFlou;
  uniform vec3 uCouleur;
  varying vec2 vUv;

  // bruit doux (pour les zones plus épaisses / troubles de la glaire)
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bruit(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  // coulée : le bas coule en premier, le haut suit avec du retard (la glaire
  // s'étire vers le bas), quelques coulées partent plus tôt que d'autres, et
  // tout accélère avec la gravité. tg = temps depuis le début de la glissade (s)
  float deplacement(vec2 uv, float tg) {
    float retard = RETARD_HAUT * clamp(uv.y, 0.0, 1.0) + 0.4 * bruit(vec2(uv.x * 6.0, 1.7));
    float tt = max(0.0, tg - retard);
    return 0.5 * GRAVITE * tt * tt * (0.75 + 0.5 * bruit(vec2(uv.x * 11.0, 3.3)));
  }

  // point de la forme (0..1) vu au point d'écran uv, au temps de glissade tg.
  // On cherche d'où vient la matière qui se trouve ici : le point de départ s
  // (plus haut) tel que s - deplacement(s) = uv. Le retard dépend de la hauteur
  // de DÉPART : le haut ne dépasse jamais le bas, la coulée s'étire naturellement.
  vec2 coordForme(vec2 uv, float tg) {
    vec2 s = uv;
    if (tg > 0.0) {
      float bas = uv.y, haut = min(uv.y + 0.5 * GRAVITE * tg * tg * 1.3 + 0.001, 1.6);
      for (int i = 0; i < 14; i++) {
        float m = 0.5 * (bas + haut);
        if (m - deplacement(vec2(uv.x, m), tg) > uv.y) haut = m; else bas = m;
      }
      s.y = 0.5 * (bas + haut);
    }
    vec2 p = (s - uCentre) / uTaille;
    float e = 0.55 + 0.45 * uEtalement;              // s'étale à l'impact
    return p / e + 0.5;                              // (fixe : une glaire ne bouge pas toute seule)
  }

  // épaisseur de la glaire au point d'écran uv
  float hauteur(vec2 uv, float g) {
    vec2 p = coordForme(uv, g);
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 0.0;
    return texture2D(tForme, p).r; // (la texture est déjà retournée : haut = haut)
  }

  void main() {
    float seuil = mix(0.9, 0.36, uEtalement);
    float h = hauteur(vUv, uGlisse);
    float film = 0.0; // (pas de traînée : elle faisait des bandes)

    float masque = smoothstep(seuil - 0.04 * uFlou, seuil + 0.035 + 0.1 * uFlou, h); // bord flou
    if (masque <= 0.001 && film <= 0.001) discard;

    // relief -> normale -> réfraction et reflets
    float pas = 2.0 + 5.0 * uFlou; // relief lissé : reflets doux
    float hx = hauteur(vUv + vec2(uPixel.x * pas, 0.0), uGlisse) - hauteur(vUv - vec2(uPixel.x * pas, 0.0), uGlisse);
    float hy = hauteur(vUv + vec2(0.0, uPixel.y * pas), uGlisse) - hauteur(vUv - vec2(0.0, uPixel.y * pas), uGlisse);
    vec3 n = normalize(vec3(-hx * 4.0, -hy * 4.0, 1.0));
    float epais = clamp((h - seuil) / (1.0 - seuil), 0.0, 1.0);

    // ce qu'on voit à travers : réfracté (bords) et grossi au centre, comme une
    // loupe de liquide épais, et flou
    vec2 centreGlaire = uCentre;
    vec2 uvR = vUv + n.xy * (0.015 + 0.05 * epais);
    uvR = mix(uvR, centreGlaire, 0.1 * epais);
    vec2 r = uPixel * (1.5 + 5.0 * uFlou);
    vec3 derriere = (texture2D(tFond, uvR).rgb * 2.0
      + texture2D(tFond, uvR + vec2(r.x, r.y)).rgb + texture2D(tFond, uvR + vec2(-r.x, r.y)).rgb
      + texture2D(tFond, uvR + vec2(r.x, -r.y)).rgb + texture2D(tFond, uvR + vec2(-r.x, -r.y)).rgb
      + texture2D(tFond, uvR + vec2(2.0 * r.x, 0.0)).rgb + texture2D(tFond, uvR - vec2(2.0 * r.x, 0.0)).rgb
      + texture2D(tFond, uvR + vec2(0.0, 2.0 * r.y)).rgb + texture2D(tFond, uvR - vec2(0.0, 2.0 * r.y)).rgb) / 10.0;
    // couleur : translucide là où elle est fine (on voit à travers, un peu teinté)…
    float e = pow(epais, 0.7);
    vec3 col = derriere * mix(vec3(1.0), vec3(1.0, 0.97, 0.76), 0.35 + 0.4 * e);
    col = mix(col, uCouleur, OPACITE_FINE + 0.25 * e); // partie fine : moins transparente
    // … et opaque, trouble, là où elle est très épaisse (nodules irréguliers)
    vec2 q = (vUv - centreGlaire) / uTaille * 3.0;
    // plaques opaques dispersées (indépendantes du centre) : même au milieu,
    // certains endroits restent translucides
    float nod = bruit(q * 3.0 + 3.1) * 0.5 + bruit(q * 7.0 + 7.7) * 0.35 + bruit(q * 15.0 + 1.3) * 0.15;
    // opaque surtout sur la masse principale (un peu décalée de son centre),
    // plus translucide vers les masses secondaires
    vec2 pf = coordForme(vUv, uGlisse);
    float coeur = 1.0 - smoothstep(0.06, 0.3, length((pf - vec2(0.56, 0.54)) * vec2(1.0, 1.2)));
    float plaques = smoothstep(0.5, 0.74, nod);
    float opaque = max(coeur * (0.7 + 0.3 * nod), plaques * 0.3) * smoothstep(0.1, 0.4, epais);
    float volume = 0.82 + 0.18 * clamp(n.y * 3.0 + 0.6, 0.0, 1.0); // léger modelé, sans reflet
    vec3 mucus = uCouleur * (0.95 + 0.1 * nod) * volume;
    col = mix(col, mucus, opaque * 0.9);
    // vue de l'intérieur à travers la vitre : pas de reflet, seulement la scène
    // déformée et teintée par l'épaisseur de la glaire

    // la traînée : un film humide très léger
    vec3 fond = texture2D(tFond, vUv).rgb;
    vec3 colFilm = fond * vec3(1.0, 0.97, 0.85) + vec3(0.04);
    vec3 final = mix(colFilm, col, masque);
    gl_FragColor = vec4(final, max(masque, film * 0.6));
  }
`;

export function creerCrachatEcran(scene, camera, rendu) {
  const R = REGLAGES_GLAIRE;
  const couleur = new THREE.Color(R.couleur);

  // ---- vol : une grosse goutte + quelques gouttelettes derrière ----
  const matVol = new THREE.MeshPhysicalMaterial({
    color: R.couleurBoule, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05,
    emissive: R.lueurBoule, emissiveIntensity: R.forceLueurBoule,
    transparent: true, opacity: R.opaciteBoule,
  });
  graine = 777; // formes fixes
  const vol = new THREE.Group();
  const corps = new THREE.Mesh(geometrieGoutte(0.4, 7), matVol);
  vol.add(corps);
  const formesGouttes = [geometrieGoutte(0.3, 4), geometrieGoutte(0.35, 5), geometrieGoutte(0.25, 3)];
  const gouttes = Array.from({ length: 7 }, (_, i) => {
    const m = new THREE.Mesh(formesGouttes[i % 3], matVol);
    vol.add(m);
    return m;
  });
  vol.visible = false;
  vol.renderOrder = 10;
  scene.add(vol);

  // ---- glaire sur l'écran : calque par-dessus l'image ----
  const uniforms = {
    tFond: { value: null },
    tForme: { value: textureForme() },
    uCentre: { value: new THREE.Vector2() },
    uTaille: { value: new THREE.Vector2() },
    uPixel: { value: new THREE.Vector2() },
    uEtalement: { value: 0 },
    uGlisse: { value: 0 },
    uTrace: { value: 0 },
    uTemps: { value: 0 },
    uFlou: { value: R.flou },
    uCouleur: { value: couleur.clone().convertLinearToSRGB() },
  };
  const calque = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }),
  );
  calque.frustumCulled = false;
  const sceneCalque = new THREE.Scene();
  sceneCalque.add(calque);
  const camCalque = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let copie = null; // copie de l'image (ce qu'on voit à travers la glaire)
  const taille = new THREE.Vector2();

  // ---- trajectoire du vol ----
  const depart = new THREE.Vector3(), arrivee = new THREE.Vector3(), controle = new THREE.Vector3();
  const p = new THREE.Vector3(), pAvant = new THREE.Vector3();
  const courbe = (t, sortie) => {
    const u = 1 - t;
    return sortie.copy(depart).multiplyScalar(u * u).addScaledVector(controle, 2 * u * t).addScaledVector(arrivee, t * t);
  };

  let etat = "inactif"; // inactif | vol | impact | colle | glisse
  let t = 0, glisserApres = false;

  function lancer(origine) {
    // arrivée : juste devant la caméra, dans la direction du point d'impact à l'écran
    const ndc = new THREE.Vector2(R.impact[0] * 2 - 1, 1 - R.impact[1] * 2);
    const rayon = new THREE.Raycaster();
    camera.updateMatrixWorld(true);
    rayon.setFromCamera(ndc, camera);
    arrivee.copy(rayon.ray.origin).addScaledVector(rayon.ray.direction, 0.6);
    depart.copy(origine);
    controle.lerpVectors(depart, arrivee, 0.35);
    controle.y += 1.2; // le crachat monte un peu avant de foncer vers l'écran
    etat = "vol";
    t = 0;
    glisserApres = false;
    vol.visible = true;
    uniforms.uEtalement.value = 0;
    uniforms.uGlisse.value = 0;
    uniforms.uTrace.value = 0;
  }

  function glisser() {
    if (etat === "colle") { etat = "glisse"; t = 0; api.surGlisse?.(); }
    else if (etat === "vol" || etat === "impact") glisserApres = true;
  }

  function update(dt) {
    uniforms.uTemps.value += dt;
    if (etat === "vol") {
      t += dt / R.dureeVol;
      const k = Math.min(t, 1);
      const kk = k * k; // accélère vers l'écran
      courbe(kk, p);
      courbe(Math.max(0, kk - 0.03), pAvant);
      // la caméra n'a pas de perspective : on grossit la goutte en approchant
      const s = 0.07 + 0.85 * Math.pow(k, 2.4);
      corps.position.copy(p);
      const vitesse = p.distanceTo(pAvant);
      corps.lookAt(pAvant);
      corps.rotateZ(k * 4.0); // tourne un peu sur elle-même : on voit sa forme irrégulière
      corps.scale.set(s, s * 0.85, s * (1 + Math.min(vitesse * 18, 2.5)));
      gouttes.forEach((m, i) => {
        const kg = Math.max(0, k - 0.05 * (i + 1));
        courbe(kg * kg, m.position);
        m.position.x += Math.sin(i * 7.3) * 0.05;
        m.position.y += Math.cos(i * 4.1) * 0.05;
        m.scale.setScalar((0.025 + 0.25 * Math.pow(kg, 2.4)) * (0.8 - i * 0.07));
        m.visible = kg > 0;
      });
      if (k >= 1) { etat = "impact"; t = 0; vol.visible = false; }
    } else if (etat === "impact") {
      t += dt / R.dureeImpact;
      const k = Math.min(t, 1);
      // étalement rapide avec un petit rebond
      const c1 = 1.70158, c3 = c1 + 1;
      uniforms.uEtalement.value = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
      if (k >= 1) {
        uniforms.uEtalement.value = 1;
        etat = "colle";
        t = 0;
        if (glisserApres) glisser();
      }
    } else if (etat === "colle") {
      t += dt;
      if (t >= R.tenue) glisser();
    } else if (etat === "glisse") {
      t += dt;
      uniforms.uGlisse.value = Math.max(0, t - 0.1); // temps de coulée (le calcul est dans le shader)
      uniforms.uTrace.value = Math.min(1, t * 3) * Math.max(0, 1 - t / R.dureeGlisse);
      if (t >= R.dureeGlisse) { etat = "inactif"; uniforms.uGlisse.value = 0; uniforms.uTrace.value = 0; }
    }
  }

  function dessiner(r = rendu) {
    if (!(etat === "impact" || etat === "colle" || etat === "glisse")) return;
    r.getDrawingBufferSize(taille);
    if (!copie || copie.image.width !== taille.x || copie.image.height !== taille.y) {
      copie?.dispose();
      copie = new THREE.FramebufferTexture(taille.x, taille.y);
    }
    r.copyFramebufferToTexture(copie);
    uniforms.tFond.value = copie;
    const aspect = taille.x / taille.y;
    uniforms.uCentre.value.set(R.impact[0], 1 - R.impact[1]);
    uniforms.uTaille.value.set((R.taille * R.largeur) / aspect, R.taille);
    uniforms.uPixel.value.set(1 / taille.x, 1 / taille.y);
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.render(sceneCalque, camCalque);
    r.autoClear = autoClear;
  }

  const api = {
    /** appelé quand la glaire commence à couler (le résidu de la bouche disparaît avec) */
    surGlisse: null,
    lancer, glisser, update, dessiner,
    objetVol: corps, // (pour mesurer sa couleur)
    get etat() { return etat; },
  };
  return api;
}
