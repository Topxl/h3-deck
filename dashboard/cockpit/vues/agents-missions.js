/* L'onglet Agents partage les mêmes objets pour carte, frise et fiche. */
(function () {
  "use strict";
  const KEY = "qgm-etat-v4", LEGACY_KEY = "qgm-etat-v3";
  const txt = x => String(x == null ? "" : x);
  const list = x => Array.isArray(x) ? x : [];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ZMIN = .015, ZMAX = 8; // ~50 jours visibles à ZMIN sur 390 px
  const labelEtat = x => ({en_cours:"In progress", running:"In progress", en_attente:"Queued", en_file:"Scheduled", prevu:"Scheduled", proposee:"Proposed", propose:"Proposed", bloque:"Blocked", a_verifier:"Execution unconfirmed", recent:"Recent · unconfirmed", termine:"Done · needs verification", fini:"Done · needs verification", valide:"Verified", validee:"Verified", echec:"Failed", echec_porte:"Failed", arrete:"Stopped", interrompu:"Stopped", annule:"Canceled"}[x] || txt(x).replaceAll("_", " ") || "Unverified");
  const TERMINAUX = new Set(["termine","termine_ok","terminee","fini","echec","echec_porte","arrete","interrompu","annule","abandonne","coupe","coupure","valide","validee","completed","failed","cancelled","interrupted","stopped"]);
  const normalEtat = t => txt(t.etat).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const actif = t => t.actif === true && !t.fin && !TERMINAUX.has(normalEtat(t));
  const futur = t => ["prevu","propose","proposee","en_file"].includes(normalEtat(t));
  const dateFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  const tickFormat=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit"});
  function date(x) {
    if (!x) return "Not specified";
    const d = new Date(typeof x === "number" ? (x < 1e12 ? x * 1000 : x) : x);
    return Number.isNaN(d.getTime()) ? txt(x) : dateFormat.format(d);
  }
  function node(tag, cls, value) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (value != null) e.textContent = txt(value);
    return e;
  }
  function color(id) {
    return window.COMMUN.teinte(txt(id));
  }
  // Arbre du menu des conversations : catégorie > projet > sous-projet ; teinte = celle de la catégorie racine.
  function indexArbre(arbre){
    const m=new Map();for(const n of list(arbre))m.set(txt(n.id),{...n,id:txt(n.id),enf:[]});
    if(!m.has("autres"))m.set("autres",{id:"autres",nom:"Other",parent:null,enf:[]});
    if(!m.has("non-classe"))m.set("non-classe",{id:"non-classe",nom:"Uncategorized",parent:null,enf:[]});
    for(const n of m.values()){const p=m.get(txt(n.parent));if(p&&p!==n)p.enf.push(n);else n.parent=null;}
    const chemin=id=>{const c=[];for(let n=m.get(txt(id))||m.get("autres");n&&!c.includes(n);n=m.get(txt(n.parent)))c.unshift(n);return c;};
    // Repli hex : --rose n'existe pas sous .rb (os.css).
    const teinte=id=>{const r=chemin(id)[0];return r.id==="autres"||r.id==="non-classe"?"var(--tres-pale)":r.couleur?"var(--"+r.couleur+", "+color(r.nom)+")":color(r.nom);};
    return {m,chemin,teinte,racines:[...m.values()].filter(n=>!n.parent)};
  }
  /* Carte à zoom sémantique : un seul monde, chaque objet choisit son niveau selon sa taille à l'écran.
     Loin : une bulle par catégorie, puis une bulle par projet. Moyen : les racines (conversations) du projet. Près : descendants en couronnes autour de leur racine. */
  const JOUR=86400,PAS=15,BORD=14;
  const ACTIFS_TOILE=new Set(["actif","en_cours","running"]);// preuve d'activité : seuls comptés « en cours »
  const ECHECS_TOILE=new Set(["echec","echec_porte","abandonne","annule","arrete","interrompu","coupe","failed","cancelled","interrupted","stopped"]);
  const ATTENTE_TOILE=new Set(["en_attente","en_file","suspendu"]);
  const TRAVAIL=new Set([...ACTIFS_TOILE,...ATTENTE_TOILE,"bloque","a_verifier","recent"]);// visibles par défaut ; seuls ACTIFS_TOILE comptent « en cours ».
  // Liste, Historique et Carte : même ensemble « au travail » ; a_verifier = exécution non confirmée, pas terminée.
  const auTravail=t=>actif(t)||futur(t)||(!t.fin&&TRAVAIL.has(normalEtat(t)));
  const COMPTES=["cours","attente","bloque","averif","recent","histo"];
  function compteToile(e){return ACTIFS_TOILE.has(e)?"cours":ATTENTE_TOILE.has(e)?"attente":e==="bloque"?"bloque":e==="a_verifier"?"averif":e==="recent"?"recent":"histo";}
  // au travail ("pret" = tâche close, pas au travail) : seuls affichés par défaut, avec leurs parents
  const RANG={actif:3,recent:2,echec:1,termine:0};
  function tonToile(n,now){const e=normalEtat(n);return ACTIFS_TOILE.has(e)?"actif":ECHECS_TOILE.has(e)?"echec":Number(n.maj)>now-JOUR?"recent":"termine";}
  // Spirale d'Archimède + grille : aucun chevauchement, les premiers au centre.
  function tasser(items,rayon,ecart){
    const C=48,grille=new Map(),cle=(i,j)=>i*100003+j;let t0=0;
    const cases=(x,y,r,f)=>{for(let i=Math.floor((x-r)/C);i<=Math.floor((x+r)/C);i++)for(let j=Math.floor((y-r)/C);j<=Math.floor((y+r)/C);j++)f(cle(i,j));};
    for(const it of items){
      const r=rayon(it)+ecart/2;let t=Math.max(0,t0-4*Math.PI),x=0,y=0;
      for(;;){
        const s=t*34/(2*Math.PI);x=s*Math.cos(t);y=s*Math.sin(t);let libre=true;
        cases(x,y,r,k=>{if(libre)for(const o of grille.get(k)||[])if(Math.hypot(o.x-x,o.y-y)<o.r+r){libre=false;break;}});
        if(libre)break;t+=Math.min(.5,6/Math.max(s,6));
      }
      t0=t;const o={x,y,r};cases(x,y,r,k=>{let l=grille.get(k);if(!l)grille.set(k,l=[]);l.push(o);});it.ox=x;it.oy=y;
    }
    let R=0;for(const it of items)R=Math.max(R,Math.hypot(it.ox,it.oy)+rayon(it));return R;
  }
  function disposerToile(noeuds,tout,now,arbre){
    now=now||Date.now()/1000;const byId=new Map(),ix=indexArbre(arbre);
    for(const n of list(noeuds)){
      const travail=TRAVAIL.has(normalEtat(n));if(Number(n.maj)>0&&n.maj<now-7*JOUR&&!travail)continue;
      byId.set(txt(n.id),{n,id:txt(n.id),ton:tonToile(n,now),travail,compte:compteToile(normalEtat(n)),enf:[],desc:[],x:0,y:0});
    }
    for(const p of byId.values()){const q=byId.get(txt(p.n.parent));p.par=q&&q!==p?q:null;if(p.par)p.par.enf.push(p);}
    if(!tout)for(const p of byId.values())if(p.travail)for(let a=p;a&&!a.garde;a=a.par)a.garde=true;
    let isoles=0;const pts=[],groupes=new Map(),liens=new Map();
    for(const p of byId.values()){
      if(!tout&&!p.garde){isoles++;continue;}
      const cle=txt(p.n.noeud)||txt(p.n.groupe)||"non-classe";let g=groupes.get(cle);
      if(!g)groupes.set(cle,g={cle,nom:txt(p.n.groupe)||"Uncategorized",noeud:cle,racines:[],n:0,actifs:0,averif:0,cours:0,attente:0,bloque:0,recent:0,histo:0,x:0,y:0,R:0});
      g.n++;g[p.compte]++;g.actifs=g.cours;p.g=g;pts.push(p);
    }
    // Catégorie = racine de l'arbre du projet (famille:*, autres, non-classe).
    const cats=new Map();
    for(const g of groupes.values()){
      const r=ix.chemin(g.noeud)[0];let c=cats.get(r.id);
      if(!c)cats.set(r.id,c={cle:r.id,nom:r.nom||r.id,noeud:r.id,groupes:[],n:0,actifs:0,averif:0,cours:0,attente:0,bloque:0,recent:0,histo:0,x:0,y:0,R:0});
      c.groupes.push(g);c.n+=g.n;for(const k of COMPTES)c[k]+=g[k];c.actifs=c.cours;g.c=c;
    }
    // Racine locale : sans parent visible, ou parent dans un autre projet. Lien entre bulles : entre catégories seulement.
    const vus=new Set();
    const descendre=(r,p)=>{vus.add(p);p.racine=r;if(p!==r)r.desc.push(p);for(const c of p.enf)if(c.g===r.g&&!vus.has(c))descendre(r,c);};
    const planter=p=>{
      p.g.racines.push(p);descendre(p,p);
      if(p.par&&p.par.g.c!==p.g.c){const [a,b]=[p.par.g.c.cle,p.g.c.cle].sort(),k=a+"\u0001"+b,l=liens.get(k)||{a:cats.get(a),b:cats.get(b),n:0};l.n++;liens.set(k,l);}
    };
    for(const p of pts)if(!p.par||p.par.g!==p.g)planter(p);
    for(const p of pts)if(!vus.has(p))planter(p);// shortcut: un cycle parent/enfant prend une racine arbitraire.
    for(const r of pts)if(r.racine===r){
      const D=r.desc;let i=0,anneau=0,rayon=0;
      while(i<D.length){
        rayon=20+anneau*PAS*1.15;const m=Math.min(Math.max(6,Math.floor(2*Math.PI*rayon/PAS)),D.length-i);
        for(let j=0;j<m;j++,i++){const a=2*Math.PI*j/m+anneau*.5;D[i].dx=rayon*Math.cos(a);D[i].dy=rayon*Math.sin(a);}
        anneau++;
      }
      r.taille=(r.ton==="actif"?6:r.ton==="recent"?5:4.5)+Math.min(2,Math.log2(1+D.length)/2);r.rr=(D.length?rayon+PAS*.8:0)+(r.ton==="actif"?34:r.ton==="recent"?24:BORD);
    }
    const ordre=(a,b)=>RANG[b.ton]-RANG[a.ton]||(Number(b.n.maj)||0)-(Number(a.n.maj)||0)||b.desc.length-a.desc.length;
    const plein=(a,b)=>Number(b.actifs>0)-Number(a.actifs>0)||b.n-a.n;
    const G=[...groupes.values()].sort(plein);
    for(const g of G){g.racines.sort(ordre);g.R=tasser(g.racines,r=>r.rr,8)+12;}
    const C=[...cats.values()].sort(plein);
    for(const c of C){c.groupes.sort(plein);c.R=tasser(c.groupes,g=>g.R,16)+16;for(const g of c.groupes){g.gx=g.ox;g.gy=g.oy;}}
    G.length=0;for(const c of C)G.push(...c.groupes);
    tasser(C,c=>c.R,30);for(const c of C){c.x=c.ox;c.y=c.oy;}
    // Forces entre catégories seulement : les liens rapprochent, les collisions séparent (dernier mot aux collisions).
    const L=[...liens.values()];
    for(let it=0;it<600;it++){
      if(it<200)for(const l of L){const dx=l.b.x-l.a.x,dy=l.b.y-l.a.y,d=Math.hypot(dx,dy)||1,f=(d-(l.a.R+l.b.R+40))/d*.02;l.a.x+=dx*f;l.a.y+=dy*f;l.b.x-=dx*f;l.b.y-=dy*f;}
      for(let i=0;i<C.length;i++)for(let j=i+1;j<C.length;j++){
        const a=C[i],b=C[j];let dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);if(d<.01){dx=.01;dy=0;d=.01;}
        const m=a.R+b.R+24-d;if(m>0){const f=m/d/2;a.x-=dx*f;a.y-=dy*f;b.x+=dx*f;b.y+=dy*f;}
      }
    }
    for(const g of G){g.x=g.c.x+g.gx;g.y=g.c.y+g.gy;}
    for(const g of G)for(const r of g.racines){r.x=g.x+r.ox;r.y=g.y+r.oy;for(const c of r.desc){c.x=r.x+c.dx;c.y=r.y+c.dy;}}
    return {categories:C,groupes:G,pts,liens:L,isoles};
  }
  function creer(cfg) {
    const box = cfg.conteneur;
    const state = {zoom:1, center:Date.now()/1000, scrollTop:0, selection:"", project:"", history:false, expanded:false, open:{}, openedAgents:[], vue:"liste", tout:false};
    try {
      const saved=localStorage.getItem(KEY);
      Object.assign(state,JSON.parse(saved||localStorage.getItem(LEGACY_KEY)||"{}"));
      if(!saved){state.history=false;state.project="";state.center=Date.now()/1000;state.scrollTop=0;}
    } catch (_) { /* Stockage privé indisponible. */ }
    state.zoom = clamp(Number(state.zoom) || 1, ZMIN, ZMAX);
    // Une position gardée d'une visite passée ouvrait Missions sur une période vide.
    if (!(Date.now() - state.vuLe < 3600e3)) state.center = Date.now()/1000;
    state.center = Number(state.center) || Date.now()/1000;
    const opened = new Set(list(state.openedAgents));
    const openedAgentSections = new Set();
    let data = null, alive = true, polling = false, paused = box.dataset.ouvert === "0", scheduled = false;
    let worldStart = state.center-86400, scale = state.zoom/200, restoring = false, initial = true;
    let renderDeferred=false,zoomFrame=0,worldEnd=state.center+86400,rowLayouts=[],compactDated=false;
    let detailFingerprint = "", detailId = "", stopBusy = new Set(), stopResults = new Map();
    let lastLoad = 0, loadError = false, drag = null, pinch = null, suppressClickUntil = 0;
    const pointers = new Map();
    const anciennesPages = new Map(), pagesEnCours = new Set();
    function fusionner(a,b) {
      const m=new Map();for(const x of [...list(a),...list(b)])m.set(txt(x.id)||JSON.stringify(x),x);
      return [...m.values()];
    }
    function enrichir(t) {
      const p=anciennesPages.get(t.id);if(!p)return t;
      return {...t,evenements:fusionner(p.evenements,t.evenements).sort((a,b)=>(Number(a.t)||0)-(Number(b.t)||0)||Number(a.id)-Number(b.id)),
        preuves:fusionner(p.preuves,t.preuves),etapes:fusionner(p.etapes,t.etapes),
        evenements_plus:p.plus==null?t.evenements_plus:p.plus,evenements_avant:p.avant==null?t.evenements_avant:p.avant,activites_erreur:p.erreur};
    }
    const root = node("section", "qgm-root"); root.setAttribute("aria-label", "Mission tracking");
    box.classList.add("qgm-host"); box.classList.toggle("qgm-host-expanded", !!state.expanded);
    function save() {
      if(pointers.size)return;
      state.openedAgents = [...opened]; state.vuLe = Date.now();
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { /* Non bloquant. */ }
    }
    function button(label, action, name) {
      const b = node("button", "qgm-bouton ui-btn", label); b.type = "button";
      b.setAttribute("aria-label", name || label);
      if (action) b.addEventListener("click", action);
      return b;
    }
    function icon(b, paths) {
      b.replaceChildren();
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      for(const [key,value] of Object.entries({width:18,height:18,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"var(--icone-trait)","aria-hidden":"true"}))svg.setAttribute(key,txt(value));
      for(const d of paths){const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",d);svg.append(path);}b.append(svg);
    }
    const bar = node("header", "qgm-bar");
    const status = node("span", "qgm-statut", "Loading"); status.setAttribute("role", "status");
    // Cible : recentre la frise (Liste) ou toute la carte (Carte).
    const present = button("", () => { if(state.vue==="toile"){if(toileVue)viser(vueTout());return;} state.center=Date.now()/1000; renderMap(); save(); }, "Now");
    const expand = button("", () => {
      state.expanded = !state.expanded;
      box.classList.toggle("qgm-host-expanded", state.expanded);
      root.classList.toggle("qgm-expanded", state.expanded);
      expand.setAttribute("aria-label", state.expanded ? "Collapse" : "Increase");
      save(); requestAnimationFrame(renderMap);
    }, state.expanded ? "Collapse" : "Increase");
    root.classList.toggle("qgm-expanded", !!state.expanded);
    const close = button("", () => {
      paused = true; save();
      if (cfg.fermer) cfg.fermer();
      else { box.dataset.ouvert="0"; }
    }, "Close");
    icon(present,[window.QG_ICONES.rayons,window.QG_ICONES.soleil]);
    icon(expand,[window.QG_ICONES.cadrer]);
    icon(close,[window.QG_ICONES.fermer]);
    for(const b of [present,expand,close])b.classList.add("calme","icone");
    bar.append(node("strong", "qgm-titre", "Missions"), status, present, expand, close);
    const board = node("div", "qgm-board qgm-corps");
    const controls = node("div", "qgm-controles");
    const history = button("History", () => { state.history=!state.history; toileVue=null; save(); render(); });
    let creationBusy=false;
    const creationError=node("p","qgm-creation-erreur");creationError.hidden=true;creationError.setAttribute("role","alert");
    const newConversation=button("",async()=>{
      if(creationBusy||typeof cfg.creerConversation!=="function")return;
      creationBusy=true;newConversation.disabled=true;creationError.hidden=true;
      const selected=list(data?.projets).find(p=>txt(p.id)===state.project);
      try{await cfg.creerConversation({projet_id:state.project||null,nom_projet:selected?.nom||null});}
      catch(error){if(alive){creationError.textContent="Could not create: "+txt(error.message||error);creationError.hidden=false;}}
      finally{creationBusy=false;if(alive)newConversation.disabled=false;}
    },"New conversation");
    icon(newConversation,[window.QG_ICONES.plus]);newConversation.classList.add("qgm-new-conversation","icone");newConversation.hidden=typeof cfg.creerConversation!=="function";
    // Une seule bande : Liste | Carte, Historique (bascule, montre aussi les terminés sur la carte), « + ».
    const vueToggle = node("div","qgm-vues");vueToggle.setAttribute("role","group");vueToggle.setAttribute("aria-label","View");
    const vueBoutons = ["liste","toile"].map(v=>{const b=button(v==="toile"?"Map":"List",()=>{if(state.vue!==v){state.vue=v;save();render();}});b.dataset.vue=v;b.classList.add("calme");return b;});
    vueToggle.append(...vueBoutons);
    controls.append(vueToggle,history,newConversation);
    const decisions = node("section", "qgm-decisions"); decisions.hidden = true;
    const map = node("div", "qgm-map"); map.tabIndex=0; map.setAttribute("aria-label", "Project map and timeline");
    const canvas = node("div", "qgm-canvas"); map.append(canvas);
    const toile = node("div", "qgm-toile"); toile.hidden = true;
    const toileSvg = document.createElementNS("http://www.w3.org/2000/svg","svg"), toileG = document.createElementNS(toileSvg.namespaceURI,"g");
    toileSvg.setAttribute("aria-label","Agent and session map");toileSvg.setAttribute("role","img");toileSvg.append(toileG);
    const toileInfo = node("div","qgm-toile-info"); toileInfo.setAttribute("aria-live","polite"); toileInfo.hidden = true;
    const toileLegende = node("details","qgm-toile-legende"); toileLegende.append(node("summary","","Legend"));
    const legendeFixe=[node("p","","Green circle: working. Dim dot: finished."),node("p","","A bubble groups categories and projects. Its thick outline shows the share currently working."),node("p","","+3 means three collapsed tasks. Tap to open them.")];
    toile.append(toileSvg, toileLegende, toileInfo);
    const planned = node("details", "qgm-planifies"); planned.append(node("summary","","Scheduled"));
    board.append(controls,creationError, decisions, map, toile, planned);
    const detail = node("article", "qgm-detail"); detail.hidden = true;
    root.append(bar, board, detail); box.append(root);
    function labelWidth() { return matchMedia("(max-width:600px)").matches ? 72 : 112; }
    function rememberView() {
      if (restoring || zoomFrame || !data || map.clientWidth === 0) return;
      state.center = worldStart + (map.scrollLeft + map.clientWidth/2 - labelWidth())/scale;
      state.scrollTop = map.scrollTop; save();
    }
    let ticksScheduled=false;
    map.addEventListener("scroll", () => {
      rememberView();
      if(!ticksScheduled){ticksScheduled=true;requestAnimationFrame(()=>{
        ticksScheduled=false;const axis=canvas.querySelector(".qgm-axis");
        if(alive&&axis){renderTicks(axis,map.scrollLeft);if(!pointers.size&&map.dataset.packedLeft!==txt(map.scrollLeft))placeRows(canvas.offsetWidth);}
      });}
    }, {passive:true});
    const PALIERS=[3600,10800,21600,43200,86400,172800,604800,1209600];
    const jourFormat=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short"});
    function renderTicks(axis,left) {
      const interval=PALIERS.find(p=>p*scale>=60)||PALIERS[PALIERS.length-1];
      const begin=Math.max(worldStart,worldStart+(left-labelWidth())/scale-interval);
      const finish=worldStart+(left+(map.clientWidth||700))/scale+interval;
      const key=[Math.ceil(begin/interval),Math.ceil(finish/interval),interval,scale,worldStart,labelWidth()].join(":");
      if(axis.dataset.ticks===key)return;axis.dataset.ticks=key;
      const items=[node("span","qgm-axis-label","Projects")];
      // Graduations sur minuit local ; les semaines commencent le lundi (epoch = jeudi).
      const off=-new Date(begin*1000).getTimezoneOffset()*60,phase=interval>=604800?4*86400:0;
      for(let t=Math.ceil((begin+off-phase)/interval)*interval+phase-off,n=0;t<finish&&n<100;t+=interval,n++) {
        const d=new Date(t*1000),jour=d.getHours()===0&&d.getMinutes()===0;
        const tick=node("span","qgm-tick"+(jour?" qgm-tick-jour":""),interval<86400&&!jour?tickFormat.format(d):jourFormat.format(d));tick.title=date(t);tick.style.left=(labelWidth()+(t-worldStart)*scale)+"px";items.push(tick);
      }
      axis.replaceChildren(...items);
    }
    // Le pincement change la géométrie, pas les 100 boutons ni leurs écouteurs.
    // Une reconstruction n'est utile qu'au changement de niveau de détail.
    function traceInterval(zoom=state.zoom){return 2**Math.ceil(Math.log2(44/(zoom/200)));}
    function layoutKey(){return [state.zoom<.7?0:state.zoom<1.45?1:2,state.zoom>=3.5,compactDated?traceInterval():0].join(":");}
    function moment(t){
      for(const [key,label] of [["debut","Start"],["fin","Observed end"],["derniere_activite","Last observed activity"]]){
        const raw=t[key];if(!raw)continue;
        let time=Number(raw);if(!Number.isFinite(time))time=Date.parse(raw)/1000;
        if(time>1e12)time/=1000;if(Number.isFinite(time)&&time>0)return {time,label};
      }
      return {time:null,label:"No date"};
    }
    const TRACE_H=44,MIN_ROW=44;
    function placeRow(layout,width){
      const {row,cards,traces,undated}=layout;row.style.width=width+"px";
      const leftEdge=map.scrollLeft+labelWidth(),rightEdge=map.scrollLeft+map.clientWidth;
      const cardWidth=Math.min(330,Math.max(160,map.clientWidth-labelWidth()-24)),lanes=[];
      for(const {card,start} of cards){
        const left=labelWidth()+(start-worldStart)*scale;
        const visible=left+cardWidth>leftEdge&&left<rightEdge;
        const w=visible?Math.min(cardWidth,Math.max(160,rightEdge-left-8)):cardWidth;
        card.style.width=w+"px";card.style.left=left+"px";card.style.top="6px";
        if(!visible)continue;
        let lane=lanes.find(l=>l.end+12<=left);
        if(!lane){lane={end:0,cards:[]};lanes.push(lane);}
        lane.end=left+w;lane.cards.push(card);
      }
      let height=cards.length?6:0;
      for(const lane of lanes){
        const h=Math.max(...lane.cards.map(card=>card.offsetHeight));
        for(const card of lane.cards)card.style.top=height+"px";
        height+=h+8;
      }
      let firstTrace=Infinity;
      if(traces.length){
        let visible=false;
        for(const {marker,time} of traces){
          const left=labelWidth()+(time-worldStart)*scale-22;
          marker.style.left=left+"px";marker.style.top=height+"px";
          if(left+44>leftEdge&&left<rightEdge){visible=true;firstTrace=Math.min(firstTrace,left);}
        }
        if(visible)height+=TRACE_H;
      }
      // « Sans date » partage la ligne des points tant qu'aucun point ne passe dessous.
      if(undated){
        const w=undated.firstChild.offsetWidth+16,share=firstTrace<Infinity&&firstTrace>leftEdge+w;
        if(share)undated.style.top=(height-TRACE_H)+"px";else{undated.style.top=height+"px";height+=TRACE_H;}
      }
      row.style.height=Math.max(MIN_ROW,height+(cards.length?6:0),layout.need||0)+"px";
    }
    function placeRows(width){
      const anchor=rowLayouts.find(v=>v.row.offsetTop+v.row.offsetHeight>map.scrollTop+34);
      const top=anchor?anchor.row.offsetTop:0;
      for(const layout of rowLayouts)placeRow(layout,width);
      if(anchor)map.scrollTop+=anchor.row.offsetTop-top;
      map.dataset.packedLeft=txt(map.scrollLeft);
    }
    function paintZoom() {
      zoomFrame=0;if(!alive||!data||!map.clientWidth)return;
      if(layoutKey()!==map.dataset.layoutKey||!rowLayouts.length){renderMap();save();return;}
      restoring=true;scale=state.zoom/200;
      const width=Math.max(map.clientWidth,Math.ceil((worldEnd-worldStart)*scale)+labelWidth()+400);
      canvas.style.width=width+"px";map.style.setProperty("--qgm-zoom",txt(state.zoom));
      const axis=canvas.querySelector(".qgm-axis");if(axis)axis.style.width=width+"px";
      map.scrollLeft=Math.max(0,labelWidth()+(state.center-worldStart)*scale-map.clientWidth/2);
      placeRows(width);
      const now=canvas.querySelector(".qgm-now");if(now)now.style.left=(labelWidth()+(Date.now()/1000-worldStart)*scale)+"px";

      state.scrollTop=map.scrollTop;restoring=false;if(axis)renderTicks(axis,map.scrollLeft);save();
    }
    function requestZoomPaint(){if(!zoomFrame)zoomFrame=requestAnimationFrame(paintZoom);}
    function zoomAt(factor, x) {
      if (!data) return;
      const width=map.clientWidth || 390, anchor=x == null ? width/2 : x;
      const time=worldStart+(map.scrollLeft+anchor-labelWidth())/scale;
      state.zoom=clamp(state.zoom*factor,ZMIN,ZMAX);
      const nextScale=state.zoom/200;
      state.center=time+(width/2-anchor)/nextScale;
      requestZoomPaint();
    }
    function select(id, step) {
      rememberView(); state.clusterIds=[];state.selection=txt(id); state.step=step == null ? null : step;
      detailFingerprint=""; save(); render();
      if (step != null) requestAnimationFrame(() => detail.querySelector('[data-step="'+step+'"]')?.scrollIntoView({block:"nearest"}));
    }
    function section(title, children, collapsed=false) {
      const s=node(collapsed?"details":"section","qgm-section");
      s.append(node(collapsed?"summary":"h3","",title));
      for (const c of children) s.append(c);
      return s;
    }
    function traceMarker(items,undated=false){
      const ids=items.map(t=>txt(t.id)),marker=button("",()=>{
        if(ids.length===1){select(ids[0]);return;}
        rememberView();state.selection="";state.clusterIds=ids;detailFingerprint="";save();render();
      });
      marker.className="qgm-trace"+(undated?" qgm-trace-undated":"");marker.dataset.ids=JSON.stringify(ids);
      if(ids.length===1)marker.dataset.id=ids[0];
      const states=[...new Set(items.map(normalEtat))];marker.dataset.etat=states.length===1?states[0]:"mixte";
      const title=undated?"No date · "+ids.length:ids.length===1?(items[0].titre||"Task")+" · "+labelEtat(items[0].etat):ids.length+" tasks · "+states.map(e=>items.filter(t=>normalEtat(t)===e).length+" "+labelEtat(e).toLowerCase()).join(" · ");
      marker.setAttribute("aria-label",title);marker.title=title+(undated?"": " · "+moment(items[0]).label+" : "+date(moment(items[0]).time));
      marker.append(node("span","qgm-trace-dot"),node("span","qgm-trace-label",undated?"No date · "+ids.length:ids.length>1?ids.length:""));
      return marker;
    }
    function renderMap() {
      if (!data || !alive || !map.clientWidth) return;
      const viewport=map.getBoundingClientRect();
      const anchorNode=[...canvas.querySelectorAll(".qgm-task"),...canvas.querySelectorAll(".qgm-row")].find(e=>{
        const r=e.getBoundingClientRect();return r.top>=viewport.top+34&&r.top<viewport.bottom&&(e.classList.contains("qgm-row")||(r.right>viewport.left+labelWidth()&&r.left<viewport.right));
      });
      const anchor=anchorNode?{id:anchorNode.dataset.id,project:anchorNode.dataset.project,y:anchorNode.getBoundingClientRect().top}:null;
      const tasks=list(data.taches).filter(t=>state.history||auTravail(t)),programs=list(data.planifies),projects=list(data.projets);
      let visible=tasks.filter(t=>!state.project||txt(t.projet_id)===state.project);
      if(state.project&&!visible.length){state.project="";visible=tasks;}// projet vidé : sinon plus aucune ligne pour le désélectionner
      const dates=tasks.map(t=>moment(t).time).filter(t=>t>0);
      worldStart=Math.floor(Math.min(Date.now()/1000-86400,...dates)/86400)*86400;scale=state.zoom/200;
      const futureDates=programs.map(p=>typeof p.prochain==="number"?p.prochain:Date.parse(p.prochain)/1000).filter(Number.isFinite);
      worldEnd=Math.max(Date.now()/1000+86400,...futureDates.filter(d=>d<Date.now()/1000+3*86400),...dates);rowLayouts=[];compactDated=false;
      const width=Math.max(map.clientWidth,Math.ceil((worldEnd-worldStart)*scale)+labelWidth()+400);
      // Au-delà de la frise, les repères dessinés élargissaient la zone défilable : Missions restait bloqué sur une période vide.
      if(state.center>worldStart+width/scale)state.center=Date.now()/1000;
      canvas.style.width=width+"px";map.style.setProperty("--qgm-zoom",txt(state.zoom));
      map.dataset.level=state.zoom<.7?"projets":state.zoom<1.45?"taches":"etapes";
      const rows=[],axis=node("div","qgm-axis");axis.style.width=width+"px";
      renderTicks(axis,Math.max(0,labelWidth()+(state.center-worldStart)*scale-map.clientWidth/2));rows.push(axis);
      const ordered=[...projects].sort((a,b)=>Number(visible.some(t=>txt(t.projet_id)===txt(b.id)&&actif(t)))-Number(visible.some(t=>txt(t.projet_id)===txt(a.id)&&actif(t))));
      const interval=traceInterval();
      const buildRow=(p,pt,traceOnly,label,onClick,catId,total,depth,teinte,ouvert)=>{
        const row=node("div","qgm-row");if(catId)row.dataset.categorie=catId;else row.dataset.project=txt(p.id);row.style.setProperty("--qgm-color",teinte);row.style.setProperty("--qgm-depth",txt(Math.min(depth,4)));
        const name=button(label,onClick);name.classList.replace("ui-btn","qgm-projet");if(catId){name.classList.add("qgm-cat-label");name.setAttribute("aria-expanded",txt(!!ouvert));name.append(node("span","qgm-chevron"));}name.dataset.n=total;row.append(name);
        const layout={row,name,need:0,cards:[],traces:[],undated:null},groups=new Map(),unknown=[];rowLayouts.push(layout);
        for(const t of [...pt].sort((a,b)=>(moment(a).time||0)-(moment(b).time||0)||txt(a.id).localeCompare(txt(b.id)))){
          const start=moment(t).time;
          if(!start){unknown.push(t);continue;}
          const expanded=!traceOnly&&state.zoom>=.7&&(auTravail(t)||state.zoom>=3.5);
          if(!expanded){const bucket=Math.floor((start-worldStart)/interval);if(!groups.has(bucket))groups.set(bucket,[]);groups.get(bucket).push(t);continue;}
          const card=node("article","qgm-task");card.dataset.etat=txt(t.etat);card.dataset.id=txt(t.id);
          card.addEventListener("click",e=>{if(!e.target.closest("button"))select(t.id);});
          const open=button(t.titre||"Task",()=>select(t.id));open.className="qgm-task-open";
          open.append(node("small","qgm-etat",labelEtat(t.etat)),node("small","qgm-action",t.action||"Activity not reported"));
          open.title=moment(t).label+" : "+date(start);card.append(open);
          if(state.zoom>=1.45){
            const agents=list(data.agents).filter(a=>txt(a.tache_id)===txt(t.id)),owner=agents.find(a=>!a.parent_agent_id)||agents[0];
            if(owner)card.append(node("small","qgm-responsable",owner.nom||"Agent"));
            for(const [index,step] of list(t.etapes).slice(0,2).entries()){
              const b=button(step.titre||"Step",e=>{e.stopPropagation();select(t.id,index);});b.classList.replace("ui-btn","qgm-step");b.title=labelEtat(step.etat);card.append(b);
            }
          }
          for(const dep of list(t.dependances)){const target=tasks.find(x=>txt(x.id)===txt(dep));card.append(node("span","qgm-dependance","Depends on "+(target?.titre||txt(dep))));}
          row.append(card);layout.cards.push({card,start});
        }
        for(const [bucket,items] of groups){
          const marker=traceMarker(items);row.append(marker);layout.traces.push({marker,time:items.length===1?moment(items[0]).time:worldStart+(bucket+.5)*interval});compactDated=true;
        }
        if(unknown.length){const lane=node("div","qgm-undated-lane"),marker=traceMarker(unknown,true);lane.append(marker);row.append(lane);layout.undated=lane;}
        rows.push(row);
      };
      // Même arbre que le menu des conversations ; une branche sans tâche visible n'est jamais affichée.
      const ix=indexArbre(data.arbre),noeudDe=p=>ix.m.has(txt(p.noeud))?txt(p.noeud):"autres",ici=new Map();
      for(const p of ordered){const pt=visible.filter(t=>txt(t.projet_id)===txt(p.id));if(!pt.length)continue;const k=noeudDe(p);if(!ici.has(k))ici.set(k,[]);ici.get(k).push([p,pt]);}
      const sous=n=>[...(ici.get(n.id)||[]).flatMap(x=>x[1]),...n.enf.flatMap(sous)];
      const toggleProject=p=>()=>{state.project=state.project===txt(p.id)?"":txt(p.id);save();renderMap();};
      // tete=false : catégorie seule, son contenu sans ligne d'en-tête (rien à trier).
      const branche=(n,depth,tete=true)=>{
        const mine=sous(n);if(!mine.length)return;
        const teinte=ix.teinte(n.id),enfants=n.enf.filter(e=>sous(e).length),feuille=n.parent&&!enfants.length,d=feuille||!tete?depth:depth+1;
        // Libellé « Catégorie › Projet » ; un projet rangé sur la catégorie elle-même garde son seul nom.
        const cat=ix.chemin(n.id)[0],libelle=p=>!n.parent||cat.id==="autres"?txt(p.nom||p.id):cat.nom+" › "+(p.nom||p.id);
        const projets=()=>{for(const [p,pt] of ici.get(n.id)||[])buildRow(p,pt,false,libelle(p),toggleProject(p),"",pt.length,d,teinte);};
        if(feuille){projets();return;}// projet sans sous-projet actif : ses lignes directement
        const isOpen=!tete||!!state.open?.[n.id]||!!state.project;
        if(tete)buildRow({id:"cat:"+n.id},isOpen?[]:mine,true,n.nom||n.id,()=>{if(state.project)state.project="";else state.open={...state.open,[n.id]:!isOpen};save();renderMap();},n.id,mine.length,depth,teinte,isOpen);
        if(!isOpen)return;projets();for(const e of enfants)branche(e,d);
      };
      // « Non classé » : masqué hors historique sauf s'il porte une tâche au travail, toujours replié par défaut.
      const pleines=ix.racines.filter(r=>sous(r).length&&(r.id!=="non-classe"||state.history||sous(r).some(auTravail)));   // une tâche au travail reste toujours visible
      for(const r of pleines)branche(r,0,pleines.length>1||r.id==="non-classe");
      map.dataset.layoutKey=layoutKey();
      if(!rowLayouts.length)rows.push(node("p","qgm-vide","No tasks recorded"));
      const nowLine=node("div","qgm-now");nowLine.style.left=(labelWidth()+(Date.now()/1000-worldStart)*scale)+"px";nowLine.title="Now";rows.push(nowLine);
      restoring=true;canvas.replaceChildren(...rows);
      map.scrollLeft=Math.max(0,labelWidth()+(state.center-worldStart)*scale-map.clientWidth/2);
for(const l of rowLayouts)l.name.style.height="auto";
      for(const l of rowLayouts)l.need=l.name.offsetHeight;
      for(const l of rowLayouts)l.name.style.height="";
      placeRows(width);map.scrollTop=state.scrollTop;
      if(anchor){const replacement=anchor.id?[...canvas.querySelectorAll(".qgm-task")].find(e=>e.dataset.id===anchor.id):[...canvas.querySelectorAll(".qgm-row")].find(e=>e.dataset.project===anchor.project);if(replacement)map.scrollTop+=replacement.getBoundingClientRect().top-anchor.y;}
      state.scrollTop=map.scrollTop;restoring=false;
    }
    /* Carte à zoom sémantique : chaque frame, bulles, racines et enfants s'ouvrent selon leur taille à l'écran. */
    const SVGNS="http://www.w3.org/2000/svg",KMAX=16,DOUX=matchMedia("(prefers-reduced-motion: reduce)");
    let tW=1,tH=1,toileKey="",toileVue=null,toileChoix="",carte={pts:[],categories:[],groupes:[],liens:[],fils:[],index:new Map()},ficheFrame=0,kTout=1,tween=0;
    const toilePointeurs=new Map();let toileGeste=null,toileSansClic=0;
    const mesure=document.createElement("canvas").getContext("2d"),largeurs=new Map();
    function largeur(t,gras){const k=(gras?"b":"")+t;if(!largeurs.has(k)){mesure.font=(gras?"600 ":"")+"13px "+getComputedStyle(toileSvg).fontFamily;largeurs.set(k,mesure.measureText(t).width);}return largeurs.get(k);}
    function svg(tag,attrs){const e=document.createElementNS(SVGNS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,txt(v));return e;}
    const r1=v=>Math.round(v*10)/10,court=s=>{s=txt(s);return s.length>24?s.slice(0,23)+"…":s;};
    const tr=(x,y)=>"translate("+r1(x)+" "+r1(y)+")";
    // Ouvre un groupe quand il remplit l'écran et que ses racines voisines sont à 30 px l'une de l'autre (36 = écart monde minimal).
    const kCat=c=>Math.max(.38*Math.min(tW,tH)/c.R,kTout*1.2)*1.0001;
    const kGroupe=g=>Math.max(.38*Math.min(tW,tH)/g.R,30/36,kCat(g.c)*1.2)*1.0001;
    const taille=()=>{tW=toileSvg.clientWidth||tW;tH=toileSvg.clientHeight||tH;};
    const kRacine=r=>Math.max(55/r.rr,1.6*kGroupe(r.g))*1.0001;
    function appliquerVue(){
      const k=toileVue.k;toileG.setAttribute("transform",tr(toileVue.x,toileVue.y)+" scale("+k+")");
      toileSvg.style.setProperty("--inv",(1/k).toFixed(5));
      if(!ficheFrame)ficheFrame=requestAnimationFrame(niveaux);
    }
    const COTES=[[8,4,"start"],[-8,4,"end"],[0,-12,"middle"],[0,22,"middle"]];
    const boite=(c,dx,dy,a)=>{const w=c.o.lw,x0=c.x+dx-(a==="end"?w:a==="middle"?w/2:0);return [x0-2,c.y+dy-12,x0+w+2,c.y+dy+4];};
    function montrer(o,vu){if(o.vu!==vu){o.vu=vu;o.el.classList.toggle("qgm-cache",!vu);}}
    // Niveaux puis étiquettes : gloutonnes par importance, une étiquette qui chevauche ou sort de l'écran est masquée.
    function niveaux(){
      ficheFrame=0;if(!toileVue||!alive)return;taille();
      const k=toileVue.k,W=tW,H=tH,ecran=(x,y)=>[x*k+toileVue.x,y*k+toileVue.y],cands=[],pris=[];
      const s=toileSvg.getBoundingClientRect(),lg=toileLegende.getBoundingClientRect();if(lg.width)pris.push([lg.left-s.left-4,lg.top-s.top-4,lg.right-s.left+4,lg.bottom-s.top+4]);
      for(const c of carte.categories){c.ouvert=k>=kCat(c);}
      // Catégorie fermée : sa bulle seule. Ouverte : ses bulles projet, puis les points du projet ouvert.
      for(const g of [...carte.categories,...carte.groupes]){
        const dedans=!g.c||g.c.ouvert;if(g.c)g.ouvert=dedans&&k>=kGroupe(g);
        montrer(g,dedans&&!g.ouvert);g.el.classList.toggle("qgm-toile-ouvert",g.ouvert);
        if(dedans&&!g.ouvert){
          // Bulle au bord : l'étiquette glisse dans l'écran plutôt que de disparaître.
          const [x,y]=ecran(g.x,g.y),dx=x>0&&x<W&&g.lw+8<W?clamp(x,g.lw/2+4,W-g.lw/2-4)-x:0;
          if(g.dx!==dx){g.dx=dx;for(const t of g.el.querySelectorAll("text"))t.setAttribute("x",r1(dx));}
          cands.push({o:g,rang:9,b:[x+dx-g.lw/2,y-17,x+dx+g.lw/2,y+17]});
        }
      }
      for(const l of carte.liens)montrer(l,!l.a.ouvert&&!l.b.ouvert);
      for(const p of carte.pts){
        const r=p.racine,vu=p===r?r.g.ouvert:r.g.ouvert&&k>=kRacine(r);montrer(p,vu);
        if(p===r){p.ouverte=vu&&k>=kRacine(r);p.el.classList.toggle("qgm-toile-replie",vu&&!p.ouverte&&p.desc.length>0);}
        if(!vu)continue;const [x,y]=ecran(p.x,p.y),d=(p===r?p.taille:4)+(p.ton==="actif"?4:1);pris.push([x-d,y-d,x+d,y+d,p]);
        // Badge « +N » toujours dessiné (rect de y-36 à y-18) : obstacle pour les étiquettes des autres.
        if(p===r&&p.desc.length&&!p.ouverte)pris.push([x+10,y-38,x+14+p.bw,y-16,p]);
        // Titre : point au travail, point touché, ou zoom proche seulement.
        const nomme=p.travail||p.id===toileChoix||k>=kRacine(r)*1.9;p.el.classList.toggle("qgm-toile-muet",!nomme);if(!nomme)continue;
        cands.push({o:p,rang:p===r?RANG[p.ton]+4+(p.el.classList.contains("qgm-toile-lie")?9:0):RANG[p.ton]+(p.el.classList.contains("qgm-toile-lie")?9:0),
          b:p===r?[x-p.lw/2,y+p.taille+2,x+Math.max(p.lw/2,p.desc.length&&!p.ouverte?p.bw+12:0),y+p.taille+22]:null,x,y});
      }
      for(const f of carte.fils)montrer(f,f.q.vu);
      // Points visibles d'abord : une étiquette ne recouvre jamais le point d'un autre.
      cands.sort((a,b)=>b.rang-a.rang||(b.o.n&&b.o.n.maj||b.o.actifs||0)-(a.o.n&&a.o.n.maj||a.o.actifs||0));
      const libre=(c,b)=>b&&b[0]>=0&&b[2]<=W&&b[1]>=0&&b[3]<=H&&!pris.some(o=>o[4]!==c.o&&b[0]<o[2]&&o[0]<b[2]&&b[1]<o[3]&&o[1]<b[3]);
      for(const c of cands){
        // Enfant : étiquette à droite, sinon à gauche, au-dessus ou au-dessous du point.
        let ok,j=-1;
        if(c.b)ok=libre(c,c.b);else{j=COTES.findIndex(([dx,dy,t])=>libre(c,boite(c,dx,dy,t)));ok=j>=0;j=Math.max(0,j);c.b=boite(c,...COTES[j]);}
        if(ok)pris.push(c.b);c.o.el.classList.toggle("qgm-toile-sans-nom",!ok);if(c.o.nb)c.o.nb.style.display=ok?"none":"inline";
        if(j>=0&&c.o.cote!==j){c.o.cote=j;const t=c.o.el.querySelector("text"),[dx,dy,an]=COTES[j];t.setAttribute("x",dx);t.setAttribute("y",dy);t.setAttribute("text-anchor",an);}
      }
    }
    const vueSur=(x,y,k,hy)=>(taille(),{k,x:tW/2-x*k,y:tH*(hy||.5)-y*k});
    const ancetres=g=>carte.ix.chemin(g.noeud).filter(a=>a.id!==g.noeud);
    function cadre(G,borne){
      const W=toileSvg.clientWidth,H=toileSvg.clientHeight;if(!G.length)return {k:1,x:0,y:0};
      let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
      for(const g of G){x0=Math.min(x0,g.x-g.R);y0=Math.min(y0,g.y-g.R);x1=Math.max(x1,g.x+g.R);y1=Math.max(y1,g.y+g.R);}
      const k=Math.min((W-24)/(x1-x0),(H-48)/(y1-y0));return vueSur((x0+x1)/2,(y0+y1)/2,borne?clamp(k,kTout*.5,KMAX):k);
    }
    function vueTout(){const v=cadre(carte.categories);kTout=v.k;return v;}
    const vueGroupe=g=>vueSur(g.x,g.y,clamp(Math.max(.45*Math.min(tW,tH)/g.R,(g.c?kGroupe:kCat)(g)),kTout*.5,KMAX));
    const vueRacine=r=>vueSur(r.x,r.y,clamp(Math.max(Math.min(.4*Math.min(tW,tH)/r.rr,kRacine(r)*2),kRacine(r)*1.05),kTout*.5,KMAX));
    // Zoom animé : échelle géométrique, centre monde linéaire ; immédiat si mouvement réduit.
    function viser(v){
      cancelAnimationFrame(tween);if(!toileVue||DOUX.matches){toileVue=v;appliquerVue();return;}
      const W=toileSvg.clientWidth/2,H=toileSvg.clientHeight/2,a={...toileVue},t0=performance.now();
      const c=o=>[(W-o.x)/o.k,(H-o.y)/o.k],ca=c(a),cb=c(v);
      const pas=t=>{const u=Math.min(1,(t-t0)/350),e=u<.5?2*u*u:1-2*(1-u)*(1-u),k=a.k*Math.pow(v.k/a.k,e);
        toileVue=u<1?{k,x:W-(ca[0]+(cb[0]-ca[0])*e)*k,y:H-(ca[1]+(cb[1]-ca[1])*e)*k}:v;
        appliquerVue();if(u<1)tween=requestAnimationFrame(pas);};
      tween=requestAnimationFrame(pas);
    }
    function toileZoom(f,cx,cy){
      if(!toileVue)return;cancelAnimationFrame(tween);const r=toileSvg.getBoundingClientRect();
      cx=cx==null?r.width/2:cx;cy=cy==null?r.height/2:cy;
      const k=clamp(toileVue.k*f,kTout*.5,KMAX);
      toileVue={k,x:cx-(cx-toileVue.x)*k/toileVue.k,y:cy-(cy-toileVue.y)*k/toileVue.k};appliquerVue();
    }
    function centrer(p){const r=p.racine,k=Math.max(toileVue.k,kRacine(r)*1.05);viser(vueSur(p.x,p.y,clamp(k,kTout*.5,KMAX),.3));}
    function infoToile(id){
      const p=carte.index.get(id);toileChoix=p?id:"";toileInfo.hidden=!p;toileSvg.classList.toggle("qgm-toile-focus",!!p);
      const lies=new Set();if(p){for(let a=p;a&&!lies.has(a);a=a.par)lies.add(a);for(const c of p.enf)lies.add(c);}
      for(const q of carte.pts){q.el.classList.toggle("qgm-toile-lie",lies.has(q));q.el.classList.toggle("qgm-toile-choisi",q===p);}
      for(const f of carte.fils)f.el.classList.toggle("qgm-toile-lie",lies.has(f.p)&&lies.has(f.q));
      if(toileVue&&!ficheFrame)ficheFrame=requestAnimationFrame(niveaux);
      if(!p)return;
      const n=p.n,parent=n.parent!=null?(toile.byId||new Map()).get(txt(n.parent)):null,actions=node("div","qgm-toile-actions");
      actions.append(button("Center",()=>centrer(p)),button("Close",()=>infoToile("")));
      toileInfo.replaceChildren(node("strong","",n.nom||n.id),node("p","qgm-etat","Status: "+labelEtat(n.etat)),
        node("p","","Source: "+(n.source||"Not specified")),node("p","","Project: "+[...ancetres(p.g).map(a=>a.nom),p.g.nom].join(" › ")),node("p","","Parent: "+(parent?(parent.nom||parent.id):"None (root)")),
        node("p","","Children: "+p.enf.length),actions);
    }
    function renderToile(){
      if(!data||!alive)return;
      const t=data.toile||{},noeuds=list(t.noeuds),now=Date.now()/1000;
      const key=(state.history?1:0)+JSON.stringify(data.arbre||[])+"|"+noeuds.map(n=>[n.id,n.etat,n.parent,n.nom,n.groupe,n.noeud,tonToile(n,now),Number(n.maj)>now-7*JOUR].join("\u0001")).join("\u0002");
      if(key!==toileKey){
        toileKey=key;toile.byId=new Map(noeuds.map(n=>[txt(n.id),n]));
        const {categories,groupes,pts,liens}=disposerToile(noeuds,!!state.history,now,data.arbre),fils=[],ix=indexArbre(data.arbre);
        for(const g of [...categories,...groupes])g.teinte=ix.teinte(g.noeud);
        const gLiens=svg("g",{class:"qgm-toile-gliens"}),gBulles=svg("g",{class:"qgm-toile-bulles"}),gFils=svg("g",{class:"qgm-toile-liens"}),gPts=svg("g",{class:"qgm-toile-points"});
        for(const l of liens){l.el=svg("line",{x1:r1(l.a.x),y1:r1(l.a.y),x2:r1(l.b.x),y2:r1(l.b.y)});gLiens.append(l.el);}
        const pl=(n,m)=>n+" "+m+(n>1?"s":"");
        for(const g of [...categories,...groupes]){
          // Compteur : parties non nulles seulement, total des tâches à part.
          const nom=court(g.nom),parts=[g.cours&&g.cours+" in progress",g.attente&&g.attente+" waiting",g.bloque&&pl(g.bloque,"blocked"),g.averif&&pl(g.averif,"unconfirmed"),g.recent&&pl(g.recent,"recent"),g.histo&&pl(g.histo,"historique"),pl(g.n,"task")].filter(Boolean),sous=parts.join(" · ");
          // Sur la carte : le nom et un seul compte ; le détail est dans la bulle d'aide, le nom lu à voix haute et le panneau du toucher.
          const compte=g.cours?g.cours+" in progress":pl(g.n,"task");g.detail=sous;g.lw=Math.max(largeur(nom,1),largeur(compte))+8;
          const titre=svg("title",{});titre.textContent=g.nom+" · "+sous;
          // Étiquette masquée (bulle trop petite) : le total reste lisible.
          g.nb=Object.assign(svg("text",{y:4,"text-anchor":"middle",class:"qgm-toile-gnb",style:"display:none"}),{textContent:String(g.n)});
          const inv=svg("g",{class:"qgm-toile-inv"}),t1=svg("text",{y:-4,"text-anchor":"middle",class:"qgm-toile-gnom"}),t2=svg("text",{y:13,"text-anchor":"middle",class:"qgm-toile-gsous"});
          t1.textContent=nom;t2.textContent=compte;inv.append(g.nb,t1,t2);
          const fondu=svg("g",{class:"qgm-toile-fondu"});
          fondu.append(svg("circle",{class:"qgm-toile-anneau",r:r1(g.R),pathLength:100,"stroke-dasharray":r1(100*g.actifs/g.n)+" 100",transform:"rotate(-90)"}),inv);
          g.el=svg("g",{class:"qgm-toile-bulle"+(g.c?"":" qgm-toile-cat"),[g.c?"data-groupe":"data-categorie"]:g.nom,"data-actif":g.actifs?1:0,role:"img","aria-label":titre.textContent,transform:tr(g.x,g.y),style:"--c:"+g.teinte});
          g.el.append(titre,svg("circle",{class:"qgm-toile-zone",r:r1(g.R)}),fondu);g.vu=true;gBulles.append(g.el);
        }
        for(const p of pts){
          const nom=court(p.n.nom||p.id),racine=p.racine===p;p.lw=largeur(nom,racine)+(racine?14:0);
          const titre=svg("title",{});titre.textContent=txt(p.n.nom||p.id)+" · "+labelEtat(p.n.etat);
          const inv=svg("g",{class:"qgm-toile-inv"}),r=racine?p.taille:4;
          if(p.compte==="cours")inv.append(svg("circle",{class:"qgm-toile-halo",r:r+4}));
          inv.append(svg("circle",{class:"qgm-toile-cible",r:16}),svg("circle",{class:"qgm-toile-dot",r}));
          if(racine){
            inv.append(svg("rect",{class:"qgm-toile-fiche",x:r1(-p.lw/2),y:r1(r+2),width:r1(p.lw),height:20,rx:3}));
            const label=svg("text",{y:r1(r+16),"text-anchor":"middle",class:"qgm-toile-racine"});label.textContent=nom;inv.append(label);
            if(p.desc.length){const b="+"+p.desc.length;p.bw=largeur(b,1)+12;const badge=svg("g",{class:"qgm-toile-badge",transform:"translate(12 -12)"});
              const tb=svg("text",{x:r1(p.bw/2),y:-11,"text-anchor":"middle"});tb.textContent=b;
              badge.append(svg("line",{x1:-12+r*.7,y1:12-r*.7,x2:0,y2:0}),svg("rect",{x:0,y:-24,width:r1(p.bw),height:18,rx:9}),tb);inv.append(badge);}
          }else{const label=svg("text",{x:8,y:4});label.textContent=nom;inv.append(label);}
          const fondu=svg("g",{class:"qgm-toile-fondu"});fondu.append(inv);
          p.el=svg("g",{class:"qgm-toile-point qgm-cache"+(p.travail?"":" qgm-toile-terne"),"data-id":p.id,"data-etat":p.ton,transform:tr(p.x,p.y),style:"--c:"+p.g.teinte});p.el.append(titre,fondu);p.vu=false;
          if(!racine){const f={el:svg("line",{class:"qgm-cache",x1:r1(p.par&&p.par.racine===p.racine?p.par.x:p.racine.x),y1:r1(p.par&&p.par.racine===p.racine?p.par.y:p.racine.y),x2:r1(p.x),y2:r1(p.y)}),
            p:p.par&&p.par.racine===p.racine?p.par:p.racine,q:p,vu:false};fils.push(f);gFils.append(f.el);}
        }
        for(const p of pts)if(p.racine===p)gPts.append(p.el);
        for(const p of pts)if(p.racine!==p)gPts.prepend(p.el);// Racines au-dessus de leurs enfants.
        carte={pts,categories,groupes,liens,fils,ix,index:new Map(pts.map(p=>[p.id,p]))};
        toileG.replaceChildren(gLiens,gBulles,gFils,gPts);
        toileLegende.replaceChildren(toileLegende.firstChild,...categories.map(c=>{const l=node("p","qgm-toile-cle",c.nom);l.style.setProperty("--c",c.teinte);return l;}),...legendeFixe);
        if(!pts.length)toileG.append(Object.assign(svg("text",{x:16,y:30,class:"qgm-toile-vide"}),{textContent:state.history?"No agents in the last 7 days":"No agents working"}));
        const cadre=vueTout();if(toileVue&&kTout)toileVue.k=clamp(toileVue.k,kTout*.5,KMAX);else toileVue=cadre;
        infoToile(toileChoix);
      }
      if(!toileVue&&carte.categories.length)toileVue=vueTout();
      if(toileVue)appliquerVue();
    }
    toileSvg.addEventListener("wheel",e=>{e.preventDefault();const r=toileSvg.getBoundingClientRect();toileZoom(e.deltaY<0?1.15:1/1.15,e.clientX-r.left,e.clientY-r.top);},{passive:false});
    toileSvg.addEventListener("pointerdown",e=>{
      if(e.button>0||!toileVue)return;cancelAnimationFrame(tween);toilePointeurs.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const a=[...toilePointeurs.values()],r=toileSvg.getBoundingClientRect();
      const mx=a.reduce((s,p)=>s+p.x,0)/a.length-r.left,my=a.reduce((s,p)=>s+p.y,0)/a.length-r.top;
      toileGeste={mx,my,d:a.length>1?Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)||1:0,vue:{...toileVue},bouge:toileGeste?.bouge||false};
    });
    toileSvg.addEventListener("pointermove",e=>{
      if(!toilePointeurs.has(e.pointerId)||!toileGeste)return;toilePointeurs.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const a=[...toilePointeurs.values()],r=toileSvg.getBoundingClientRect(),v=toileGeste.vue;
      const mx=a.reduce((s,p)=>s+p.x,0)/a.length-r.left,my=a.reduce((s,p)=>s+p.y,0)/a.length-r.top;
      if(!toileGeste.bouge&&Math.hypot(mx-toileGeste.mx,my-toileGeste.my)<6&&a.length<2)return;
      // Capture au premier mouvement seulement : un tap doit garder sa cible (le point).
      if(!toileSvg.hasPointerCapture(e.pointerId)){try{toileSvg.setPointerCapture(e.pointerId);}catch(_){/* Pointeurs simulés. */}}
      toileGeste.bouge=true;toileSansClic=Date.now()+300;
      const k=a.length>1&&toileGeste.d?clamp(v.k*Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)/toileGeste.d,kTout*.5,KMAX):v.k;
      toileVue={k,x:mx-(toileGeste.mx-v.x)*k/v.k,y:my-(toileGeste.my-v.y)*k/v.k};appliquerVue();
    });
    const finToile=e=>{
      if(!toilePointeurs.delete(e.pointerId))return;
      if(!toilePointeurs.size){toileGeste=null;return;}
      const p=[...toilePointeurs.values()][0],r=toileSvg.getBoundingClientRect();
      toileGeste={mx:p.x-r.left,my:p.y-r.top,d:0,vue:{...toileVue},bouge:true};
    };
    toileSvg.addEventListener("pointerup",finToile);toileSvg.addEventListener("pointercancel",finToile);
    // Tap : bulle = zoom sur le groupe, badge = zoom sur la racine, point = panneau, fond = ferme.
    toileSvg.addEventListener("click",e=>{
      if(Date.now()<toileSansClic)return;
      const bulle=e.target.closest(".qgm-toile-bulle:not(.qgm-toile-ouvert)"),badge=e.target.closest(".qgm-toile-badge"),g=e.target.closest(".qgm-toile-point");
      if(bulle){const G=[...carte.categories,...carte.groupes].find(x=>x.el===bulle);if(G){infoToile("");toileInfo.replaceChildren(node("strong","",G.nom),node("p","",G.detail));toileInfo.hidden=false;viser(vueGroupe(G));}return;}
      if(badge&&g){const p=carte.index.get(g.dataset.id);if(p)viser(vueRacine(p));return;}
      infoToile(g?g.dataset.id:"");
    });
    function renderTraceGroup(items){
      const fingerprint="traces:"+JSON.stringify(items.map(t=>[t.id,t.titre,t.etat,moment(t)]));if(detailFingerprint===fingerprint)return;
      const scroll=detailFingerprint.startsWith("traces:")?detail.scrollTop:0;detailFingerprint=fingerprint;detailId="";
      detail.replaceChildren(button("Back to map",()=>{state.clusterIds=[];save();render();}),node("h2","",items.length+" tasks"));
      for(const t of items){const m=moment(t);const entry=button(t.titre||"Task",()=>select(t.id));entry.classList.add("qgm-trace-entry");entry.dataset.id=txt(t.id);entry.append(node("small","qgm-etat",labelEtat(t.etat)),node("small","qgm-date",m.time?m.label+" : "+date(m.time):"No date"));detail.append(entry);}
      detail.scrollTop=scroll;
    }
    function renderDetail(t) {
      t=enrichir(t);
      const agents=list(data.agents).filter(a=>txt(a.tache_id)===txt(t.id));
      const fingerprint=JSON.stringify([t,agents,[...opened],state.step,stopResults.get(t.id),stopBusy.has(t.id)]);
      if(fingerprint===detailFingerprint)return;
      const scroll=detailId===txt(t.id)?detail.scrollTop:0;
      detailId=txt(t.id);detailFingerprint=fingerprint;
      detail.replaceChildren(button("Back to map",()=>{
        state.selection="";state.step=null;save();render();requestAnimationFrame(()=>map.focus({preventScroll:true}));
      }),node("h2","",t.titre||"Task"));
      detail.style.setProperty("--qgm-color","var(--tres-pale)");
      detail.append(node("p","qgm-etat",labelEtat(t.etat)),node("p","","Action: "+(t.action||"Not specified")));
      if(t.blocage)detail.append(node("p","qgm-blocage","Blocker: "+t.blocage));
      const stamp=Number(t.derniere_activite||t.debut);
      detail.append(node("p","qgm-date",(actif(t)&&stamp&&Date.now()/1000-stamp>180?"Older activity · ":"Last activity: ")+date(stamp)));
      if(agents.length) {
        const tree=section("Agents",[],true), seen=new Set(), known=new Set(agents.map(a=>txt(a.id)));
        tree.open=openedAgentSections.has(txt(t.id));
        tree.addEventListener("toggle",()=>tree.open?openedAgentSections.add(txt(t.id)):openedAgentSections.delete(txt(t.id)));
        function branch(a,depth) {
          if(seen.has(txt(a.id)))return;seen.add(txt(a.id));
          const wrap=node("div","qgm-agent-branche"); wrap.style.setProperty("--qgm-depth",txt(Math.min(depth,6)));
          const b=button((a.nom||"Agent")+" · "+labelEtat(a.etat),()=>{opened.has(txt(a.id))?opened.delete(txt(a.id)):opened.add(txt(a.id));save();renderDetail(t);});
          b.classList.add("qgm-agent");b.setAttribute("aria-expanded",txt(opened.has(txt(a.id))));wrap.append(b);tree.append(wrap);
          if(opened.has(txt(a.id))) {
            if(a.mission)wrap.append(node("p","","Mission: "+a.mission));
            if(a.action)wrap.append(node("p","","Action: "+a.action));
            if(a.derniere_activite)wrap.append(node("p","qgm-date",date(a.derniere_activite)));
            if(a.resultat)wrap.append(node("p","qgm-resultat",a.resultat));
            for(const child of agents.filter(c=>txt(c.parent_agent_id)===txt(a.id)))branch(child,depth+1);
          }
        }
        for(const a of agents.filter(a=>!a.parent_agent_id||!known.has(txt(a.parent_agent_id))))branch(a,0);
        if(!seen.size)for(const a of agents)branch(a,0);
        detail.append(tree);
      }
      const events=list(t.evenements).map(e=>node("p","qgm-event",date(e.t)+" · "+(e.texte||labelEtat(e.type))));
      const activity=section("Activity",events.length?events:[node("p","qgm-vide","No activity recorded")]);
      if(t.evenements_plus&&cfg.chargerEvenements){
        const more=button(pagesEnCours.has(t.id)?"Loading…":"Load earlier activity",async()=>{
          if(pagesEnCours.has(t.id))return;pagesEnCours.add(t.id);more.disabled=true;
          try{
            const response=await cfg.chargerEvenements(t.id,t.evenements_avant);
            const previous=list(response?.taches).find(x=>txt(x.id)===txt(t.id));
            if(!response?.ok||!previous)throw Error("Activity unavailable");
            const old=anciennesPages.get(t.id)||{};
            anciennesPages.set(t.id,{evenements:fusionner(previous.evenements,old.evenements),preuves:fusionner(previous.preuves,old.preuves),etapes:fusionner(previous.etapes,old.etapes),plus:!!previous.evenements_plus,avant:previous.evenements_avant,erreur:null});
          }catch(error){anciennesPages.set(t.id,{...anciennesPages.get(t.id),erreur:txt(error.message||error)});}
          finally{pagesEnCours.delete(t.id);detailFingerprint="";if(alive&&state.selection===txt(t.id))renderDetail(list(data.taches).find(x=>txt(x.id)===txt(t.id))||t);}
        });more.disabled=pagesEnCours.has(t.id);activity.append(more);
      }
      if(t.activites_erreur)activity.append(node("p","qgm-erreur",t.activites_erreur));
      detail.append(activity);
      const proofs=list(t.preuves).map(p=>{
        const item=node("div","qgm-preuve");item.append(node("strong","",p.titre||p.type||"Evidence"));
        if(p.texte)item.append(node("p","",p.texte));
        if(p.ref)item.append(node("code","",p.ref));
        const content=[p.titre,p.texte,p.ref].filter(Boolean).join("\n");
        if(content)item.append(button("Copy",async e=>{
          const b=e.currentTarget;
          try{await navigator.clipboard.writeText(content);b.textContent="Copied";b.setAttribute("aria-label","Copied");}
          catch(_){b.textContent="Copy unavailable";b.setAttribute("aria-label","Copy unavailable");}
        }));
        return item;
      });
      detail.append(section("Evidence",proofs.length?proofs:[node("p","qgm-vide","No evidence recorded")]));
      const steps=list(t.etapes).map((s,i)=>{
        const p=node("p","qgm-etape",(s.titre||"Step")+" · "+labelEtat(s.etat)+" · approval: "+(s.accord===true?"confirmed":"unconfirmed"));p.dataset.step=txt(i);return p;
      });
      detail.append(section("Next step known",steps.length?steps:[node("p","qgm-vide","Next step undefined")]));
      const tech=node("details","qgm-section");tech.append(node("summary","","Technical details"),node("pre","",JSON.stringify({run_id:t.run_id,source:t.source,dependances:t.dependances},null,2)));detail.append(tech);
      if(actif(t)&&t.agent_id&&cfg.arreter) {
        const stop=button(stopBusy.has(t.id)?"Stopping…":"Stop",async()=>{
          if(stopBusy.has(t.id))return;stopBusy.add(t.id);renderDetail(t);
          try {
            const response=await cfg.arreter(t.agent_id);
            if(response?.code>=400||response?.d?.ok===false)throw Error(response?.d?.erreur||"Stop rejected");
            stopResults.set(t.id,{ok:true,texte:response?.d?.arrete===true?"Stop confirmed":"Stop requested"});
            await load();
          } catch(error) {stopResults.set(t.id,{ok:false,texte:"Could not stop: "+txt(error.message||error)});}
          finally {stopBusy.delete(t.id);if(alive&&state.selection===txt(t.id))renderDetail(list(data.taches).find(x=>txt(x.id)===txt(t.id))||t);}
        });stop.disabled=stopBusy.has(t.id);detail.append(stop);
      }
      const result=stopResults.get(t.id);if(result)detail.append(node("p",result.ok?"qgm-resultat":"qgm-erreur",result.texte));
      if(t.conversation_id&&cfg.ouvrirConversation)detail.append(button("Open conversation",()=>cfg.ouvrirConversation(t.conversation_id)));
      detail.scrollTop=scroll;
    }
    function render() {
      if(!alive)return;
      scheduled=false;
      if(pointers.size){renderDeferred=true;return;}
      renderDeferred=false;
      if(!data) {status.textContent=loadError?"Connection interrupted":"Loading";return;}
      const projects=list(data.projets), old=state.project;
      if(!projects.some(p=>txt(p.id)===old))state.project="";
      if(!state.history){
        const shown=new Set(list(data.taches).filter(auTravail).map(t=>txt(t.id))),selected=list(data.taches).find(t=>txt(t.id)===txt(state.selection));
        if(selected&&!shown.has(txt(selected.id)))state.selection="";
        if(list(state.clusterIds).some(id=>!shown.has(txt(id))))state.clusterIds=[];
      }
      history.textContent=state.history?"Hide history":"History ("+list(data.taches).filter(t=>!auTravail(t)).length+")";
      history.setAttribute("aria-label",history.textContent);history.setAttribute("aria-pressed",txt(state.history));
      const enToile=state.vue==="toile";map.hidden=enToile;toile.hidden=!enToile;
      for(const b of vueBoutons)b.setAttribute("aria-pressed",txt(b.dataset.vue===(enToile?"toile":"liste")));
      const ds=list(data.decisions);decisions.hidden=!ds.length;
      decisions.replaceChildren(node("strong","","Your turn"),...ds.map(d=>{
        const t=list(data.taches).find(t=>txt(t.id)===txt(d.tache_id||d.run_id));
        return t?button(d.texte||d.titre||t.titre,()=>select(t.id)):node("p","",d.texte||d.titre||"Decision pending");
      }));
      const wasOpen=planned.open;planned.replaceChildren(node("summary","","Scheduled ("+list(data.planifies).length+")"));planned.open=wasOpen;
      for(const p of list(data.planifies))planned.append(programme(p));
      if(!list(data.planifies).length)planned.append(node("p","qgm-vide","No scheduled tasks"));
      const selected=list(data.taches).find(t=>txt(t.id)===state.selection);
      const cluster=list(data.taches).filter(t=>list(state.clusterIds).includes(txt(t.id)));
      board.hidden=!!selected||!!cluster.length;detail.hidden=!board.hidden;
      if(selected)renderDetail(selected);else if(cluster.length)renderTraceGroup(cluster);else {state.selection="";state.clusterIds=[];(state.vue==="toile"?renderToile:renderMap)();}
      refreshStatus();
    }
    function programme(p){
      const ligne=node("p","qgm-programme",p.nom||"Routine");
      ligne.append(node("span","","Next: "+date(p.prochain)+" · last: "+(p.dernier||"Not specified")));return ligne;
    }
    function refreshStatus() {
      if(!alive)return;
      const old=data&&(Date.now()-lastLoad>30000||(Number(data.genere)>0&&Date.now()/1000-Number(data.genere)>30));
      status.textContent=loadError?"Connection interrupted":old?"Outdated data":data?"Up to date":"Loading";
      status.title=lastLoad?"Received: "+date(lastLoad):"";
    }
    function schedule(){if(!scheduled&&alive){scheduled=true;requestAnimationFrame(render);}}
    async function load() {
      if(polling||!alive)return;polling=true;
      try {
        const incoming=await cfg.charger();
        if(!alive)return;
        if(!incoming?.ok)throw Error("Data unavailable");
        data=incoming;lastLoad=Date.now();loadError=false;schedule();
      } catch(_){if(alive){loadError=true;refreshStatus();}}
      finally{polling=false;}
    }
    map.addEventListener("wheel",e=>{
      if(e.ctrlKey||e.metaKey){e.preventDefault();zoomAt(e.deltaY<0?1.12:1/1.12,e.clientX-map.getBoundingClientRect().left);}
    },{passive:false});
    map.addEventListener("pointerdown",e=>{
      if(e.button>0)return;
      if(!pointers.size)suppressClickUntil=0;
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(pointers.size===1)drag={x:e.clientX,y:e.clientY,left:map.scrollLeft,top:map.scrollTop,moved:false};
      if(pointers.size===2){for(const id of pointers.keys()){try{map.setPointerCapture(id);}catch(_){/* Pointeurs simulés. */}}const a=[...pointers.values()], x=(a[0].x+a[1].x)/2-map.getBoundingClientRect().left;pinch={distance:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)||1,zoom:state.zoom,time:worldStart+(map.scrollLeft+x-labelWidth())/scale};}
      // Ne jamais capturer un simple clic : cela volerait les boutons des tâches.
    });
    map.addEventListener("pointermove",e=>{
      if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(pointers.size===2&&pinch){
        const a=[...pointers.values()], x=(a[0].x+a[1].x)/2-map.getBoundingClientRect().left;
        state.zoom=clamp(pinch.zoom*Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)/pinch.distance,ZMIN,ZMAX);
        state.center=pinch.time+(map.clientWidth/2-x)/(state.zoom/200);suppressClickUntil=Date.now()+300;requestZoomPaint();
      }else if(drag){
        if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6&&!drag.moved)return;
        drag.moved=true;suppressClickUntil=Date.now()+300;
        try{map.setPointerCapture(e.pointerId);}catch(_){/* Événements synthétiques sans pointeur natif. */}
        map.scrollLeft=Math.max(0,drag.left+drag.x-e.clientX);map.scrollTop=Math.max(0,drag.top+drag.y-e.clientY);rememberView();
      }
    });
    const release=e=>{
      if(!pointers.delete(e.pointerId))return;
      if(pointers.size<2){pinch=null;if(zoomFrame){cancelAnimationFrame(zoomFrame);paintZoom();}}
      if(pointers.size===1){const remaining=[...pointers.values()][0];drag={x:remaining.x,y:remaining.y,left:map.scrollLeft,top:map.scrollTop,moved:true};}
      if(!pointers.size){drag=null;if(zoomFrame){cancelAnimationFrame(zoomFrame);paintZoom();}if(map.dataset.packedLeft!==txt(map.scrollLeft))placeRows(canvas.offsetWidth);rememberView();save();if(renderDeferred)schedule();}
    };
    map.addEventListener("pointerup",release);map.addEventListener("pointercancel",release);
    // Une capture tactile implicite quitte le bouton lors du transfert vers la carte.
    // Cette perte sur l'enfant n'est pas la fin du geste capturé par la carte.
    map.addEventListener("lostpointercapture",e=>{if(e.target===map&&!map.hasPointerCapture(e.pointerId))release(e);});
    map.addEventListener("click",e=>{if(Date.now()<suppressClickUntil){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
    root.addEventListener("keydown",e=>{
      if(e.target.closest("input,textarea,select"))return;
      if(e.key==="Escape"){e.preventDefault();retour();}
      const zoomKey=f=>state.vue==="toile"?toileZoom(f):zoomAt(f);
      if(e.key==="+"||e.key==="="){e.preventDefault();zoomKey(1.3);}
      if(e.key==="-"){e.preventDefault();zoomKey(1/1.3);}
    });
    function retour(){if(state.selection)select("");else if(list(state.clusterIds).length){state.clusterIds=[];save();render();}else close.click();}
    const resized=()=>{if(!paused&&!state.selection)renderMap();};
    const online=()=>{if(!paused)load();};
    window.addEventListener("resize",resized);window.addEventListener("online",online);
    const timer=setInterval(()=>{refreshStatus();if(!paused&&!document.hidden)load();},5000);
    load();
    return {
      retour,
      actualiser(d){if(!alive)return;data=d;lastLoad=Date.now();loadError=false;schedule();},
      ouvrir(){paused=false;box.dataset.ouvert="1";render();load();},
      fermer(){paused=true;save();},
      detruire(){alive=false;clearInterval(timer);cancelAnimationFrame(zoomFrame);window.removeEventListener("resize",resized);window.removeEventListener("online",online);root.remove();box.classList.remove("qgm-host","qgm-host-expanded");},
      element:root
    };
  }
  window.AgentsMissions={creer,disposerToile};
})();
