/* Retour inutile sur qg. : retire avant le premier rendu, sinon il clignote (VJ 17/11). */
if (location.hostname.startsWith("qg.")) document.currentScript.insertAdjacentHTML("afterend",
  '<style>body.rb .rb-tete .rb-retour{display:none}</style>');
