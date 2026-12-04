// Sons de la scène (fichiers dans public/sons/).
// Les animations ne jouent rien elles-mêmes : elles appellent leur « surSon(nom) »,
// et Scene3D le relie à jouer() / boucle() / arreter() ci-dessous (relierSons()
// dans Scene3D.js). Les volumes se règlent ici, son par son.
//
// Le navigateur peut bloquer le son tant qu'on n'a pas cliqué / tapé une touche sur la
// page : le premier geste le débloque. Pour l'installation (animations reçues de Firebase
// sans que personne ne clique), lancer Chrome avec --autoplay-policy=no-user-gesture-required,
// ou cliquer une fois sur la page au démarrage.
//
// Réglages par son : volume (0..1) ; coupeGraves (Hz, facultatif) : retire les basses
// sous cette fréquence (plus haut = son plus léger, moins « lourd »).

export const SONS = {
  // --- Barbie
  barbie_mouvement1long: { fichier: "barbie_mouvement1long.mp3", volume: 0.45, coupeGraves: 1000 }, // articulations longues
  barbie_mouvement2: { fichier: "barbie_mouvement2.mp3", volume: 0.45, coupeGraves: 1000 },
  barbie_mouvement3: { fichier: "barbie_mouvement3.mp3", volume: 0.45, coupeGraves: 1000 },
  fourchette_plantee: { fichier: "fourchette_plantee.mp3", volume: 1 },
  cri: { fichier: "scream.mp3", volume: 1 }, // la bouche crie quand la fourchette se plante
  // --- nez
  nez_souffle: { fichier: "nez_souffle.mp3", volume: 0.8 },
  party_horn: { fichier: "party_horn_continue_souffle.mp3", volume: 0.25 }, // 2 s à chaque sortie : le moins fort
  retrait_partyhorn: { fichier: "retrait_partyhorn.mp3", volume: 0.8 },
  sniff_revient: { fichier: "sniff_revient.mp3", volume: 0.8 },
  // --- bouche
  raclement: { fichier: "craclement_george_avant_crachat.mp3", volume: 1 },
  crachat: { fichier: "crachat.mp3", volume: 1 },
  toux1: { fichier: "toux1.mp3", volume: 0.8 },
  toux2: { fichier: "toux2.mp3", volume: 0.8 },
  // --- œil
  laser: { fichier: "lazer_boucle.mp3", volume: 0.6 }, // boucle tant que le laser est actif
  // --- sparadrap
  sparadrap_decolle: { fichier: "sparadrap_se_decole.mp3", volume: 1 },
  sparadrap_recolle: { fichier: "sparadrap_se_recole.mp3", volume: 1 },
  // --- chaussure + mouche
  pied_leve: { fichier: "foot_up.mp3", volume: 1 },
  pied_baisse: { fichier: "foot_down.mp3", volume: 0.3 }, // beaucoup moins fort : on doit entendre la mouche
  mouche_vol: { fichier: "mouche_flying.mp3", volume: 0.6 }, // boucle tant que la mouche vole
  mouche_ecrasee: { fichier: "mouche_ecrasee.mp3", volume: 1 },
  // --- boutons (seulement quand on clique soi-même, pas les signaux Firebase)
  bouton_appuye: { fichier: "press_button.mp3", volume: 1 },
  bouton_relache: { fichier: "unpress_button.mp3", volume: 0.4 }, // moins fort que l'appui
};

const DOSSIER = "/sons/";
const FONDU_BOUCLE = 0.25; // s, fondu à l'arrêt d'une boucle

export function creerSons() {
  // "interactive" : le plus petit délai possible entre l'évènement et le son
  const contexte = new AudioContext({ latencyHint: "interactive" });
  const general = contexte.createGain();
  general.connect(contexte.destination);
  const tampons = {}; // nom -> AudioBuffer
  const boucles = {}; // nom -> { source, gain }
  const enCours = {}; // nom -> Set des sons joués une fois et pas encore finis
  // boucles demandées (laser, mouche…) : si le son est encore bloqué ou pas chargé,
  // elles démarrent dès que possible au lieu d'être perdues
  const voulues = new Map(); // nom -> volume
  function relancerBoucles() {
    for (const [nom, volume] of voulues) if (!boucles[nom]) demarrerBoucle(nom, volume);
  }
  function demarrerBoucle(nom, volume) {
    const b = lancer(nom, true, volume);
    if (b) boucles[nom] = b;
  }

  // chargement (en parallèle, sans bloquer la scène)
  const pret = Promise.all(
    Object.entries(SONS).map(async ([nom, { fichier }]) => {
      try {
        const donnees = await fetch(DOSSIER + fichier).then((r) => r.arrayBuffer());
        tampons[nom] = await contexte.decodeAudioData(donnees);
        if (voulues.has(nom)) relancerBoucles();
      } catch (e) {
        console.warn(`Son introuvable : ${fichier}`, e);
      }
    }),
  );

  // le navigateur ne lance le son qu'après un geste sur la page
  const debloquer = () => contexte.state !== "running" && contexte.resume().catch(() => {});
  for (const ev of ["pointerdown", "keydown", "touchstart"])
    window.addEventListener(ev, debloquer, { passive: true });
  debloquer(); // tout de suite : passe si le navigateur l'autorise (ex. Chrome lancé avec le flag)
  contexte.addEventListener("statechange", () => {
    if (contexte.state === "running") relancerBoucles();
  });

  function lancer(nom, enBoucle, volume, delai = 0) {
    const tampon = tampons[nom];
    if (contexte.state !== "running") debloquer(); // retente à chaque son
    if (!tampon || contexte.state !== "running") return null;
    const source = contexte.createBufferSource();
    source.buffer = tampon;
    source.loop = enBoucle;
    const gain = contexte.createGain();
    gain.gain.value = volume ?? SONS[nom].volume;
    let sortie = source;
    if (SONS[nom].coupeGraves) {
      // deux filtres à la suite : coupe nette des basses (24 dB par octave), sans résonance
      for (let i = 0; i < 2; i++) {
        const filtre = contexte.createBiquadFilter();
        filtre.type = "highpass";
        filtre.frequency.value = SONS[nom].coupeGraves;
        filtre.Q.value = 0.7;
        sortie = sortie.connect(filtre);
      }
    }
    sortie.connect(gain).connect(general);
    source.start(contexte.currentTime + delai);
    return { source, gain };
  }

  function arreter(nom, fondu = FONDU_BOUCLE) {
    voulues.delete(nom);
    const b = boucles[nom];
    if (!b) return;
    delete boucles[nom];
    const t = contexte.currentTime;
    b.gain.gain.setValueAtTime(b.gain.gain.value, t);
    b.gain.gain.linearRampToValueAtTime(0, t + fondu);
    b.source.stop(t + fondu + 0.02);
  }

  return {
    pret,
    /** joue un son une fois (delai en secondes : départ décalé, précis à l'échantillon) */
    jouer(nom, volume, delai = 0) {
      const s = lancer(nom, false, volume, delai);
      if (!s) return;
      (enCours[nom] ??= new Set()).add(s);
      s.source.onended = () => enCours[nom].delete(s);
    },
    /** coupe net (fondu très court) un son joué une fois qui n'est pas fini */
    couper(nom, fondu = 0.03) {
      const t = contexte.currentTime;
      for (const s of enCours[nom] ?? []) {
        s.gain.gain.setValueAtTime(s.gain.gain.value, t);
        s.gain.gain.linearRampToValueAtTime(0, t + fondu);
        s.source.stop(t + fondu + 0.01);
      }
      enCours[nom]?.clear();
    },
    /** joue un son en boucle jusqu'à arreter(nom) ; ne le relance pas s'il tourne déjà */
    boucle(nom, volume) {
      voulues.set(nom, volume);
      if (!boucles[nom]) demarrerBoucle(nom, volume);
    },
    arreter,
    /** pour vérifier : "running" une fois débloqué, et les sons chargés */
    get etat() {
      return { audio: contexte.state, charges: Object.keys(tampons).length, boucles: Object.keys(boucles) };
    },
    /** volume général (0..1) */
    set volume(v) {
      general.gain.value = v;
    },
    dispose() {
      for (const nom of [...Object.keys(boucles), ...voulues.keys()]) arreter(nom, 0);
      for (const ev of ["pointerdown", "keydown", "touchstart"])
        window.removeEventListener(ev, debloquer);
      contexte.close();
    },
  };
}
