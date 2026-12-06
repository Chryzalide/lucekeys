# PRD.md — Spécifications Produit : `LuceKeys`

**Version :** 1.1  
**Statut :** Actif (Phases 1–2 validées, PWA `app.lucekeys.com` en ligne)  
**Portée :** Matériel sans soudure (×2 pianos + extension piano acoustique) + Firmware ESP32-S3 + Application Web PWA + Pipeline multi-formats  

---

## 1. Vision et proposition de valeur

### 1.1 Objectif du produit
Créer un système complet, open-source et évolutif d'apprentissage guidé du piano par **ruban LED adressable WS2812B (144 LEDs/m)** couplé à une **application web moderne (PWA)**, destiné initialement à équiper deux pianos numériques hétérogènes, et extensible aux **pianos acoustiques non électroniques** via détection audio par microphone :
1. **Un clavier maître/arrangeur 61 touches (`Startone MK-300`)** utilisé par le créateur du projet.
2. **Un piano numérique meuble 88 touches (`Yamaha Arius YDP-131 / YDP-213`)** utilisé par sa mère.
3. **Tout piano acoustique (droit ou à queue) ou clavier sans port MIDI** (ex. en cours de piano ou sur iPadOS/iOS via Safari) grâce au futur **Mode 3 Micro Acoustique** ([ADR 0003](adr/0003-acoustic-piano-mic-mode.md)).

### 1.2 Pourquoi dépasser les solutions commerciales fermées ?
Les solutions commerciales ou kits propriétaires fermés souffrent de quatre limitations majeures auxquelles `LuceKeys` répond nativement :

| Limitation des solutions fermées | Réponse de `LuceKeys` |
| :--- | :--- |
| **Dépendance exclusive aux fichiers `.mid`** souvent rares, payants ou mal séparés entre les mains | **Import multi-formats universel :** MIDI/Kar, partitions **MusicXML / `.mxl`**, **ABC**, et **audio (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`)** transcrits automatiquement par IA en notes piano avec séparation Main Droite / Main Gauche |
| **Incompatibilité sur claviers < 88 touches** (notes basses/aiguës absentes) | **Algorithme *Smart Fit* non-destructif :** adaptation intelligente (transposition d'octave globale ou repli d'octave localisé) pour rendre 100 % des morceaux jouables sur le Startone 61 touches sans altérer le fichier original pour le Yamaha 88 touches |
| **Logiciel lourd ou mobile payant** peu adapté à un débutant sur pupitre | **Web App responsive double-niveau :** un **Mode Zen** épuré pensé pour une prise en main immédiate sur tablette/smartphone au pupitre, et un **Mode Studio** complet pour l'import, la calibration et l'administration |
| **Boîtiers verrouillés difficiles à maintenir à distance** | **Architecture ouverte multi-modes + OTA Wi-Fi :** fonctionnement garanti sans soudure (Mode 1 WebMIDI Bridge, Mode 2 USB-MIDI Host, et futur Mode 3 Micro Acoustique sans câble MIDI) et mises à jour sans fil du piano de la mère |

---

## 2. Personas

### 2.1 Persona A — « Ma mère » (Apprenante loisir sur Yamaha Arius 88 touches)
- **Contexte matériel :** Piano numérique meuble `Yamaha Arius (YDP-131 ou YDP-213)` dans le salon. Tablette ou smartphone posé sur le pupitre.
- **Profil technique :** À l'aise avec les gestes tactiles simples (choisir un titre, appuyer sur Lecture), mais ne souhaite **jamais** configurer une adresse IP, gérer des canaux MIDI, calibrer des LEDs ou paramétrer des modèles d'IA.
- **Besoins clés :**
  - Ouvrir l'application (raccourci PWA sur l'écran d'accueil) et voir immédiatement **ses morceaux** prêts à jouer, déjà associés au profil `Yamaha Arius`.
  - Connexion automatique silencieuse à son boîtier LED dès l'allumage du piano.
  - Lancer un morceau en **1 clic** en mode **« Attendre mes notes » (*Wait-for-me*)**, à vitesse réduite (ex. 70 %), en travaillant d'abord la Main Droite, puis la Main Gauche, puis les deux mains.
  - Distinction visuelle immédiate entre la main gauche et la main droite (sur l'écran ET sur le ruban LED au-dessus des touches) et différenciation claire des touches noires (dièses/bémols).
  - Protection totale contre les fausses manipulations (verrouillage des paramètres matériels et de calibration en **Mode Zen**).

### 2.2 Persona B — « Moi » (Créateur, musicien & administrateur sur Startone MK-300 61 touches)
- **Contexte matériel :** Clavier `Startone MK-300` (61 touches) relié en USB-B → USB-C à un PC ou une tablette, et boîtier ESP32-S3. Administre également à distance la bibliothèque et le firmware du piano de sa mère.
- **Profil technique :** Développeur / maker. Souhaite pouvoir importer n'importe quelle musique trouvée en ligne (audio MP3, partition MuseScore, MIDI), nettoyer les notes si besoin, tester l'application sans matériel via un simulateur fidèle et maintenir les deux boîtiers ESP32-S3.
- **Besoins clés :**
  - **Mode Studio / Avancé :** glisser-déposer de tout format (`.mid`, `.musicxml`, `.mxl`, `.abc`, `.mp3`, `.wav`, `.flac`…), prévisualisation et ajustement de la transcription IA (quantification, point de séparation MD/MG, filtrage des notes fantômes).
  - **Inspecteur *Smart Fit 61 touches* :** voir quelles notes dépassent `C2–C7` et choisir en un clic entre *transposition globale* et *repli d'octave*.
  - **Simulateur LED fidèle** pour développer, vérifier un morceau ou préparer une séance pour sa mère sans être devant le piano.
  - **Outils matériels :** assistant de calibration en 2 clics, mode libre réactif (*Artist*), moniteur de latence / consommation électrique estimée, et déploiement **OTA Wi-Fi** sur les deux ESP32-S3.

---

## 3. Équipements cibles et profils matériels

| Caractéristique | Piano #1 : **Startone MK-300** (Moi) | Piano #2 : **Yamaha Arius YDP-131 / YDP-213** (Ma mère) |
| :--- | :--- | :--- |
| **Nombre de touches** | **61 touches** (36 blanches, 25 noires — 5 octaves) | **88 touches** (52 blanches, 36 noires — 7 octaves ¼) |
| **Plage MIDI** | `36` (**C2**) à `96` (**C7**) | `21` (**A0**) à `108` (**C8**) |
| **Largeur utile clavier** | ≈ **84 cm** | ≈ **122 cm** |
| **Connectique MIDI piano** | **USB-B (« USB to Host »)** Class-Compliant | **MIDI DIN 5 broches (`IN` et `OUT`)** uniquement (aucun USB) |
| **Câble / Interface reçue** | Câble `USB-B → USB-C` (1,5 m) | Interface `DOREMiDi MTU-11` (`DIN 5 broches ↔ USB-C`, 2 m, Class-Compliant) |
| **Retour audio sur piano** | Oui (haut-parleurs intégrés réceptifs au MIDI IN) | Oui (haut-parleurs intégrés réceptifs via `MIDI IN` DIN) |
| **Ruban LED installé** | `WS2812B` 5V, 144 LED/m, IP30 PCB blanc, coupé à ~84 cm (**~121–122 LEDs**) | `WS2812B` 5V, 144 LED/m, IP30 PCB blanc, coupé à ~122 cm (**~176 LEDs**) |
| **Densité moyenne** | ~2,0 LEDs / touche | ~2,0 LEDs / touche |
| **Profil UI par défaut** | **Mode Studio** (avec bascule *Smart Fit 61*) | **Mode Zen** (simplifié, verrouillage réglages matériels) |

---

## 4. Cas d'usage clés (CU)

- **CU-01 — Pratique autonome guidée (Persona A) :** Ma mère allume son Yamaha Arius et ouvre l'app sur sa tablette. L'app affiche automatiquement le profil `Yamaha Arius` connecté en vert. Elle touche « Lettre à Élise », choisit « Main Droite », règle le tempo à `75 %` et lance le mode **Wait-for-me**. Les LEDs correspondantes s'allument au-dessus des touches. La cascade attend qu'elle joue chaque note juste ; si elle joue la mauvaise touche, la note jouée clignote brièvement en rouge/ambre sur l'écran et le ruban sans faire avancer le morceau.
- **CU-02 — Import symbolique instantané (`.mid`, `.kar`, `.musicxml`, `.mxl`, `.abc`) :** Je glisse un fichier `.mxl` exporté depuis MuseScore dans la Web App. Le moteur extrait fidèlement les deux portées (MD/MG), les mesures, les changements de tempo et même les doigtés éventuels. Le morceau est immédiatement jouable et sauvegardé dans la bibliothèque.
- **CU-03 — Import et transcription IA d'un fichier audio (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`) :** Je dépose un morceau MP3 que je veux apprendre. Le pipeline de transcription polyphonique extrait les notes, supprime les transitoires parasites (< 45 ms), estime le tempo, sépare automatiquement Main Droite et Main Gauche autour de `C4` (ajustable visuellement), et me permet d'écouter/valider le résultat avant de l'enregistrer en `SongDocument` (+ export `.mid` propre).
- **CU-04 — Adaptation automatique *Smart Fit* pour le clavier 61 touches :** J'ouvre un morceau écrit pour 88 touches (qui descend jusqu'en `A1` MIDI `33` ou monte au-delà de `C7`) sur mon profil `Startone MK-300`. L'app détecte les notes hors plage et propose/applique en temps réel la meilleure stratégie (*transposition globale d'octave* si tout tient dans 5 octaves, ou *repli intelligent à l'octave* pour les notes extrêmes) avec un indicateur discret sur les notes repliées.
- **CU-05 — Travail ciblé en boucle A–B avec accompagnement audio :** Sur une mesure difficile, je pose les marqueurs `A` (mesure 12) et `B` (mesure 16), je coupe ma main droite sur le ruban pour la travailler seule tout en laissant le synthétiseur Web (ou les haut-parleurs du piano via MIDI Out) jouer la main gauche en boucle à tempo `60 %`.
- **CU-06 — Jeu libre réactif (*Mode Artist*) :** Sans morceau lancé, chaque touche enfoncée sur le piano allume instantanément les LEDs sous la touche selon un thème visuel choisi (intensité proportionnelle à la vélocité, traînée de fondu douce, arc-en-ciel, ou surbrillance des notes d'une gamme sélectionnée comme Do majeur / Mi mineur).
- **CU-07 — Assistant de calibration visuelle en 2 clics :** Lors de la première installation d'un ruban (ou après un déplacement), j'ouvre l'assistant. L'app allume une LED repère modifiable par glissière/boutons `+/-` jusqu'à ce qu'elle soit exactement centrée sur la **1re touche** (`led_start`), puis sur la **dernière touche** (`led_end`). L'app calcule automatiquement l'orientation et la table géométrique des 61 ou 88 touches et sauvegarde le profil sur l'ESP32.
- **CU-08 — Maintenance et mise à jour OTA à distance :** Après amélioration du firmware sur mon PC, je téléverse le nouveau binaire vers l'ESP32 du Yamaha Arius via Wi-Fi (`OTA`) depuis l'interface d'administration avec rollback automatique garanti en cas d'anomalie.
- **CU-09 — Pratique sur piano acoustique (non électronique) via micro :** En cours de piano ou sur un piano droit/à queue dépourvu de port MIDI, je pose le smartphone ou la tablette (Android ou iPad Safari) sur le pupitre. En mode **Wait-for-me** ou **Play-along**, le micro détecte les notes et accords joués (avec ou sans ruban LED amovible posé au-dessus du clavier), sans connexion physique au piano.

---

## 5. Exigences fonctionnelles (EF)

### 5.1 `EF-IMP` — Import, conversion multi-formats et adaptation matérielle
- **EF-IMP-01 (Formats symboliques haute fidélité) :** Support natif côté navigateur (sans serveur requis) de :
  - `.mid` / `.midi` (SMF Type 0 et Type 1) et `.kar` (extraction pistes, canaux, tempos, signatures rythmiques, pédale `CC64`).
  - `.musicxml` / `.xml` / `.mxl` (décompression ZIP intégrée pour `.mxl`, préservation native des portées `staff 1` = MD et `staff 2` = MG, reprises/barres de mesure, et doigtés `<fingering>`).
  - `.abc` (notation ABC pour partitions folk/jazz/exercices).
- **EF-IMP-02 (Transcription IA Audio → MIDI) :** Support de `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac` via :
  - Moteur polyphonique open-source embarqué navigateur (`Basic Pitch` ONNX/TFJS) et/ou connecteur vers le microservice local `services/converter` pour pistes complexes (séparation source + inférence haute précision).
  - Post-traitement automatique configurable : filtrage des notes parasites (durée minimale, seuil de confiance), fusion des rebonds, quantification souple (`aucune`, `1/8`, `1/16`), estimation du BPM.
- **EF-IMP-03 (Séparation automatique Main Droite / Main Gauche) :**
  - Conservation directe lorsque le fichier source distingue déjà les mains/portées.
  - Algorithme automatique lorsque toutes les notes sont sur une piste unique (MIDI Type 0 ou transcription audio) : séparation intelligente autour d'un pivot dynamique/configurable (défaut `C4` = MIDI `60`) tenant compte de l'empan de la main, avec option de correction manuelle rapide.
- **EF-IMP-04 (Format interne canonique & Export) :** Conversion systématique vers le format interne unique `SongDocument` JSON + capacité d'exporter n'importe quel morceau importé/transcrit en fichier `.mid` propre (Type 1 multi-pistes) ou `.lucekeys.json`.
- **EF-IMP-05 (Extensibilité OMR) :** Architecture pipeline modulaire permettant d'ajouter en Phase 5 un adaptateur **OMR** (`.pdf` / `.png` → MusicXML → `SongDocument`) sans refactorer le cœur applicatif.
- **EF-IMP-06 (*Smart Fit* 61 vs 88 touches) :** Calcul non-destructif à l'ouverture/lecture sur un profil 61 touches (`36..96`) avec trois modes sélectionnables : *Auto (Transposition si possible, sinon Repli d'octave)*, *Transposition stricte*, *Repli localisé uniquement*.

### 5.2 `EF-VIS` — Visualisation temps réel & Simulateur LED
- **EF-VIS-01 (Cascade de notes type Synthesia) :** Défilement vertical fluide à **60 FPS** en Canvas, synchronisé à la milliseconde avec l'horloge audio, affichant longueur de tenue, barre de mesures, ligne d'impact et noms de notes optionnels (Do/Ré/Mi ou C/D/E selon préférence utilisateur).
- **EF-VIS-02 (Clavier virtuel interactif) :** Affichage dynamique exact selon le profil actif (`61 touches` ou `88 touches`), cliquable à la souris/tactile, reflétant les notes attendues, les notes pressées physiquement et les erreurs.
- **EF-VIS-03 (Simulateur physique du ruban LED intégré) :** Bandeau LED virtuel situé juste au-dessus du clavier virtuel, reproduisant fidèlement le nombre exact de LEDs calibrées (`122` ou `176`), l'interpolation géométrique et la colorimétrie réelle (y compris le rendu atténué par le plafond de luminosité). **Doit être 100 % fonctionnel sans ESP32 branché.**
- **EF-VIS-04 (Codage couleur unifié Écran ↔ Ruban LED) :**
  - Couleurs distinctes pour **Main Droite** (ex. Cyan/Émeraude) et **Main Gauche** (ex. Ambre/Orange ou Bleu/Violet) avec **variante de teinte/luminosité dédiée pour les touches noires** (dièses/bémols) afin de reconnaître instantanément s'il faut viser une touche blanche ou une touche noire même sur un ruban rectiligne.
  - Palette alternative **Haut Contraste / Daltonien** activable dans les préférences.

### 5.3 `EF-PED` — Modes d'apprentissage et jeu libre
- **EF-PED-01 (Mode *Wait-for-me*) :** Pause automatique du curseur lorsque le front d'une note (ou d'un accord simultané dans une fenêtre configurable, défaut `60 ms`) de la main travaillée atteint la ligne d'impact, jusqu'à réception des événements `Note On` exacts depuis le piano (ou le clavier virtuel). Option d'ignorer ou de signaler visuellement les fausses notes.
- **EF-PED-02 (Mode *Play-along* / Rythme) :** Défilement continu avec réglage de tempo fluide de **25 % à 200 %** (pas de 5 %), sans changement de hauteur de note, avec décompte préparatoire configurable (*1 mesure* / *4 temps*) et métronome visuel/sonore optionnel.
- **EF-PED-03 (Travail mains séparées) :** Sélecteur rapide `Main Droite seule` / `Main Gauche seule` / `Deux Mains`. La main non jouée peut rester audible en accompagnement et visible en filigrane sur la cascade (ou masquée sur le ruban LED pour éviter toute confusion).
- **EF-PED-04 (Boucle A–B) :** Pose rapide des points A et B (calés sur les mesures ou librement sur la timeline), avec option de reprise automatique après courte pause de repositionnement.
- **EF-PED-05 (Mode Libre Réactif / *Artist*) :** Réponse immédiate du ruban LED et du clavier virtuel aux touches jouées par l'utilisateur : modes *Couleur fixe*, *Couleur selon vélocité*, *Fondu progressif (trail)*, *Arc-en-ciel*, et *Guide visuel de gamme/accord* (éclaire faiblement en fond les notes autorisées d'une gamme).

### 5.4 `EF-AUD` — Audio et sortie MIDI
- **EF-AUD-01 (Synthétiseur Web intégré) :** Synthétiseur polyphonique WebAudio basé sur des échantillons de piano acoustique (SoundFont / échantillons légers mis en cache PWA), respectant la vélocité et la pédale de sustain (`CC64`).
- **EF-AUD-02 (Mixage par main) :** Contrôle indépendant du volume / sourdine pour : Main Droite, Main Gauche et Métronome.
- **EF-AUD-03 (Renvoi MIDI Out vers le piano) :** Option pour acheminer l'audio de la main d'accompagnement en MIDI Out vers les haut-parleurs intégrés du `Startone MK-300` ou du `Yamaha Arius` (afin d'avoir un vrai son de piano sans latence ni haut-parleur externe sur la tablette).

### 5.5 `EF-HW` — Contrôle matériel, calibration et réseau
- **EF-HW-01 (Gestion multi-profils) :** Création, sélection et sauvegarde de profils nommés (`Startone MK-300 - 61 touches`, `Yamaha Arius - 88 touches`), incluant plage MIDI, adresse mDNS/IP du boîtier ESP32 associé, préférences de mode UI (`Zen` vs `Studio`).
- **EF-HW-02 (Assistant de calibration en 2 clics) :**
  - Étape 1 : Positionner la LED allumée sur le centre de la 1re touche (`led_start`).
  - Étape 2 : Positionner la LED allumée sur le centre de la dernière touche (`led_end`), déduction automatique du sens (`normal` / `inversé`) et calcul géométrique flottant touche→LEDs.
  - Option avancée : micro-décalage manuel par octave/note si la géométrie d'un clavier varie légèrement, réglage luminosité max (bornée à ≤ 50 % matériellement).
- **EF-HW-03 (Transports transparents) :** Support du **Mode 0 (Simulateur)**, **Mode 1 (WebMIDI Bridge → WebSocket LED)**, **Mode 2 (ESP32 USB-MIDI Host ↔ WebSocket)** et du futur **Mode 3 (Micro Piano Acoustique)** avec détection de déconnexion et reconnexion automatique.
- **EF-HW-04 (Administration OTA & Diagnostic) :** Depuis le Mode Studio, affichage de l'état de l'ESP32 (RSSI Wi-Fi, version firmware, estimation courant mA en direct, statut USB-MIDI Host), téléversement OTA sans fil et redémarrage sécurisé.
- **EF-HW-05 (Interopérabilité future) :** Compatibilité prévue sur l'ESP32-S3 avec **BLE-MIDI** et **rtpMIDI** pour piloter le ruban depuis Synthesia ou d'autres applications tierces.
- **EF-HW-06 (Détection micro pour piano acoustique — voir [ADR 0003](adr/0003-acoustic-piano-mic-mode.md)) :**
  - **Niveau 1 (Phase 3) :** Détecteur DSP guidé par la partition (*score-informed*) en `AudioWorklet` vérifiant les `expectedNotes` en *Wait-for-me* et *Play-along*, avec `getUserMedia` brut (AEC/NS/AGC désactivés), auto-mute du synthé local (casque optionnel), tolérance d'accordage `±35 cents` / calibration rapide `A4` (`440–442 Hz`) et tolérance aux bruits ambiants/résonances dans `PracticeEngine`.
  - **Niveau 2 (Phase 5) :** Détection polyphonique temps réel par modèle IA streaming (ONNX/WASM/WebGPU dérivé de `Basic Pitch`) ouvrant le *Mode Libre* et la détection de fausses notes arbitraires.
  - **Pose matérielle acoustique :** le ruban LED + ESP32-S3 étant indépendant du MIDI, prévoir une fixation amovible non abrasive (feutrine/silicone sans colle permanente) sur les pianos acoustiques vernis.

### 5.6 `EF-LIB` — Bibliothèque personnelle et progression
- **EF-LIB-01 (Stockage local persistant) :** Sauvegarde automatique des morceaux importés/convertis dans le navigateur (`IndexedDB`), avec export/import de sauvegarde `.json` pour transférer facilement des morceaux préparés sur PC vers la tablette de ma mère.
- **EF-LIB-02 (Organisation & Suivi) :** Recherche par titre/compositeur, filtrage par niveau/format/favoris, historique de pratique (% de notes justes en *Wait-for-me*, meilleur tempo validé).
- **EF-LIB-03 (Morceaux d'exemple intégrés) :** 4 à 6 morceaux libres de droits fournis dès l'installation (gammes/exercices, morceau simple débutant type *Au clair de la lune* / *Menuet en Sol*, morceau intermédiaire 61 touches et morceau large amplitude 88 touches pour démontrer *Smart Fit*).

---

## 6. Exigences non-fonctionnelles (ENF)

| Catégorie | Exigence mesurable |
| :--- | :--- |
| **Latence LED** | `< 15 ms` entre pression de touche et mise à jour LED en Mode 2 (local ESP32) ; `< 20 ms` en Mode 1 (WebMIDI → Wi-Fi LAN WebSocket `TCP_NODELAY`). |
| **Latence détection micro (Mode 3)** | `40–80 ms` en Niveau 1 (DSP `AudioWorklet` guidé par la partition, Phase 3) ; `100–200 ms` en Niveau 2 (IA polyphonique streaming, Phase 5). |
| **Synchronisation A/V** | Dérive/gigue visuelle cascade vs horloge WebAudio `< 10 ms`. |
| **Performance UI** | `60 FPS` stables dans le visualiseur Canvas sur tablette milieu de gamme (Android/iPad) sans saccades ni fuite mémoire. |
| **Sécurité électrique 5V** | Consommation ruban plafonnée logiciellement par le firmware (`850 mA` défaut, `1000 mA` max dur), **0 reboot / brownout** sur un glissando complet de 176 LEDs. |
| **Fiabilité OTA** | Double partition + rollback automatique < 15 s si échec de boot post-OTA ; aucune perte de configuration Wi-Fi ou calibration LED. |
| **Fonctionnement hors-ligne** | L'application Web (PWA) doit rester 100 % opérationnelle sur le réseau local domestique **sans connexion Internet** (pour la bibliothèque locale, les imports symboliques, l'apprentissage et le pilotage LED). |
| **Ergonomie Mode Zen** | Cibles tactiles `>= 48 × 48 px`, contraste WCAG AA minimum en mode sombre (adapté à un piano peu éclairé ou à la pénombre du soir), zéro modale technique intrusive pendant la pratique. |
| **Compatibilité navigateurs** | Chromium/Chrome/Edge Desktop & Android (WebMIDI natif + WebSocket), Safari iPadOS/iOS (Simulateur + Mode 3 Micro `getUserMedia` HTTPS dès la Phase 3 + Mode 2 WebSocket ESP32 Host en Phase 4). |

---

## 7. Critères de succès du projet et hors-périmètre initial

### Critères de succès
1. **Autonomie immédiate de ma mère :** Elle allume le Yamaha Arius, pose sa tablette sur le pupitre, sélectionne un morceau et joue sans aide technique extérieure ni erreur matérielle.
2. **Polyvalence d'import :** Un morceau trouvé au format `.mid`, `.mxl`, `.abc` ou `.mp3` devient jouable sous les LEDs en moins d'une minute.
3. **Portabilité matérielle :** Le même écosystème logiciel pilote proprement les deux pianos (61 et 88 touches) avec zéro soudure obligatoire.

### Hors-périmètre initial (v1)
- Hébergement cloud multi-utilisateurs avec comptes et serveur central payant (tout reste local / auto-hébergé sur le réseau familial).
- Correction complète d'éditeur de partition gravée (l'app est un outil d'apprentissage LED et d'adaptation, pas un clone complet de MuseScore ; seule une retouche légère post-transcription est prévue).
- Pilotage DMX/LED de scène ou synchronisation vidéo caméra.
