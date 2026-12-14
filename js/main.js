/* =========================================================
   Bild-Fallback: fehlt eine Datei (z.B. noch nicht hochgeladenes
   Portrait), zeigt der Browser sonst ein Kaputt-Icon. Ersetzt die src
   bei Ladefehler durch ein graues 1x1-SVG. 'error' bubbelt nicht,
   daher capture-Phase (true).
   ========================================================= */
var IMG_FALLBACK = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1' fill='%23ccc'/%3E%3C/svg%3E";
document.addEventListener('error', function(e){
  var el = e.target;
  if(el.tagName === 'IMG' && el.src !== IMG_FALLBACK){
    el.src = IMG_FALLBACK;
  }
}, true);

/* =========================================================
   Bildschutz: Rechtsklick-Menü ("Bild speichern/kopieren") und
   Herausziehen per Drag & Drop auf Bildern und Videos unterbinden.
   Delegiert am document, damit auch per fetch() nachgeladene
   Fragmente abgedeckt sind. Lange-Drücken auf iOS: siehe style.css
   (-webkit-touch-callout).
   ========================================================= */
['contextmenu', 'dragstart'].forEach(function(type){
  document.addEventListener(type, function(e){
    if(e.target.closest && e.target.closest('img, video, svg, picture')){
      e.preventDefault();
    }
  });
});

/* =========================================================
   Navigations-Zustand + Menü-Helfer
   ========================================================= */
let currentMode = null;
let currentSession = null;
let currentInterview = null;
let currentSub = null;
let currentTopic = null; // URL-Segment der aktiven Sprungmarke der .interview-nav-panel (siehe topicSlug)
let pendingTopicSlug = null; // von restoreFromHash gesetzt, von initInterview beim nächsten Laden abgeholt
let lastScrollTime = 0; // für die Hover-Verzögerung beim Aufklappen (siehe expandTurn)
window.addEventListener('scroll', function(){ lastScrollTime = Date.now(); }, { passive:true });

function clearActive(container){
  container.querySelectorAll('.nav-item, .title-cell').forEach(el => el.classList.remove('active'));
}

function showPage(id){
  document.querySelectorAll('.content .page').forEach(p => p.classList.remove('active'));
  var el = document.getElementById(id);
  if (el) el.classList.add('active');
}

function hideLevels23(){
  document.getElementById('level2-sessions').classList.add('hidden');
  document.getElementById('level2-interviews').classList.add('hidden');
  document.getElementById('level3-sub').classList.add('hidden');
}

/* =========================================================
   URL-Routing: aktuelle Auswahl landet als Hash in der Adresszeile,
   z.B. #Work/Handschrift/Exercise oder #Interview/Ivobrouwer,
   damit sich ein Link zu einer Unterseite kopieren/verschicken lässt.
   Segmente sind die echten Menü-Beschriftungen (Leerzeichen entfernt,
   erster Buchstabe groß) statt einer separat gepflegten Namensliste,
   bleiben so automatisch bei Umbenennungen aktuell. replaceState statt
   pushState: jeder Klick aktualisiert nur die URL, ohne die Browser-
   History mit einem Eintrag pro Menüklick vollzustopfen.
   ========================================================= */
function slugifyLabel(label){
  var noSpaces = (label || '').replace(/\s+/g, '');
  if(!noSpaces) return '';
  return noSpaces.charAt(0).toUpperCase() + noSpaces.slice(1).toLowerCase();
}

// URL-Segment einer Sprungmarke (.interview-nav-panel-Link). Interviews:
// Themen-Beschriftung nur aus Buchstaben/Ziffern (z.B. "Foundingdinamo"),
// damit Satzzeichen wie ? “ & nicht als %-Codes in geteilten Links
// landen. Reflection: die Fragen sind dafür zu lang — dort "Question3".
function topicSlug(link, index){
  if(currentMode === 'manifesto') return 'Question' + (index + 1);
  var clean = link.textContent.replace(/[^0-9A-Za-zÀ-ÿ]+/g, '');
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase() : '';
}
// Vergleich tolerant gegenüber älteren Links, deren Slug noch Satzzeichen
// enthielt (z.B. "Whatiscollaboration?").
function sameTopicSlug(a, b){
  var norm = function(x){ return x.replace(/[^0-9A-Za-zÀ-ÿ]+/g, '').toLowerCase(); };
  return norm(a) === norm(b);
}

function navLabel(selector){
  var el = document.querySelector(selector);
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

function updateHash(){
  var parts = [];
  if(currentMode === 'work'){
    parts.push(slugifyLabel(navLabel('#level1-items .nav-item[data-mode="work"]')));
    if(currentSession){
      parts.push(slugifyLabel(navLabel('.nav-item[data-session="' + currentSession + '"]')));
      if(currentSub){
        parts.push(slugifyLabel(navLabel('.nav-item[data-sub="' + currentSub + '"]')));
        if(currentSub === 'notes' && currentTopic){
          parts.push(currentTopic);
        }
      }
    }
  } else if(currentMode === 'interview'){
    parts.push(slugifyLabel(navLabel('#level1-items .nav-item[data-mode="interview"]')));
    if(currentInterview){
      parts.push(slugifyLabel(navLabel('.nav-item[data-interview="' + currentInterview + '"]')));
      if(currentTopic){
        parts.push(currentTopic);
      }
    }
  } else if(currentMode){
    parts.push(slugifyLabel(navLabel('#level1-items .nav-item[data-mode="' + currentMode + '"]')));
    if(currentMode === 'manifesto' && currentTopic){
      parts.push(currentTopic);
    }
  }
  var hash = parts.length ? '#' + parts.join('/') : '';
  if(location.hash !== hash){
    history.replaceState(null, '', hash || (location.pathname + location.search));
  }
}

// Findet zu einem Hash-Segment den passenden Menüpunkt (case-insensitiv,
// funktioniert auch bei von Hand getippten/veränderten Links) und
// liefert dessen data-*-Wert zurück.
function findByLabelSlug(items, slug){
  var target = slug.toLowerCase();
  for(var i = 0; i < items.length; i++){
    if(slugifyLabel(items[i].textContent.replace(/\s+/g, ' ').trim()).toLowerCase() === target){
      return items[i];
    }
  }
  return null;
}

function restoreFromHash(){
  var raw = location.hash.replace(/^#/, '');
  // Umlaute/Akzente landen in location.hash percent-encodiert, auch bei
  // direkt eingetippter URL — decodeURIComponent für den Abgleich mit
  // den unencodierten Menü-Beschriftungen.
  var segments = raw.split('/').filter(Boolean).map(function(seg){
    try { return decodeURIComponent(seg); } catch(e) { return seg; }
  });
  if(segments.length === 0){
    goHome();
    return;
  }
  var modeItems = Array.prototype.slice.call(document.querySelectorAll('#level1-items .nav-item[data-mode]'));
  // Fallback für ältere Links aus der Zeit, als die Menüpunkte noch
  // "Work Mode"/"Interview Mode"/… hießen (#Workmode/…, #Interviewmode/…).
  // Außerdem: Abgleich mit data-mode, damit Links auf inzwischen
  // umbenannte Menüpunkte weiter funktionieren ("About" → "Info").
  var modeItem = findByLabelSlug(modeItems, segments[0]) ||
                 findByLabelSlug(modeItems, segments[0].replace(/mode$/i, '')) ||
                 modeItems.filter(function(i){ return i.getAttribute('data-mode') === segments[0].toLowerCase(); })[0];
  if(!modeItem){
    goHome();
    return;
  }
  var mode = modeItem.getAttribute('data-mode');
  // Reflection: Sprungmarke (z.B. #Reflection/Question3) für initInterview()
  // merken, bevor selectMode() die Seite lädt.
  if(mode === 'manifesto') pendingTopicSlug = segments[1] || null;
  selectMode(mode);

  if(mode === 'work' && segments[1]){
    var sessionItems = Array.prototype.slice.call(document.querySelectorAll('#level2-sessions .nav-item[data-session]'));
    // Fallback für ältere Links von inzwischen umbenannten Sessions
    // ("Not Our Decision" → "No Say", "No Compromises" → "No Compromise").
    var renamedSessions = { notourdecision:'Nosay', nocompromises:'Nocompromise' };
    var sessionSlug = renamedSessions[segments[1].toLowerCase()] || segments[1];
    var sessionItem = findByLabelSlug(sessionItems, sessionSlug);
    if(sessionItem){
      selectSession(sessionItem.getAttribute('data-session'));
      if(segments[2]){
        var subItems = Array.prototype.slice.call(document.querySelectorAll('#level3-sub .nav-item[data-sub]'));
        var subItem = findByLabelSlug(subItems, segments[2]);
        if(subItem){
          // Feedback-Seiten: optionaler Redebeitrag als 4. Segment
          // (z.B. #Work/Pvp/Feedback/Turn17), siehe initInterview().
          if(subItem.getAttribute('data-sub') === 'notes') pendingTopicSlug = segments[3] || null;
          selectSub(subItem.getAttribute('data-sub'));
        }
      }
    }
  } else if(mode === 'interview' && segments[1]){
    var interviewItems = Array.prototype.slice.call(document.querySelectorAll('#level2-interviews .nav-item[data-interview]'));
    var interviewItem = findByLabelSlug(interviewItems, segments[1]);
    if(interviewItem){
      // Themen-Segment (Sprungmarke) erst hier merken, initInterview()
      // holt es sich ab, sobald die .interview-nav-panel-Links nach dem
      // Laden des Fragments existieren (siehe dort).
      pendingTopicSlug = segments[2] || null;
      selectInterview(interviewItem.getAttribute('data-interview'));
    }
  }
}

/* =========================================================
   Mode/Session/Sub-Navigation
   ========================================================= */
function goHome(){
  currentMode = null;
  currentSession = null;
  currentInterview = null;
  currentSub = null;
  clearActive(document.getElementById('level1-items'));
  document.getElementById('home-link').classList.add('active');
  hideLevels23();
  loadContent('content/home/home.html', initHome);
  updateModeToggle(null);
  closeMobileMenu();
  updateHash();
}

// Mobiles Level-1-Dropdown (siehe CSS .site-menu.mobile-open). Auf
// Desktop ist #mode-toggle per CSS ausgeblendet, bleibt dort folgenlos.
function toggleMobileMenu(){
  document.getElementById('site-menu').classList.toggle('mobile-open');
}

function closeMobileMenu(){
  document.getElementById('site-menu').classList.remove('mobile-open');
}

function updateModeToggle(mode){
  var label = document.getElementById('mode-toggle-label');
  var toggle = document.getElementById('mode-toggle');
  if(mode){
    label.textContent = navLabel('#level1-items .nav-item[data-mode="' + mode + '"]');
    toggle.classList.add('mode-active');
  } else {
    label.textContent = 'Menu';
    toggle.classList.remove('mode-active');
  }
}

function selectMode(mode){
  currentMode = mode;
  currentSession = null;
  currentInterview = null;
  currentSub = null;
  currentTopic = null;

  clearActive(document.getElementById('level1-items'));
  document.getElementById('home-link').classList.remove('active');
  document.querySelector('.nav-item[data-mode="' + mode + '"]').classList.add('active');
  updateModeToggle(mode);
  closeMobileMenu();

  hideLevels23();

  if(mode === 'work'){
    document.getElementById('level2-sessions').classList.remove('hidden');
    clearActive(document.getElementById('level2-sessions'));
    selectSession(1); // öffnet direkt die erste Session (Handschrift/Exercise)
  } else if(mode === 'interview'){
    document.getElementById('level2-interviews').classList.remove('hidden');
    clearActive(document.getElementById('level2-interviews'));
    selectInterview(1); // öffnet direkt das erste Interview (Ivo Brouwer)
  } else if(mode === 'manifesto'){
    loadContent('content/Manifesto/manifesto.html', initInterview);
  } else if(mode === 'about'){
    loadContent('content/about/about.html');
  }
  updateHash();
}

function selectSession(n){
  currentSession = n;
  clearActive(document.getElementById('level2-sessions'));
  document.querySelector('.nav-item[data-session="' + n + '"]').classList.add('active');

  document.getElementById('level3-sub').classList.remove('hidden');
  clearActive(document.getElementById('level3-sub'));
  selectSub('exercise'); // default sub-page
}

// Dateiname-Präfix je Reiter — "Exercise" groß, weil die Datei (z.B.
// Exercise1.html) auch so heißt und Dateinamen case-sensitiv sind.
var subFileMap = { exercise: 'Exercise', type: 'type', notes: 'notes' };

function selectSub(sub){
  currentSub = sub;
  currentTopic = null;
  clearActive(document.getElementById('level3-sub'));
  document.querySelector('.nav-item[data-sub="' + sub + '"]').classList.add('active');

  var fileBase = subFileMap[sub];
  if (currentSession && fileBase) {
    loadContent('content/sessions/session' + currentSession + '/' + fileBase + currentSession + '.html', initInterview);
  }
  updateHash();
}

// Hält --menu-height synchron mit der tatsächlichen Höhe des sticky
// Menüs (variiert je nach Seite: 1-3 sichtbare Ebenen). Sticky Elemente
// weiter unten lesen diese Variable als top-Offset.
var siteMenu = document.getElementById('site-menu');
if(siteMenu && 'ResizeObserver' in window){
  var menuObserver = new ResizeObserver(function(entries){
    var height = entries[0].contentRect.height;
    document.documentElement.style.setProperty('--menu-height', height + 'px');
  });
  menuObserver.observe(siteMenu);
}

/* =========================================================
   Content laden: fetch()t ein HTML-Fragment in #page-content, mit
   optionalem Callback für Nachbereitung (z.B. initInterview) — <script>-
   Tags in per innerHTML eingefügten Fragmenten laufen nicht automatisch.

   loadContentRequestId schützt gegen Race Conditions: schnelles Klicken
   zwischen Menüpunkten kann dazu führen, dass ein älterer fetch() erst
   NACH einem neueren zurückkommt. Nur die zum Antwortzeitpunkt aktuellste
   Anfrage darf #page-content noch schreiben.
   ========================================================= */
var loadContentRequestId = 0;
// Bereits geladene/vorgeladene Seiten (Pfad → Promise mit HTML), damit ein
// Wechsel nicht jedes Mal erneut aufs Netz warten muss.
var pageCache = {};
function fetchPage(path){
  if(!pageCache[path]){
    pageCache[path] = fetch(path).then(function(response){
      if(!response.ok) throw new Error("Content konnte nicht geladen werden: " + path);
      return response.text();
    });
    pageCache[path].catch(function(){ delete pageCache[path]; });
  }
  return pageCache[path];
}
function loadContent(path, callback){
  var requestId = ++loadContentRequestId;
  var pageContent = document.getElementById("page-content");
  // alter Inhalt blendet kurz aus, statt sichtbar umzuspringen, während
  // sich das Menü schon ändert
  pageContent.classList.add('is-loading');
  fetchPage(path)
    .then(html => {
      if (requestId !== loadContentRequestId) return; // inzwischen überholt
      pageContent.innerHTML = html;
      requestAnimationFrame(function(){ pageContent.classList.remove('is-loading'); });
      // Neue Seite beginnt immer oben, statt die Scroll-Position der
      // vorherigen Seite zu übernehmen.
      window.scrollTo(0, 0);
      if (typeof callback === "function") callback();
    })
    .catch(error => {
      if (requestId !== loadContentRequestId) return;
      console.error(error);
      pageContent.classList.remove('is-loading');
      pageContent.innerHTML =
        "<p>Inhalt konnte nicht geladen werden.</p>";
    });
}

function selectInterview(n){
  currentInterview = n;
  currentTopic = null;
  clearActive(document.getElementById('level2-interviews'));
  document.querySelector('.nav-item[data-interview="' + n + '"]').classList.add('active');
  loadContent('content/interviews/interview' + n + '.html', initInterview);
  updateHash();
}

/* =========================================================
   initHome() — Startseite: Schriftgrößen passend zur Spaltengröße.
   Links wird jeder Session-Name so groß wie möglich, ohne über seine
   Box hinauszugehen (auch mobil). Rechts wird
   per Binärsuche die größte Schrift gesucht, bei der der ganze Text noch
   in die Spalte passt. Bei Fenstergrößenänderung neu berechnet; mobil
   (einspaltig) gilt für den Text rechts die feste Größe aus style.css.
   ========================================================= */
var homeResizeBound = false;
function initHome(){
  if(!homeResizeBound){
    homeResizeBound = true;
    var t;
    window.addEventListener('resize', function(){ clearTimeout(t); t = setTimeout(fitHome, 100); });
  }
  fitHome();
  // Spaltengröße kann sich auch ohne Fenster-Resize noch ändern (z.B. wenn
  // --menu-height nachträglich gesetzt wird) — dann neu messen.
  if(window.ResizeObserver){
    var homeSessions = document.querySelector('.home-sessions');
    if(homeSessions) new ResizeObserver(function(){ fitHome(); }).observe(homeSessions);
  }
  // Session-Schriften laden erst bei Bedarf — nach dem Laden neu messen,
  // sonst wird mit der Ersatzschrift gerechnet.
  if(document.fonts && document.fonts.load){
    var loads = Array.prototype.map.call(document.querySelectorAll('.home-session'), function(s){
      return document.fonts.load('100px ' + getComputedStyle(s).fontFamily, s.textContent);
    });
    Promise.all(loads).then(fitHome, fitHome);
  }
}

function fitHome(){
  var layout = document.querySelector('.home-layout');
  if(!layout) return;
  var sessions = layout.querySelectorAll('.home-session');
  var text = layout.querySelector('.home-text');
  // Schriftgröße auf den Wrapper um alle Absätze (Einleitung + Aufzählung)
  var p = text && (text.querySelector('.home-text-inner') || text.querySelector('p'));
  // Jeder Session-Name so groß wie möglich: gemessen werden per Canvas
  // die tatsächlich sichtbaren Buchstabenumrisse (nicht die Zeilenhöhe —
  // die Session-Schriften haben teils riesige Ober-/Unterlängen-Reserven).
  // Schrift skaliert linear, also einmal bei 100px messen, auf den
  // kleineren Faktor (Breite/Höhe) hochrechnen und den Namen dann so
  // positionieren, dass seine Umrisse links bündig und vertikal mittig
  // in der Box sitzen. Gilt auch mobil.
  var ctx = fitHome.ctx || (fitHome.ctx = document.createElement('canvas').getContext('2d'));
  sessions.forEach(function(s){
    var label = s.querySelector('span');
    var cs = getComputedStyle(s);
    var txt = label.textContent;
    if(cs.textTransform === 'uppercase') txt = txt.toUpperCase();
    ctx.font = '100px ' + cs.fontFamily;
    var m = ctx.measureText(txt);
    var inkL = m.actualBoundingBoxLeft, inkW = inkL + m.actualBoundingBoxRight;
    var inkA = m.actualBoundingBoxAscent, inkH = inkA + m.actualBoundingBoxDescent;
    var padL = parseFloat(cs.paddingLeft), padT = parseFloat(cs.paddingTop);
    var availW = s.clientWidth - padL - parseFloat(cs.paddingRight);
    var availH = s.clientHeight - padT - parseFloat(cs.paddingBottom);
    if(!(inkW > 0 && inkH > 0)) return;
    // Standardmäßig 15px kleiner als die größtmögliche Größe, einzelne
    // Namen per data-shrink (home.html) abweichend (Wunsch von Mira).
    var shrink = s.dataset.shrink ? parseFloat(s.dataset.shrink) : 15;
    var size = Math.max(1, 100 * Math.min(availW / inkW, availH / inkH) - shrink);
    var k = size / 100;
    s.style.fontSize = size + 'px';
    // Grundlinie direkt im gerenderten Span messen: ein leerer
    // inline-block sitzt mit seiner Unterkante genau auf der Grundlinie.
    var mark = document.createElement('i');
    mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    label.appendChild(mark);
    var baseline = mark.offsetTop;
    label.removeChild(mark);
    label.style.left = (padL + inkL * k) + 'px';
    label.style.top = (padT + (availH - inkH * k) / 2 + inkA * k - baseline) + 'px';
  });

  if(window.matchMedia('(max-width: 760px)').matches){
    if(p) p.style.fontSize = '';
    return;
  }

  if(p){
    var csT = getComputedStyle(text);
    var availH = text.clientHeight - parseFloat(csT.paddingTop) - parseFloat(csT.paddingBottom);
    var lo = 10, hi = 200;
    for(var i = 0; i < 20; i++){
      var mid = (lo + hi) / 2;
      p.style.fontSize = mid + 'px';
      if(p.offsetHeight <= availH) lo = mid; else hi = mid;
    }
    p.style.fontSize = lo + 'px';
  }
}

/* =========================================================
   preloadPopupImages() — lädt die Popup-Bilder (data-img) der gerade
   geöffneten Seite im Leerlauf vor, damit beim ersten Hover nicht erst
   ein graues Rechteck erscheint, während das Bild noch lädt. Nur auf
   Geräten mit Maus (auf dem Handy gibt es keine Popups). Bereits
   vorgeladene Bilder werden gemerkt und nicht doppelt angefragt.
   ========================================================= */
var preloadedPopupImgs = {};
function preloadPopupImages(){
  if(!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  var root = document.getElementById('page-content') || document;
  var ids = {};
  Array.prototype.forEach.call(root.querySelectorAll('[data-img]'), function(el){
    ids[el.getAttribute('data-img')] = true;
  });
  (window.requestIdleCallback || function(fn){ setTimeout(fn, 300); })(function(){
    Object.keys(ids).forEach(function(id){
      var def = document.getElementById('def-' + id);
      var src = def && def.getAttribute('data-src');
      if(!src || preloadedPopupImgs[src]) return;
      preloadedPopupImgs[src] = true;
      new Image().src = src;
    });
  });
}

/* =========================================================
   initInterview() — nach jedem Laden eines Interview-/Manifesto-/Notes-
   Fragments aufgerufen. Sucht sich sein .interview-grid selbst, macht
   bei Seiten ohne Grid nichts (harmlos aufrufbar).
   ========================================================= */
function initInterview(){
  var typeLayout = document.querySelector('.type-layout');
  if(typeLayout){ initTypeTool(typeLayout); }

  preloadPopupImages();

  var grid = document.querySelector('.interview-grid');
  if(!grid) return;

  // Feedback-Seiten: Die Highlights (aus ==…== im Transkript, siehe
  // scripts/build-interview-turns.js) stehen nicht mehr in den äußeren
  // Spalten neben dem Gesagten, sondern untereinander in einer festen
  // Spalte ("Notes", 1/3 Breite, wie die Manifesto-Spalte der
  // Reflection-Seite). Umbau beim Laden statt im HTML, damit Transkript
  // und Generator-Skript unverändert bleiben. Klick auf eine Note springt
  // zur Stelle im Gespräch und hebt sie kurz hervor.
  if(grid.classList.contains('cols-4-notes')){
    grid.classList.remove('cols-4-notes');
    grid.classList.add('cols-notes');
    // leere äußere Kopfzeilen + Spaltenlinien der alten 4er-Aufteilung weg
    var gridHeaders = grid.querySelectorAll(':scope > .content-header');
    gridHeaders[0].remove();
    gridHeaders[gridHeaders.length - 1].remove();
    grid.querySelectorAll('.col-divider').forEach(function(d){ d.remove(); });

    var panel = document.createElement('aside');
    panel.className = 'notes-panel';
    panel.innerHTML = '<div class="content-header">Notes</div><div class="notes-list"></div>';
    var list = panel.querySelector('.notes-list');
    grid.querySelectorAll('.interview-highlight').forEach(function(h, i){
      // Quelle = der Redebeitrag direkt davor (Generator setzt das
      // Highlight unmittelbar hinter seinen Original-Turn)
      var source = h.previousElementSibling;
      while(source && (!source.classList.contains('interview-turn') || source.classList.contains('interview-highlight'))){
        source = source.previousElementSibling;
      }
      var item = document.createElement('a');
      item.className = 'note-item';
      item.href = source ? '#' + source.id : '#';
      item.innerHTML = h.querySelector('.turn-text').innerHTML;
      if(source){
        // alte Direktlinks auf die Highlight-ID landen beim Original
        source.setAttribute('data-note-ids', ((source.getAttribute('data-note-ids') || '') + ' ' + h.id).trim());
        item.addEventListener('click', function(e){
          e.preventDefault();
          expandTurn(source);
          source.scrollIntoView({behavior:'smooth', block:'start'});
          source.classList.add('visible');
          source.classList.remove('linked');
          void source.offsetWidth; // Animation bei erneutem Klick neu starten
          source.classList.add('linked');
          setTimeout(function(){ source.classList.remove('linked'); }, 2600);
          currentTopic = 'Turn' + source.id.replace('turn-', '');
          updateHash();
        });
      }
      list.appendChild(item);
      h.remove();
    });
    // vor dem Gespräch einfügen: am Desktop ist die Spalte fix positioniert
    // (Reihenfolge egal), auf dem Handy stehen die Notes so zuerst
    grid.parentNode.insertBefore(panel, grid);

    // Spalten neu durchzählen: Phuong 2→1, Mira 3→2, Randnotizen über beide
    grid.querySelectorAll('.interview-turn[data-col]').forEach(function(t){
      var c = t.getAttribute('data-col');
      t.setAttribute('data-col', c.indexOf('/') !== -1 ? '1 / 3' : String(parseInt(c, 10) - 1));
    });
  }

  // Interviews + Reflection: Themen der Navigation (.interview-nav-panel)
  // zusätzlich als Trenner im Gespräch: über alle Spalten, direkt vor dem Redebeitrag, auf den
  // der Navigationspunkt springt. Per JS statt im HTML, weil die Turns
  // der Interviews von scripts/build-interview-turns.js neu erzeugt werden.
  // Als .interview-turn.interview-note, damit Zeilenzählung, Mobil-Layout
  // und "keine Interaktion" automatisch greifen.
  if((currentMode === 'interview' || currentMode === 'manifesto') && !grid.querySelector('.topic-divider')){
    var colCount = grid.querySelectorAll(':scope > .content-header').length;
    document.querySelectorAll('.interview-nav-panel a[href^="#turn-"]').forEach(function(link){
      var target = document.getElementById(link.getAttribute('href').slice(1));
      if(!target || target.parentNode !== grid) return;
      var div = document.createElement('div');
      div.className = 'interview-turn interview-note topic-divider';
      div.setAttribute('data-col', '1 / ' + (colCount + 1));
      div.innerHTML = '<div class="text-wrap"><div class="turn-text"><p></p></div></div>';
      div.querySelector('p').textContent = link.textContent;
      grid.insertBefore(div, target);
    });
  }

  var turns = Array.prototype.slice.call(grid.querySelectorAll('.interview-turn'));
  var headers = Array.prototype.slice.call(grid.querySelectorAll('.content-header'));

  // Interview-, Feedback- und Reflection-Seite: Gespräch untereinander in
  // einer Spalte (.stacked,
  // siehe style.css) statt im Spalten-Grid. Beiträge der Gäste (alle
  // Spalten außer Phuong/Mira) bekommen .is-guest, die von Phuong/Mira
  // .is-host. Lange Beiträge sind auf 10 Zeilen gekürzt (Verlauf am Ende) und
  // klappen per Klick auf/zu statt beim Hover.
  // Gilt auch für die Feedback-Seiten (.cols-notes) und das Gespräch auf
  // der Reflection-Seite (.manifesto-left) — dort gibt es nur Phuong und
  // Mira, also keine eingerückten Beiträge.
  var stacked = !!grid.closest('.interview-layout') ||
                grid.classList.contains('cols-notes') ||
                !!grid.closest('.manifesto-left');
  if(stacked){
    grid.classList.add('stacked');
    var hostCols = [];
    // Reflection- und Feedback-Seiten: dort sprechen nur Mira und Phuong —
    // Phuong wird wie ein Gast eingerückt, damit sich die beiden Stimmen
    // abheben.
    var onlyHosts = !!grid.closest('.manifesto-left') || grid.classList.contains('cols-notes');
    var hostPattern = onlyHosts ? /^Mira$/ : /^(Phuong|Mira)$/;
    headers.forEach(function(h, i){
      if(hostPattern.test(h.textContent.trim())) hostCols.push(String(i + 1));
    });
    turns.forEach(function(t){
      var c = t.getAttribute('data-col');
      if(!c || c.indexOf('/') !== -1) return;
      t.classList.add(hostCols.indexOf(c) === -1 ? 'is-guest' : 'is-host');
    });
    // Magazin-Layout (style.css): Kürzel in einer eigenen Spalte links
    // (.turn-label). Phuong/Mira: ein Buchstabe (P, M); Gäste: Initialen
    // ihres vollen Namens aus dem Menü (Ivo Brouwer → IB), sonst der
    // Anfangsbuchstabe (Elias → E).
    var activeItem = document.querySelector('.nav-item[data-interview].active');
    var fullName = activeItem ? activeItem.textContent.trim() : '';
    turns.forEach(function(t){
      var n = t.querySelector('.turn-name');
      if(!n) return;
      var name = n.textContent.trim();
      var short = name[0];
      if(t.classList.contains('is-guest') && fullName.indexOf(name) === 0){
        var parts = fullName.split(/\s+/);
        if(parts.length > 1) short = parts.map(function(w){ return w[0]; }).join('');
      }
      var label = document.createElement('span');
      label.className = 'turn-label';
      label.textContent = short.toUpperCase();
      label.title = name;
      t.insertBefore(label, t.firstChild);
    });
    // Texte sind englisch — für korrekte Silbentrennung im Blocksatz
    grid.setAttribute('lang', 'en');
  }
  var cursorFig = document.getElementById('cursorFigure');
  var cursorFrame = document.getElementById('cursorFrame');
  var cursorCap = document.getElementById('cursorCap');
  var hasHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var currentImg = null;

  // Kopfzeile fix in Zeile 1, jede Aussage bekommt ihre eigene Zeile
  // darunter + ihre Spalte aus data-col — ohne das packt CSS-Grid
  // Aussagen verschiedener Personen in dieselbe Zeile, sobald deren
  // Spalte frei ist ("gleichzeitig sprechen"-Optik).
  // .interview-highlight (Notes-Seiten) ist kein eigener Redebeitrag,
  // sondern ein Zitat NEBEN dem vorherigen — bekommt daher dessen Zeile.
  headers.forEach(function(h, i){ h.style.gridColumn = i + 1; });
  var row = 1;
  turns.forEach(function(turn){
    turn.style.gridColumn = turn.getAttribute('data-col');
    if(!turn.classList.contains('interview-highlight')){
      row++;
    }
    turn.style.gridRow = row;
  });

  // .interview-highlight braucht eine feste Pixelbreite statt %-Wert:
  // Chromium löst width:calc(100% - …) für Spalte 1 und 4 unterschiedlich
  // auf. Hier die gerenderte 20%-Spaltenbreite messen und als px setzen.
  if(grid.classList.contains('cols-4-notes')){
    var syncHighlightWidth = function(){
      var gapPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--menu-gap')) || 2;
      var colWidth = (grid.getBoundingClientRect().width - 3 * gapPx) * 0.2;
      grid.style.setProperty('--highlight-col-width', colWidth + 'px');
    };

    // Highlights sind absolut positioniert und dürfen länger sein als ihre
    // Zeile — ein langes Zitat würde sonst in das nächste derselben Spalte
    // hineinragen. Dann endet es 2px vor dem nächsten (schwarze Linie
    // dazwischen), ein Verlauf zeigt an, dass es weitergeht, und beim Hover
    // klappt es auf seine volle Höhe auf (.clipped in style.css).
    // Bei jeder Größenänderung des Grids neu berechnet — auch wenn ein
    // Redebeitrag auf-/zuklappt und sich dadurch die Zeilen verschieben.
    var layoutHighlights = function(){
      var mobile = window.matchMedia('(max-width: 760px)').matches;
      var gapPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--menu-gap')) || 2;
      [1, 4].forEach(function(col){
        var hs = Array.prototype.slice.call(grid.querySelectorAll('.interview-highlight[data-col="' + col + '"]'));
        // Solange eines aufgeklappt (gehovert) ist, nichts umbauen.
        if(hs.some(function(h){ return h.matches(':hover'); })) return;
        hs.forEach(function(h){
          h.style.maxHeight = '';
          h.style.top = '';
          h.classList.remove('clipped');
        });
        if(mobile) return;
        // DOM-Reihenfolge = Gesprächsreihenfolge; natürliche Lage = Anfang
        // der Zeile des Quell-Redebeitrags.
        var boxes = hs.map(function(h){
          var cs = getComputedStyle(h);
          var padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
          var lh = parseFloat(getComputedStyle(h.querySelector('.turn-text')).lineHeight) || 28;
          return {
            el:h,
            natural:h.getBoundingClientRect().top,
            full:h.scrollHeight,
            padY:padY,
            // so viel bleibt mindestens sichtbar, bevor das nächste beginnt
            minVisible:Math.min(h.scrollHeight, lh * 4 + padY)
          };
        });
        // Platzieren: jedes Zitat startet auf seiner Zeile, rutscht aber
        // nach unten, falls das vorherige sonst nicht mindestens
        // minVisible zeigen könnte (v.a. mehrere Zitate aus demselben
        // Redebeitrag, die sonst exakt übereinander lägen).
        var prev = null;
        boxes.forEach(function(b){
          b.placed = prev ? Math.max(b.natural, prev.placed + prev.minVisible + gapPx) : b.natural;
          if(b.placed !== b.natural) b.el.style.top = (b.placed - b.natural) + 'px';
          prev = b;
        });
        // Zuschneiden: endet 2px vor dem nächsten (schwarze Linie
        // dazwischen), Verlauf + Hover-Aufklappen über .clipped.
        boxes.forEach(function(b, i){
          var next = boxes[i + 1];
          if(!next) return;
          var limit = next.placed - b.placed - gapPx;
          if(b.full > limit){
            // box-sizing:border-box (global) — max-height, scrollHeight und
            // limit messen alle inkl. Innenpolster.
            b.el.style.maxHeight = limit + 'px';
            b.el.style.setProperty('--full-height', b.full + 'px');
            b.el.classList.add('clipped');
          }
        });
      });
    };
    var syncHighlights = function(){ syncHighlightWidth(); layoutHighlights(); };
    syncHighlights();
    if('ResizeObserver' in window){
      new ResizeObserver(syncHighlights).observe(grid);
    } else {
      window.addEventListener('resize', syncHighlights);
    }
  }

  // .col-divider über Kopfzeile + alle Redebeiträge spannen. CSS
  // "grid-row:1/-1" funktioniert hier nicht, da die Zeilen implizit
  // entstehen (kein grid-template-rows).
  // Feedback-Seiten: die beiden äußeren Highlight-Spalten bekommen eine
  // durchgehende schwarze Fläche (weißer Text auf Schwarz, wie die rechte
  // Spalte der Reflection-Seite). Vor den Redebeiträgen eingefügt, damit
  // die absolut positionierten Highlights in DOM-Reihenfolge darüber liegen.
  if(grid.classList.contains('cols-4-notes') && !grid.querySelector('.col-fill')){
    var firstTurn = grid.querySelector('.col-divider, .interview-turn');
    [1, 4].forEach(function(col){
      var fill = document.createElement('div');
      fill.className = 'col-fill';
      fill.setAttribute('aria-hidden', 'true');
      fill.style.gridColumn = col;
      grid.insertBefore(fill, firstTurn);
    });
  }

  // Bis zur letzten belegten Zeile (row, oben gezählt) — nicht turns.length,
  // denn Highlights teilen sich die Zeile ihres Redebeitrags; jede
  // überzählige leere Zeile verlängerte die Seite sonst um einen Zeilenabstand.
  Array.prototype.slice.call(grid.querySelectorAll('.col-divider, .col-fill')).forEach(function(div){
    div.style.gridRow = '1 / ' + (row + 1);
  });

  function cloneInto(container, imgId){
    var def = document.getElementById('def-' + imgId);
    if(!def) return;
    container.innerHTML = '';
    var clone = def.cloneNode(true);
    clone.removeAttribute('id');
    // Popup-Bilder liegen in index.html nur mit data-src (sonst lädt der
    // Browser alle ~44 MB schon beim ersten Seitenaufruf) — erst hier laden.
    if(clone.dataset && clone.dataset.src) clone.src = clone.dataset.src;
    container.appendChild(clone);
    // Optionaler Bild-Credit (data-credit an der Bild-Definition in
    // index.html), klein in Weiß unten links über dem Bild.
    var credit = def.getAttribute('data-credit');
    if(credit){
      var c = document.createElement('div');
      c.className = 'frame-credit';
      c.textContent = credit;
      container.appendChild(c);
    }
  }

  // Erst ab ca. 5 Zeilen wird gekürzt; kurze Antworten bleiben immer voll sichtbar.
  turns.forEach(function(turn){
    var text = turn.querySelector('.turn-text');
    requestAnimationFrame(function(){
      var lh = parseFloat(getComputedStyle(text).lineHeight) || 22;
      var lines = text.scrollHeight / lh;
      if(lines > (stacked ? 10.3 : 5.3)){
        text.classList.add('truncatable');
      } else {
        text.classList.add('fits');
      }
    });
  });

  // Gekürzte Redebeiträge klappen im Seitenfluss auf (statt als Overlay):
  // alles darunter rutscht nach unten und beim Zuklappen wieder hoch.
  // max-height wird auf die beim Öffnen gemessene echte Texthöhe gesetzt,
  // damit die CSS-Transition exakt bis zum Textende läuft.
  function expandTurn(turn){
    var text = turn.querySelector('.turn-text.truncatable');
    if(!text) return;
    text.style.maxHeight = text.scrollHeight + 'px';
    turn.classList.add('expanded');
  }
  // Beim Hover erst aufklappen, wenn die Maus kurz auf dem Beitrag ruht
  // und gerade nicht gescrollt wird — sonst klappt beim Mausrad-Scrollen
  // jeder lange Beitrag auf, der unter dem stillstehenden Zeiger
  // vorbeigleitet, und das Layout springt beim normalen Lesen hin und her.
  var HOVER_EXPAND_DELAY = 400;
  function scheduleExpand(turn){
    clearTimeout(turn._expandTimer);
    turn._expandTimer = setTimeout(function(){
      var sinceScroll = Date.now() - lastScrollTime;
      if(sinceScroll < HOVER_EXPAND_DELAY){
        scheduleExpand(turn);
      } else if(turn.matches(':hover')){
        expandTurn(turn);
      }
    }, HOVER_EXPAND_DELAY);
  }
  // Hat man innerhalb eines aufgeklappten Beitrags nach unten gescrollt,
  // liegt sein Anfang oberhalb des sichtbaren Bereichs. Würde er dann
  // animiert zuklappen, zöge alles Folgende unter dem Mauszeiger nach oben
  // weg und man wäre irgendwo im Interview. In dem Fall sofort zuklappen
  // und die Scrollposition um genau die verlorene Höhe korrigieren — der
  // Text unter dem Zeiger bleibt so exakt an seiner Stelle.
  function collapseTurn(turn){
    clearTimeout(turn._expandTimer);
    turn.classList.remove('expanded');
    var text = turn.querySelector('.turn-text.truncatable');
    if(!text || !text.style.maxHeight) return;
    var stickyTop = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--menu-height')) || 0) +
                    (headers[0] ? headers[0].offsetHeight : 0);
    if(turn.getBoundingClientRect().top < stickyTop){
      var before = text.offsetHeight;
      text.style.transition = 'none';
      text.style.maxHeight = '';
      var lost = before - text.offsetHeight;
      window.scrollBy(0, -lost);
      void text.offsetHeight;
      text.style.transition = '';
    } else {
      text.style.maxHeight = '';
    }
  }

  function positionCursorFigure(x, y){
    var margin = 20, w = cursorFig.offsetWidth || 220, h = cursorFig.offsetHeight || 180;
    var left = x + 26, top = y - h - 22;
    if(left + w > window.innerWidth - margin) left = x - w - 26;
    if(top < margin) top = y + 22;
    cursorFig.style.transform = 'translate(' + left + 'px,' + top + 'px)';
  }

  function showCursorImage(turn, x, y){
    var imgId = turn.getAttribute('data-img');
    if(!imgId) return;
    if(imgId !== currentImg){
      cloneInto(cursorFrame, imgId);
      currentImg = imgId;
      // Rahmen ist standardmäßig 4:3.1 (passt zu den Vektor-Diagrammen).
      // Ein Foto mit eigenem Seitenverhältnis (data-aspect am def-
      // Element) bekommt stattdessen genau dessen Verhältnis.
      var def = document.getElementById('def-' + imgId);
      var aspect = def && def.getAttribute('data-aspect');
      cursorFrame.style.aspectRatio = aspect || '';
    }
    var title = turn.getAttribute('data-title') || '';
    var caption = turn.getAttribute('data-caption') || '';
    // Ohne Titel/Caption keine leere weiße Box unter dem Bild stehen lassen.
    if(title || caption){
      cursorCap.innerHTML = '<b>' + title + '</b>' + caption;
      cursorCap.style.display = '';
    } else {
      cursorCap.innerHTML = '';
      cursorCap.style.display = 'none';
    }
    cursorFig.classList.add('visible');
    positionCursorFigure(x, y);
  }

  turns.forEach(function(turn){
    var col = turn.getAttribute('data-col');
    if(hasHover){
      turn.addEventListener('mouseenter', function(e){
        if(!stacked) scheduleExpand(turn);
        showCursorImage(turn, e.clientX, e.clientY);
        headers.forEach(function(h, i){ h.classList.toggle('focused', String(i+1) === col); });
      });
      turn.addEventListener('mousemove', function(e){ positionCursorFigure(e.clientX, e.clientY); });
      // Gestapelt: gekürzte Beiträge per Klick auf-/zuklappen (Links im
      // Text bleiben normal klickbar).
      if(stacked){
        turn.addEventListener('click', function(e){
          if(e.target.closest('a')) return;
          if(!turn.querySelector('.turn-text.truncatable')) return;
          if(turn.classList.contains('expanded')) collapseTurn(turn);
          else expandTurn(turn);
        });
      }
      turn.addEventListener('mouseleave', function(){
        if(!stacked) collapseTurn(turn);
        cursorFig.classList.remove('visible');
        currentImg = null;
        headers.forEach(function(h){ h.classList.remove('focused'); });
      });
    } else {
      turn.addEventListener('click', function(){
        var was = turn.classList.contains('active');
        turns.forEach(function(t){
          if(t.classList.contains('active')) collapseTurn(t);
          t.classList.remove('active');
        });
        headers.forEach(function(h){ h.classList.remove('focused'); });
        if(!was){
          turn.classList.add('active');
          expandTurn(turn);
          headers.forEach(function(h, i){ h.classList.toggle('focused', String(i+1) === col); });
          showCursorImage(turn, window.innerWidth/2, 90);
        }
      });
    }
  });

  // Reflection-Seite: Gespräch als Akkordeon. Die 10 Fragen (Themen-
  // Trenner) werden zu Zeilen mit Nummer "(01)" und Pfeil; ein Klick
  // klappt die Redebeiträge bis zur nächsten Frage darunter auf/zu. Die
  // Navigationsleiste entfällt (wird nach dem Auslesen entfernt).
  // Interviews auf dem Handy: gleiches Akkordeon — statt Abschnittsliste
  // oben und darunter dem ganzen Gespräch klappt jeder Abschnitt (aus der
  // Navigation) seine Beiträge selbst auf. Am Desktop unverändert.
  var accInterview = currentMode === 'interview' && !!grid.closest('.interview-layout') &&
                     window.matchMedia('(max-width: 760px)').matches;
  if((currentMode === 'manifesto' || accInterview) && !grid.classList.contains('reflection-accordion')){
    grid.classList.add('reflection-accordion');
    var accNavLinks = Array.prototype.slice.call(document.querySelectorAll('.interview-nav-panel a'));
    var accSlug = function(i){
      return accInterview ? (accNavLinks[i] ? topicSlug(accNavLinks[i], i) : null) : 'Question' + (i + 1);
    };
    var arrowSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5 L19 19 M19 5 L19 19 L5 19" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    var qRows = Array.prototype.slice.call(grid.querySelectorAll(':scope > .topic-divider'));
    var qIndex = -1;
    Array.prototype.slice.call(grid.children).forEach(function(el){
      if(el.classList.contains('topic-divider')){ qIndex = qRows.indexOf(el); return; }
      if(qIndex >= 0 && el.classList.contains('interview-turn')) el.setAttribute('data-q', qIndex);
    });
    var setOpen = function(i, open){
      var row = qRows[i];
      row.classList.toggle('q-open', open);
      row.setAttribute('aria-expanded', open ? 'true' : 'false');
      grid.querySelectorAll('.interview-turn[data-q="' + i + '"]').forEach(function(t){ t.classList.toggle('q-open', open); });
    };
    qRows.forEach(function(row, i){
      var title = row.querySelector('p').textContent;
      row.innerHTML = '<div class="text-wrap"><div class="turn-text"><span class="refl-num">(' + (i < 9 ? '0' : '') + (i + 1) + ')</span><p></p></div></div><span class="refl-arrow">' + arrowSvg + '</span>';
      row.querySelector('p').textContent = title;
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      setOpen(i, false);
      var toggle = function(){
        var open = !row.classList.contains('q-open');
        setOpen(i, open);
        currentTopic = open ? accSlug(i) : null;
        updateHash();
      };
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', function(e){
        if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); }
      });
    });
    // Direktlinks: #Reflection/Question3 öffnet die Frage, #Reflection/Turn37
    // öffnet die Frage mit diesem Beitrag (Hervorheben übernimmt der
    // allgemeine Turn-Direktlink weiter unten).
    var qMatch = pendingTopicSlug && /^question(\d+)$/i.exec(pendingTopicSlug);
    if(qMatch && qRows[qMatch[1] - 1]){
      pendingTopicSlug = null;
      var qi = qMatch[1] - 1;
      setOpen(qi, true);
      currentTopic = 'Question' + (qi + 1);
      updateHash();
      requestAnimationFrame(function(){ qRows[qi].scrollIntoView({behavior:'auto', block:'start'}); });
    }
    var tMatch = pendingTopicSlug && /^turn-?(\d+)$/i.exec(pendingTopicSlug);
    if(tMatch){
      var tEl = document.getElementById('turn-' + tMatch[1]);
      if(tEl && tEl.hasAttribute('data-q')) setOpen(+tEl.getAttribute('data-q'), true);
    }
    // Interview-Direktlink auf ein Thema (#Interview/…/Anadviceforus):
    // Abschnitt öffnen; Hinspringen übernimmt der Code weiter unten.
    if(accInterview && pendingTopicSlug){
      accNavLinks.forEach(function(link, i){
        if(qRows[i] && sameTopicSlug(topicSlug(link, i), pendingTopicSlug)) setOpen(i, true);
      });
    }
    if(!accInterview){
      var oldNav = document.getElementById('interview-nav');
      if(oldNav) oldNav.remove();
    }
  }

  // .interview-nav liegt außerhalb von .interview-grid (fixiert unten
  // links), daher bewusst document-weit statt auf grid beschränkt.
  var interviewNav = document.getElementById('interview-nav');
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.interview-nav-panel a'));

  function jumpToNavLink(link, behavior){
    var target = document.getElementById(link.getAttribute('href').slice(1));
    if(!target) return;
    // Einen Redebeitrag früher anspringen, damit der Anfang des
    // Sprungziels nicht direkt an der oberen Kante klebt.
    var prev = target.previousElementSibling;
    while(prev && !prev.classList.contains('interview-turn')) prev = prev.previousElementSibling;
    (prev || target).scrollIntoView({behavior: behavior, block:'start'});
  }

  navLinks.forEach(function(link, i){
    link.addEventListener('click', function(e){
      e.preventDefault();
      jumpToNavLink(link, 'smooth');
      if(interviewNav) interviewNav.classList.remove('open');
      // Sprungmarke landet in der URL (Interview: 3. Segment, Reflection:
      // 2. Segment, siehe updateHash) — damit lässt sich direkt zu dieser
      // Stelle verlinken.
      if(currentMode === 'interview' || currentMode === 'manifesto'){
        currentTopic = topicSlug(link, i);
        updateHash();
      }
    });
  });

  // Dauerhaft markierte Stellen (<mark class="hl"> im HTML): Klick auf eine
  // Markierung lässt allen übrigen Text unsichtbar werden (.hl-only) — die
  // Markierungen bleiben an ihrem Platz, dazwischen entsteht Weißraum;
  // erneuter Klick zeigt wieder alles.
  if(grid.querySelector('mark.hl') && !grid._hlBound){
    grid._hlBound = true;
    grid.addEventListener('click', function(e){
      var m = e.target.closest('mark.hl');
      if(!m || e.target.closest('a')) return;
      e.stopPropagation();
      // Layout bleibt gleich — kein Scrollen, damit nichts verrutscht
      grid.classList.toggle('hl-only');
    }, true);
  }

  // Interview-Seiten: statt der Navigationsleiste unten eine dritte Spalte
  // rechts mit allen Abschnittsüberschriften ("(01)" + Titel); Klick
  // springt zur Textstelle (leitet an den bestehenden Navigationslink
  // weiter, inkl. Sprungmarke in der URL). Die Leiste selbst ist per CSS
  // ausgeblendet.
  var interviewLayout = grid.closest('.interview-layout');
  if(currentMode === 'interview' && interviewLayout && navLinks.length && !interviewLayout.querySelector('.interview-toc') &&
     !grid.classList.contains('reflection-accordion')){
    var toc = document.createElement('aside');
    toc.className = 'interview-toc';
    navLinks.forEach(function(link, i){
      var item = document.createElement('a');
      item.className = 'interview-toc-item';
      item.href = link.getAttribute('href');
      item.innerHTML = '<span class="toc-num">(' + (i < 9 ? '0' : '') + (i + 1) + ')</span><span class="toc-title"></span>';
      item.querySelector('.toc-title').textContent = link.textContent;
      item.addEventListener('click', function(e){
        e.preventDefault();
        link.click();
      });
      toc.appendChild(item);
    });
    var sidebarEl = interviewLayout.querySelector('.interview-sidebar');
    interviewLayout.insertBefore(toc, sidebarEl ? sidebarEl.nextSibling : interviewLayout.firstChild);

    // Beim Scrollen den aktuellen Abschnitt in der Spalte rechts pink
    // hervorheben (.is-current): der letzte Abschnitt, dessen Überschrift
    // die Bildschirmmitte schon erreicht hat.
    var tocItems = Array.prototype.slice.call(toc.querySelectorAll('.interview-toc-item'));
    var sectionStarts = navLinks.map(function(link){
      var target = document.getElementById(link.getAttribute('href').slice(1));
      if(!target) return null;
      var prev = target.previousElementSibling;
      return (prev && prev.classList.contains('topic-divider')) ? prev : target;
    });
    var tocTicking = false;
    var updateCurrent = function(){
      tocTicking = false;
      if(!document.body.contains(toc)){
        window.removeEventListener('scroll', onTocScroll);
        return;
      }
      // Wechsel, sobald die Überschrift beim Scrollen etwas unterhalb der
      // Bildschirmmitte ankommt (65 % der Höhe) — also schon während man
      // über sie scrollt, nicht erst danach
      var line = window.innerHeight * 0.65;
      // Der erste Abschnitt ist beim Öffnen ohnehin zu sehen — hervorgehoben
      // wird erst ab dem zweiten (current bleibt sonst -1, nichts ist pink).
      var current = -1;
      sectionStarts.forEach(function(el, i){
        if(i > 0 && el && el.getBoundingClientRect().top <= line) current = i;
      });
      tocItems.forEach(function(item, i){ item.classList.toggle('is-current', i === current); });
      // Spalte rechts scrollt mit: der aktuelle Abschnitt rückt ins obere
      // Drittel der Spalte (nur wenn er wechselt, sanft)
      if(current !== lastCurrent){
        lastCurrent = current;
        var it = tocItems[Math.max(current, 0)];
        if(it && toc.scrollHeight > toc.clientHeight){
          toc.scrollTo({ top: Math.max(0, it.offsetTop - toc.clientHeight * 0.3), behavior: 'smooth' });
        }
      }
    };
    var lastCurrent = -1;
    var onTocScroll = function(){
      if(!tocTicking){ tocTicking = true; requestAnimationFrame(updateCurrent); }
    };
    window.addEventListener('scroll', onTocScroll, { passive:true });
    requestAnimationFrame(updateCurrent);
  }

  // Deep Link auf ein Thema (z.B. #Interview/Ivobrouwer/Foundingdinamo
  // oder #Reflection/Question3):
  // restoreFromHash() hinterlässt den Sprungmarken-Slug hier, sobald die
  // .interview-nav-panel-Links (gerade oben verdrahtet) existieren.
  // Direktlink auf einen einzelnen Redebeitrag (z.B. von der Startseite):
  // #Interview/Ivobrouwer/Turn27, #Reflection/Turn37, #Work/Pvp/Feedback/Turn17.
  // Springt hin, klappt ihn auf und hebt ihn kurz hervor, damit man sieht,
  // welche Stelle gemeint ist.
  var turnLinkMatch = pendingTopicSlug && /^turn-?(\d+)$/i.exec(pendingTopicSlug);
  if(turnLinkMatch){
    pendingTopicSlug = null;
    var linkedTurn = document.getElementById('turn-' + turnLinkMatch[1]) ||
                     document.querySelector('[data-note-ids~="turn-' + turnLinkMatch[1] + '"]');
    if(linkedTurn){
      currentTopic = 'Turn' + turnLinkMatch[1];
      updateHash();
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){
          expandTurn(linkedTurn);
          linkedTurn.scrollIntoView({behavior:'auto', block:'start'});
          linkedTurn.classList.add('visible', 'linked');
          setTimeout(function(){ linkedTurn.classList.remove('linked'); }, 2600);
        });
      });
    }
  }

  if(pendingTopicSlug){
    var requestedTopic = pendingTopicSlug;
    pendingTopicSlug = null;
    var topicIndex = navLinks.findIndex(function(link, i){
      return sameTopicSlug(topicSlug(link, i), requestedTopic);
    });
    var topicLink = navLinks[topicIndex];
    if(topicLink){
      currentTopic = topicSlug(topicLink, topicIndex);
      // selectInterview()/selectMode() haben die URL schon vor dem Laden
      // ohne Sprungmarke geschrieben — hier wieder ergänzen.
      updateHash();
      // Kein smooth-Scroll beim initialen Laden über einen geteilten Link
      // — die Seite soll direkt an der Stelle stehen, nicht erst dorthin
      // "fahren".
      requestAnimationFrame(function(){ jumpToNavLink(topicLink, 'auto'); });
    }
  }

  // Ohne Hover (Touch) öffnet ein Klick auf den Trigger das Panel.
  if(interviewNav && !hasHover){
    var navTrigger = interviewNav.querySelector('.interview-nav-trigger');
    if(navTrigger){
      navTrigger.addEventListener('click', function(){
        interviewNav.classList.toggle('open');
      });
    }
  }

  if('IntersectionObserver' in window){
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if(e.isIntersecting) e.target.classList.add('visible'); });
    }, {threshold:.12});
    turns.forEach(function(t){ io.observe(t); });
  } else {
    turns.forEach(function(t){ t.classList.add('visible'); });
  }

  // Manifesto-Seite: .interview-nav bekommt zusätzlich .manifesto-nav
  // und muss die Breite von .manifesto-left treffen statt der festen
  // Sidebar-Breite — per ResizeObserver immer aktuell.
  var manifestoLeft = document.querySelector('.manifesto-left');
  if(manifestoLeft){
    var syncManifestoNavWidth = function(){
      document.documentElement.style.setProperty('--manifesto-left-width', manifestoLeft.getBoundingClientRect().width + 'px');
    };
    syncManifestoNavWidth();
    if('ResizeObserver' in window){
      new ResizeObserver(syncManifestoNavWidth).observe(manifestoLeft);
    } else {
      window.addEventListener('resize', syncManifestoNavWidth);
    }
  }
}

/* =========================================================
   Link-Bild-Popup: einzelne Links im Fließtext (z.B. "Diatype") können
   wie ein ganzer Redebeitrag ein Bild-Popup bekommen (data-img/-title/
   -caption am <a>). Per event delegation auf document statt Listener
   direkt am <a>: die Fragmente werden bei jedem Seitenwechsel per
   innerHTML neu eingesetzt, Listener am <a> müssten jedes Mal neu
   angehängt werden. Delegation prüft stattdessen bei jedem Hover live
   per closest(). Einmalig beim Skript-
   Start aufgesetzt (nicht in initInterview, das bei jedem Seitenwechsel
   erneut läuft) — sonst würden sich die Listener aufsummieren.
   ========================================================= */
(function(){
  if(!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  var currentLinkImg = null;
  // Links mit Bild, plus Textstellen ohne Link (span.img-hover), die
  // beim Hover ebenfalls ein Bild zeigen. Liegt ein Link mit eigenem
  // Bild in so einer Stelle, gewinnt der Link (closest = innerstes).
  var POPUP_SEL = 'a[data-img], span.img-hover[data-img]';

  function cloneImgInto(container, imgId){
    var def = document.getElementById('def-' + imgId);
    if(!def) return;
    container.innerHTML = '';
    var clone = def.cloneNode(true);
    clone.removeAttribute('id');
    // Popup-Bilder liegen in index.html nur mit data-src (sonst lädt der
    // Browser alle ~44 MB schon beim ersten Seitenaufruf) — erst hier laden.
    if(clone.dataset && clone.dataset.src) clone.src = clone.dataset.src;
    container.appendChild(clone);
    // Optionaler Bild-Credit (data-credit an der Bild-Definition in
    // index.html), klein in Weiß unten links über dem Bild.
    var credit = def.getAttribute('data-credit');
    if(credit){
      var c = document.createElement('div');
      c.className = 'frame-credit';
      c.textContent = credit;
      container.appendChild(c);
    }
  }

  function positionFigure(x, y){
    var fig = document.getElementById('cursorFigure');
    var margin = 20, w = fig.offsetWidth || 220, h = fig.offsetHeight || 180;
    var left = x + 26, top = y - h - 22;
    if(left + w > window.innerWidth - margin) left = x - w - 26;
    if(top < margin) top = y + 22;
    fig.style.transform = 'translate(' + left + 'px,' + top + 'px)';
  }

  function showLinkImage(link, x, y){
    var imgId = link.getAttribute('data-img');
    if(!imgId) return;
    var fig = document.getElementById('cursorFigure');
    var frame = document.getElementById('cursorFrame');
    var cap = document.getElementById('cursorCap');
    if(imgId !== currentLinkImg){
      cloneImgInto(frame, imgId);
      currentLinkImg = imgId;
      var def = document.getElementById('def-' + imgId);
      var aspect = def && def.getAttribute('data-aspect');
      frame.style.aspectRatio = aspect || '';
    }
    var title = link.getAttribute('data-title') || '';
    var caption = link.getAttribute('data-caption') || '';
    if(title || caption){
      cap.innerHTML = '<b>' + title + '</b>' + caption;
      cap.style.display = '';
    } else {
      cap.innerHTML = '';
      cap.style.display = 'none';
    }
    fig.classList.add('visible');
    positionFigure(x, y);
  }

  document.addEventListener('mouseover', function(e){
    var link = e.target.closest(POPUP_SEL);
    if(link) showLinkImage(link, e.clientX, e.clientY);
  });
  document.addEventListener('mousemove', function(e){
    if(currentLinkImg && e.target.closest(POPUP_SEL)) positionFigure(e.clientX, e.clientY);
  });
  document.addEventListener('mouseout', function(e){
    var link = e.target.closest(POPUP_SEL);
    // relatedTarget = wohin die Maus wandert; bleibt sie innerhalb
    // desselben Links (z.B. verschachteltes <b>), nicht ausblenden.
    if(!link || link.contains(e.relatedTarget)) return;
    document.getElementById('cursorFigure').classList.remove('visible');
    currentLinkImg = null;
  });
})();

/* =========================================================
   Type-Seiten: Live-Schriftprobe links (.type-tool-text) mit Größen-/
   Spacing-Reglern. Wird von initInterview() aufgerufen, sobald ein
   .type-layout im geladenen Fragment gefunden wird.
   ========================================================= */
function initTypeTool(layout){
  var text = layout.querySelector('.type-tool-text');
  var sizeSlider = layout.querySelector('.type-size-slider');
  var spacingSlider = layout.querySelector('.type-spacing-slider');
  if(!text) return;

  // Keine automatische Großschreibung/Autokorrektur/Rechtschreibprüfung
  // durch Browser oder Betriebssystem — sonst macht z.B. iOS/macOS aus
  // einem mitten im Text begonnenen Wort beim Leerzeichen ein großes
  // (verstärkt durch das Neuaufbauen des Inhalts bei den Alternates).
  text.setAttribute('autocapitalize', 'off');
  text.setAttribute('autocorrect', 'off');
  text.setAttribute('autocomplete', 'off');
  text.setAttribute('spellcheck', 'false');

  // Browser lassen beim Löschen des gesamten Inhalts oft ein leeres <br>
  // im contenteditable-Feld zurück — das würde :empty (Platzhalter-CSS)
  // verhindern, obwohl das Feld für die Nutzer:in leer aussieht.
  text.addEventListener('input', function(){
    if(text.textContent.trim() === ''){ text.innerHTML = ''; }
  });

  // Stylistic-Set-Alternates (aktuell nur Handschrift/2.113.1): die
  // Schrift hat für viele Buchstaben eine zweite Glyphen-Variante über
  // ein OpenType-Feature (z.B. "ss01") — CSS kann das nur komplett ein-/
  // ausschalten, nicht "jedes zweite Vorkommen". Beim Tippen wird daher
  // pro Zeichen mitgezählt und jedes GERADE Vorkommen in einen Span
  // gepackt, der das Feature nur dafür aktiviert. Zählung läuft bei
  // jedem Tastendruck komplett neu, damit Löschen mittendrin die
  // Abwechslung der nachfolgenden Zeichen automatisch korrigiert.
  var altFeature = text.getAttribute('data-alt-feature');
  var altChars = text.getAttribute('data-alt-chars');
  if(altFeature && altChars){
    var getCaretOffset = function(){
      var sel = window.getSelection();
      if(!sel.rangeCount) return null;
      var range = sel.getRangeAt(0);
      if(!text.contains(range.startContainer)) return null;
      var pre = range.cloneRange();
      pre.selectNodeContents(text);
      pre.setEnd(range.endContainer, range.endOffset);
      return pre.toString().length;
    };
    var setCaretOffset = function(offset){
      var sel = window.getSelection();
      var range = document.createRange();
      var count = 0, found = false;
      (function walk(node){
        if(found) return;
        if(node.nodeType === 3){
          var next = count + node.textContent.length;
          if(offset <= next){
            range.setStart(node, offset - count);
            range.collapse(true);
            found = true;
            return;
          }
          count = next;
        } else {
          for(var i = 0; i < node.childNodes.length; i++) walk(node.childNodes[i]);
        }
      })(text);
      if(!found){
        range.selectNodeContents(text);
        range.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    };
    var applyAlternates = function(){
      var str = text.textContent;
      var caret = getCaretOffset();
      var counts = {};
      var frag = document.createDocumentFragment();
      var plain = '';
      var flushPlain = function(){
        if(plain){ frag.appendChild(document.createTextNode(plain)); plain = ''; }
      };
      for(var i = 0; i < str.length; i++){
        var ch = str[i];
        if(altChars.indexOf(ch) !== -1){
          counts[ch] = (counts[ch] || 0) + 1;
          if(counts[ch] % 2 === 0){
            flushPlain();
            var span = document.createElement('span');
            span.style.fontFeatureSettings = '"' + altFeature + '" 1';
            span.textContent = ch;
            frag.appendChild(span);
            continue;
          }
        }
        plain += ch;
      }
      flushPlain();
      text.innerHTML = '';
      text.appendChild(frag);
      if(caret !== null) setCaretOffset(caret);
    };
    text.addEventListener('input', applyAlternates);
  }

  if(sizeSlider){
    // Handy: kleinere Startgröße, damit "Do you see what I see" ganz ins
    // Bild passt (Regler zeigt denselben Wert)
    if(window.matchMedia('(max-width: 760px)').matches){
      sizeSlider.value = 56;
      text.style.fontSize = '56px';
    }
    sizeSlider.addEventListener('input', function(){
      text.style.fontSize = sizeSlider.value + 'px';
    });
  }
  if(spacingSlider){
    spacingSlider.addEventListener('input', function(){
      text.style.letterSpacing = spacingSlider.value + 'px';
    });
  }

  // Filled/Outlined-Umschalter (aktuell nur Blind Strokes): welche
  // Klasse im aus-/eingeschalteten Zustand gilt, steht am Input selbst
  // (data-font-off/-on), damit main.js keine Font-Namen hartcodiert.
  // data-label-off/-on (optional) macht dasselbe für die Versions-
  // bezeichnung oben links (.type-tool-version).
  var fontToggle = layout.querySelector('.type-font-toggle-input');
  if(fontToggle){
    var offClass = fontToggle.getAttribute('data-font-off');
    var onClass = fontToggle.getAttribute('data-font-on');
    var offLabel = fontToggle.getAttribute('data-label-off');
    var onLabel = fontToggle.getAttribute('data-label-on');
    var versionLabel = layout.querySelector('.type-tool-version');
    fontToggle.addEventListener('change', function(){
      text.classList.toggle(onClass, fontToggle.checked);
      text.classList.toggle(offClass, !fontToggle.checked);
      if(versionLabel && offLabel && onLabel){
        versionLabel.textContent = fontToggle.checked ? onLabel : offLabel;
      }
    });
  }

  // Download-Link mit data-download-extra lädt zusätzlich eine zweite
  // Datei (z.B. Filled + Outlined) — <a download> kann nur eine Datei
  // referenzieren, daher zwei Klicks programmatisch nacheinander.
  var downloadLink = layout.querySelector('.type-tool-topbar a[data-download-extra]');
  if(downloadLink){
    downloadLink.addEventListener('click', function(e){
      e.preventDefault();
      [downloadLink.getAttribute('href'), downloadLink.getAttribute('data-download-extra')].forEach(function(url){
        var a = document.createElement('a');
        a.href = url;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
    });
  }
}

// init — ganz am Ende, nachdem alle Funktionen/Variablen oben (u.a.
// loadContentRequestId) wirklich initialisiert sind. Stellt bei
// vorhandenem Hash (z.B. per geteiltem Link) die passende Unterseite
// wieder her, sonst normale Startseite.
restoreFromHash();
window.addEventListener('popstate', restoreFromHash);

// Einstiegsseiten der vier Bereiche vorladen, sobald der Browser nichts
// anderes zu tun hat — der erste Klick auf Work/Interview/Reflection/Info
// muss dann nicht mehr aufs Netz warten.
(window.requestIdleCallback || function(fn){ setTimeout(fn, 1500); })(function(){
  ['content/sessions/session1/Exercise1.html', 'content/interviews/interview1.html',
   'content/Manifesto/manifesto.html', 'content/about/about.html'].forEach(fetchPage);
});

// Handy: schwebender Knopf "Go up ↑" unten rechts, sobald man ein Stück
// gescrollt hat. Auf Interview-Seiten springt er zurück zur Abschnitts-
// liste (dort wählt man den nächsten Abschnitt), sonst ganz nach oben.
(function(){
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'go-up';
  btn.innerHTML = 'Go up <span aria-hidden="true">↑</span>';
  document.body.appendChild(btn);
  var mobile = window.matchMedia('(max-width: 760px)');
  var update = function(){
    btn.classList.toggle('is-visible', mobile.matches && window.scrollY > window.innerHeight * 0.8);
  };
  btn.addEventListener('click', function(){
    var toc = document.querySelector('.interview-toc');
    var menuH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--menu-height')) || 0;
    var top = 0;
    if(toc && toc.getBoundingClientRect().top < 0){
      top = toc.getBoundingClientRect().top + window.scrollY - menuH;
    }
    window.scrollTo({ top: top, behavior: 'smooth' });
  });
  window.addEventListener('scroll', update, { passive:true });
  window.addEventListener('resize', update);
  update();
})();

