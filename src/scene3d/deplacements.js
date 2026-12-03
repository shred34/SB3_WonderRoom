// DÉPLACER LES ÉLÉMENTS — uniquement à plat, jamais en hauteur.
//
// Chaque valeur est un décalage (en mètres) par rapport à la place actuelle.
// 0 = l'élément ne bouge pas.
//   x : vers la DROITE de l'écran   (négatif = vers la gauche)
//   y : vers le FOND, le haut de l'écran (négatif = vers l'avant, le bas de l'écran)
//   rotation : en degrés, à plat, autour du CENTRE de l'élément
//              (positif = sens inverse des aiguilles d'une montre, vu de dessus)
// La hauteur est toujours recalée sur la peau : rien ne flotte, rien ne s'enfonce.
// Le tracé du laser et la crasse de la chaussure suivent tout seuls.
// L'œil et le nez peuvent bouger, mais leur base est fondue dans la peau :
// en les déplaçant, la jointure peut se voir (petits déplacements).
// Les boutons gardent leur inclinaison : petits déplacements seulement (pas de rotation).
// Pour vérifier : ouvrir la page avec ?analyse (chevauchements vus de la caméra).

export const DEPLACEMENTS = {
  chaussure: { x: 0, y: 0, rotation: 0 }, // + son chewing-gum et sa crasse
  barbie: { x: 0.2, y: -0.4, rotation: 0 },
  bouche: { x: 0, y: 0.4, rotation: -15 },
  nez: { x: 0.1, y: -0.3, rotation: -16 },
  oeil: { x: 0, y: 0.3, rotation: 0 }, // + son laser (qui suit tout seul)
  sparadrap: { x: -0.1, y: 0.3, rotation: -20 },

  boutons: {
    rose: { x: 0.1, y: 0.4 },
    noir: { x: 0, y: 0.2 },
    orange: { x: 0, y: 0.2 },
    jaune: { x: 0, y: -0.3 },
    rouge: { x: 0, y: 0 },
    bleu: { x: 0, y: 0 },
  },
};
