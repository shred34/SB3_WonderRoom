// Sons synthétisés avec Web Audio (pas de fichier à charger).
// Le navigateur n'autorise le son qu'après un clic : on crée le contexte au 1er appel.
let contexte = null;

function audio() {
  contexte ??= new AudioContext();
  if (contexte.state === "suspended") contexte.resume();
  return contexte;
}

/** "Pouet" de souflet de fête : buzz nasillard qui monte, avec vibrato. */
export function pouet(delai = 0, duree = 0.8) {
  const ctx = audio();
  const t0 = ctx.currentTime + delai;

  const volume = ctx.createGain();
  volume.gain.setValueAtTime(0, t0);
  volume.gain.linearRampToValueAtTime(0.22, t0 + 0.04);
  volume.gain.setValueAtTime(0.22, t0 + duree - 0.15);
  volume.gain.linearRampToValueAtTime(0, t0 + duree);

  const filtre = ctx.createBiquadFilter();          // timbre de kazoo
  filtre.type = "bandpass";
  filtre.frequency.value = 1300;
  filtre.Q.value = 0.9;
  filtre.connect(volume).connect(ctx.destination);

  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 13;
  const ampleur = ctx.createGain();
  ampleur.gain.value = 10;
  vibrato.connect(ampleur);

  for (const [type, desaccord] of [["sawtooth", 0], ["square", 9]]) {
    const o = ctx.createOscillator();
    o.type = type;
    o.detune.value = desaccord;
    o.frequency.setValueAtTime(290, t0);
    o.frequency.exponentialRampToValueAtTime(430, t0 + 0.14);
    ampleur.connect(o.frequency);
    o.connect(filtre);
    o.start(t0);
    o.stop(t0 + duree);
  }
  vibrato.start(t0);
  vibrato.stop(t0 + duree);
}
