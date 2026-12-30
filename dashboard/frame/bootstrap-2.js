/* Le style et les tailles choisis sur cet appareil, avant le premier rendu. */
try { for (const [nom, v] of Object.entries(JSON.parse(localStorage.getItem("qg.taille")) || {})) if (v >= .8 && v <= 1.3) document.documentElement.style.setProperty("--z-" + nom, v); } catch (e) { /* stockage refusé : tailles normales */ }
try { document.body.classList.toggle("verre", localStorage.getItem("qg.style") !== "classique"); } catch (e) { /* stockage refusé : style par défaut */ }
