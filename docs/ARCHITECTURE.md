# ARCHITECTURE.md — Architecture Système, Protocoles & Pipelines

Ce document décrit l'architecture logicielle, matérielle et réseau de **`LuceKeys`**, les formats de données canoniques, les algorithmes de conversion musicale et le protocole temps réel entre la Web App et les boîtiers `ESP32-S3`.

---

## 1. Vue d'ensemble système et topologie monorepo

### 1.1 Schéma d'architecture globale

```mermaid
flowchart LR
    subgraph PIANOS["Pianos physiques"]
        P1["Startone MK-300 (61 touches, USB-B)"]
        P2["Yamaha Arius (88 touches, DIN 5 broches)"]
        DORE["DOREMiDi MTU-11 (DIN vers USB-C)"]
        P2 <--> DORE
    end

    subgraph HW["Boitiers LED x2 (ESP32-S3-DevKitC-1 N16R8)"]
        ESP_S["ESP32 Startone (GPIO 4 -> 122 LEDs)"]
        ESP_Y["ESP32 Yamaha (GPIO 4 -> 176 LEDs)"]
    end

    subgraph CLIENT["Navigateur Web / PWA (apps/web)"]
        UI["UI Mode Zen / Mode Studio + Canvas 60 FPS + Simulateur LED"]
        CORE["packages/music-core (Parsers, Split MD/MG, Smart Fit)"]
        PROTO["packages/shared-protocol (Types, Trames binaires)"]
        WA["WebAudio SoundFont + WebMIDI Bridge"]
        UI --> CORE
        CORE --> PROTO
        UI --> WA
    end

    subgraph OPT["Microservice optionnel (services/converter)"]
        PY["FastAPI Python (Demucs + Piano Transcription + Futur OMR)"]
    end

    P1 -. "Mode 1: USB-C vers PC/Tablette" .-> WA
    DORE -. "Mode 1: USB-C vers PC/Tablette" .-> WA
    P1 -. "Mode 2: USB-C vers port OTG" .-> ESP_S
    DORE -. "Mode 2: USB-C vers port OTG" .-> ESP_Y

    CLIENT <-->|"WebSocket LAN Binaire (TCP_NODELAY) / REST / OTA"| ESP_S
    CLIENT <-->|"WebSocket LAN Binaire (TCP_NODELAY) / REST / OTA"| ESP_Y
    CLIENT -. "HTTP POST Audio/PDF (optionnel Phase 3+)" .-> PY
```

### 1.2 Justification du découpage monorepo

| Package / Service | Responsabilité | Déploiement / Exécution |
| :--- | :--- | :--- |
| **`packages/shared-protocol`** | Source unique de vérité : schémas `SongDocument`, `HardwareProfile`, opcodes binaires WebSocket, codecs sérialisation. | Partagé à la compilation (TS) et référence contractuelle C++/Python. |
| **`packages/music-core`** | Moteur musical pur sans dépendance UI/DOM : parsers `.mid`/`.kar`/`.musicxml`/`.mxl`/`.abc`, séparation MD/MG, *Smart Fit* 61/88, évaluation *Wait-for-me*. | Exécuté dans `apps/web` (main thread + Web Workers) et tests Vitest Node. |
| **`apps/web`** | Application Web PWA responsive (Mode Zen + Mode Studio), Visualiseur Canvas 60 FPS, Simulateur ruban LED, Synthétiseur WebAudio, IndexedDB, client WebMIDI & WebSocket. | **100 % statique / client-side**. Fonctionne hors-ligne sur LAN sans aucun serveur backend pour les usages quotidiens. |
| **`services/converter`** | Microservice Python local optionnel pour les tâches lourdes dépassant le navigateur : séparation de source (`Demucs`), transcription piano haute fidélité (`piano_transcription_inference`), et futur OMR (`.pdf`/`.png`). | Conteneur Docker ou `uv run` sur le PC du créateur uniquement quand on importe des MP3 complexes. |
| **`firmware/esp32s3`** | Firmware C/C++ **ESP-IDF v5.x (`Apache-2.0`)** Dual-Core FreeRTOS pour `ESP32-S3-DevKitC-1 N16R8` : driver WS2812B `espressif/led_strip` RMT+DMA (`GPIO 4`), `LedPowerLimiter`, serveur WebSocket (`esp_http_server`), USB-MIDI Host, OTA double partition. | Flashé initialement par USB `UART/COM` (`idf.py flash`), puis mis à jour par **OTA Wi-Fi**. |

---

## 2. Architecture multi-modes transparente (Mode 0, Mode 1, Mode 2, Mode 3 Micro)

Pour garantir un démarrage rapide dès la Phase 1 et contourner avec souplesse la problématique matérielle du `5V VBUS` sur le port USB-OTG (détaillée dans [HARDWARE.md](HARDWARE.md)) ainsi que l'absence de MIDI sur les pianos acoustiques ou Safari iOS, le logiciel repose sur deux interfaces abstraites côté Web App :

- **`IMidiTransport`** : émet un flux normalisé `{ type: 'noteOn' | 'noteOff' | 'cc', note, velocity, channel, timestampMs }`, quelle que soit la source (y compris le futur **`AcousticMicTransport`** pour piano acoustique via micro, détaillé dans [ADR 0003](adr/0003-acoustic-piano-mic-mode.md)).
- **`ILedSink`** : consomme l'état des notes actives ou des frames RGB cibles et les diffuse vers la sortie active.

### 2.1 Comparatif des modes d'exécution

```mermaid
sequenceDiagram
    participant Piano as Piano (MIDI)
    participant Bridge as Transport (WebMIDI ou ESP32 OTG)
    participant Engine as Moteur Pedagogique (apps/web)
    participant LED as Ruban WS2812B / Simulateur

    Note over Piano,LED: MODE 0 - Simulateur pur (Phase 1+, sans materiel)
    Engine->>Engine: Clic clavier virtuel ou clavier PC
    Engine->>LED: Rendu 60 FPS sur Simulateur Canvas (122 ou 176 LEDs)

    Note over Piano,LED: MODE 1 - Direct / WebMIDI Bridge (Prioritaire Phases 1-2)
    Piano->>Bridge: USB-C direct sur PC ou Tablette Android (WebMIDI)
    Bridge->>Engine: NoteOn / NoteOff (< 2 ms)
    Engine->>Engine: Evaluation Wait-for-me + calcul couleurs MD/MG
    Engine->>LED: Trame WebSocket binaire LAN -> ESP32 -> WS2812B (< 15 ms)

    Note over Piano,LED: MODE 2 - Autonome / ESP32 USB-MIDI Host (Phase 4+, compatible iPad)
    Piano->>Bridge: USB-C sur port OTG de l'ESP32-S3
    Bridge->>LED: Allumage LED immediat sur Core 1 ESP32 (< 5 ms)
    Bridge->>Engine: Relais 0x04 MIDI_UPSTREAM via WebSocket -> Web App
    Engine-->>Bridge: 0x03 NOTE_STATE_EVENT (guide du morceau) -> Core 1
```

- **Mode 3 (Micro Piano Acoustique — `AcousticMicTransport`, voir [ADR 0003](adr/0003-acoustic-piano-mic-mode.md)) :**
  - **Niveau 1 (Phase 3) :** `AudioWorklet` DSP *score-informed* (FFT/CQT + *spectral flux* + harmoniques vérifiant les `expectedNotes` du `PracticeEngine`, `40–80 ms`).
  - **Niveau 2 (Phase 5) :** inférence polyphonique streaming ONNX/WASM/WebGPU dérivée de `Basic Pitch` (`Apache-2.0`, `100–200 ms`) pour le *Mode Libre* et les fausses notes arbitraires.
  - **Garde-fous obligatoires :** `getUserMedia` brut (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`), anti-auto-écoute via coupure automatique du synthé local (`audioMuted = true`, casque optionnel), tolérance d'accordage `±35 cents` / calibration `A4` (`440–442 Hz`) et tolérance anti-faux-positifs (voix/résonances) dans `PracticeEngine`.

| Critère | Mode 0 (Simulateur) | Mode 1 (WebMIDI Bridge) | Mode 2 (ESP32 USB-MIDI Host) | Mode 3 (Micro Acoustique) |
| :--- | :--- | :--- | :--- | :--- |
| **Matériel requis** | Aucun (PC/navigateur seul) | Piano MIDI + câble USB-C sur PC/Android + ESP32 sur Wi-Fi | Piano MIDI branché sur le port `USB OTG` de l'ESP32 | Aucun câble MIDI (piano acoustique ou numérique + micro navigateur ; ruban LED ESP32 optionnel) |
| **Risque VBUS OTG** | Nul | Nul (le PC/tablette alimente l'interface MIDI) | Géré par câble Y OTG ou pontet `USB_OTG` | Nul |
| **Compatibilité iPad / iOS** | Oui (tactile) | Non (Safari iOS ne supporte pas WebMIDI) | **Oui** (tout passe par WebSocket vers l'ESP32) | **Oui** (`getUserMedia` HTTPS sur Safari iOS/iPadOS, Phase 3+) |
| **Jeu libre sans tablette** | Non | Non (nécessite navigateur ouvert) | **Oui** (l'ESP32 pilote les LEDs en totale autonomie) | Non (nécessite navigateur ouvert) |

---

## 3. Format interne canonique : `SongDocument` (v1)

Tout fichier importé (`.mid`, `.musicxml`, `.mxl`, `.abc`, `.mp3`, `.wav`…) est converti en un unique objet JSON typé et versionné, défini dans `packages/shared-protocol`.

### 3.1 Structure TypeScript de référence

```ts
export interface SongDocument {
  schemaVersion: 1;
  id: string; // UUID v4
  metadata: {
    title: string;
    composer?: string;
    sourceFormat: 'midi' | 'kar' | 'musicxml' | 'abc' | 'audio' | 'omr';
    originalFileName: string;
    importedAtIso: string;
    durationMs: number;
    ppq: number; // Résolution ticks par noire (défaut canonique : 480)
    midiRange: { min: number; max: number }; // Ex: 21..108
    transcriptionMeta?: {
      engine: 'basic-pitch-web' | 'piano-transcription-py';
      averageConfidence: number; // 0..1
      quantizationGrid?: 'off' | '1/8' | '1/16' | '1/32';
      splitPivotMidi: number; // Défaut: 60 (C4)
    };
  };
  timing: {
    tempos: Array<{ tick: number; timeMs: number; bpm: number }>;
    timeSignatures: Array<{ tick: number; timeMs: number; numerator: number; denominator: number }>;
    measures: Array<{ index: number; startTick: number; startMs: number; endMs: number }>;
  };
  notes: Array<{
    id: number;
    midi: number; // 0..127 (note originale non altérée par Smart Fit)
    startMs: number;
    durationMs: number;
    startTick: number;
    durationTick: number;
    velocity: number; // 1..127
    hand: 'R' | 'L'; // Main droite / Main gauche
    finger?: 1 | 2 | 3 | 4 | 5; // Extrait depuis MusicXML si présent
    confidence?: number; // 0..1 pour notes issues de transcription IA
  }>;
  sustainEvents: Array<{
    timeMs: number;
    tick: number;
    value: number; // CC64 : 0..127 (>= 64 actif)
  }>;
  practiceMarkers?: Array<{
    label: string; // Ex: "Intro", "Refrain"
    startMs: number;
    endMs: number;
  }>;
}
```

### 3.2 Double persistance & Export `.mid` propre
- **Stockage navigateur & Abstraction Open Core :** `IndexedDB` (via `idb`) derrière les contrats `ILibraryStorage` et `ISyncAdapter` (`packages/shared-protocol`) pour conserver instantanément les `SongDocument` et l'historique de progression en mode 100 % local hors-ligne, tout en permettant un branchement propre vers le futur service optionnel `lucekeys-cloud` (`api.lucekeys.com`).
- **Export portable :**
  - **`.lucekeys.json`** : export brut fidèle du `SongDocument` (idéal pour transférer un morceau déjà nettoyé du PC vers la tablette via partage local ou import direct).
  - **`.mid` normalisé (SMF Type 1)** : généré à la demande avec `Piste 0` (Tempo + Signatures rythmiques), `Piste 1` (Main Droite, Canal 0), `Piste 2` (Main Gauche, Canal 1 + CC64), compatible avec n'importe quel logiciel tiers (Synthesia, MuseScore).

---

## 4. Pipeline de conversion multi-formats & Algorithme *Smart Fit*

### 4.1 Pipeline en 4 étages

```mermaid
flowchart TD
    IN["Fichier entrant (.mid, .mxl, .abc, .mp3, .wav, futur .pdf)"] --> ROUTE{"Routeur de format"}

    ROUTE -- "Symbolique (.mid/.kar)" --> AD_MID["MidiAdapter (@tonejs/midi)"]
    ROUTE -- "Partition (.musicxml/.mxl)" --> AD_MXL["MusicXmlAdapter (fflate + fast-xml-parser)"]
    ROUTE -- "Notation (.abc)" --> AD_ABC["AbcAdapter (parseur ABC pur TS)"]
    ROUTE -- "Audio (.mp3/.wav/.flac)" --> AD_AUD["AudioAdapter (WebWorker Basic Pitch OU Python Converter)"]
    ROUTE -- "Image/PDF (Phase 5)" --> AD_OMR["ISheetMusicOmrAdapter -> MusicXML"]

    AD_OMR --> AD_MXL
    AD_MID --> NORM["Stage 2 : Normalisation (PPQ 480, tempo map, filtre parasites)"]
    AD_MXL --> NORM
    AD_ABC --> NORM
    AD_AUD --> NORM

    NORM --> SPLIT["Stage 3 : Separation Main Droite / Main Gauche"]
    SPLIT --> STORE[("SongDocument canonique stocke en IndexedDB")]
    STORE --> FIT["Stage 4 : Smart Fit dynamique (88 touches 1:1 vs 61 touches 36..96)"]
```

### 4.2 Détails par famille d'adaptateurs

1. **Adaptateurs symboliques (`packages/music-core`) :**
   - **`.mid` / `.midi` / `.kar` :** Lecture via `@tonejs/midi`. Fusion propre des événements `NoteOn`/`NoteOff`, exclusion automatique de la piste percussions (Canal MIDI 10 / index 9), préservation du `CC64` (sustain). Si le fichier contient exactement 2 pistes piano, affectation directe par tessiture moyenne (`piste aigue -> R`, `piste grave -> L`).
   - **`.musicxml` / `.xml` / `.mxl` :** Décompression ZIP en mémoire pour `.mxl` (via `fflate`), lecture ordonnée XML (`fast-xml-parser` en mode `preserveOrder`) des balises `<part>`, `<measure>`, `<divisions>`, `<staff>` (`1` = Main Droite, `2` = Main Gauche), `<tie>` (fusion des notes liées en une seule tenue continue !) et extraction des `<fingering>` éventuels. Calcul précis des temps absolus en ms à partir des changements de `<sound tempo="...">`. *(Pas de `libmscore`/`webmscore` GPLv3 afin de préserver une base 100 % MIT/Apache-2.0.)*
   - **`.abc` :** Parseur ABC pur TypeScript sans dépendance DOM (extraction armure, métrique, tempo `Q:`, voix `V:`, altérations, accords, durées).

2. **Adaptateurs Audio → MIDI (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`) :**
   - *Conformité légale :* Aucune intégration de rippers/extracteurs Spotify, Deezer ou YouTube (protection DRM et CGU incompatibles avec un projet distribué ou commercial) ; traitement uniquement de fichiers audio locaux fournis par l'utilisateur.
   - **Moteur Navigateur (défaut zéro-serveur) :** Décodage audio natif via `AudioContext.decodeAudioData()` puis ré-échantillonnage à `22 050 Hz` mono dans un **Web Worker** exécutant `@spotify/basic-pitch` (modèle léger, adapté aux extraits piano solo `< 60 s`).
   - **Moteur Haute Fidélité optionnel (`services/converter`, FastAPI Python) :** Pour les morceaux polyphoniques riches ou contenant voix/batterie/orchestre :
     1. *Séparation de sources* optionnelle (`Demucs` modèle `htdemucs_6s` qui isole la piste `piano` / `other` de la batterie et du chant).
     2. *Transcription dédiée piano* (`piano_transcription_inference` de ByteDance ou `basic-pitch`) offrant une estimation précise de la vélocité et de la pédale de sustain.
   - **Post-traitement intelligent (`packages/music-core`) :**
     - Suppression des micro-artefacts (`durationMs < 45 ms` ou probabilité `< seuil`).
     - Fusion des répétitions parasites d'une même note espacées de `< 25 ms` (effet de résonance).
     - Quantification optionnelle sur grille (`1/8`, `1/16`, ou *Off* pour préserver le rubato humain) et estimation du BPM dominant.

3. **Algorithme de séparation automatique Main Droite / Main Gauche :**
   - Conservé tel quel si le format source fournit déjà `staff 1/2` (MusicXML) ou deux pistes piano distinctes.
   - Sinon, exécution d'un algorithme à coût minimal (programmation dynamique légère) évaluant chaque accord/fenêtre temporelle :
     - Pivot nominal : `C4` (MIDI `60`).
     - Contrainte d'empan humain : les notes assignées à une même main dans une fenêtre de `60 ms` ne doivent pas dépasser un intervalle de `13` demi-tons (une neuvième) ; si un accord s'étale davantage, la séparation glisse dynamiquement pour éviter les croisements de mains impossibles.
     - Continuité mélodique : pénalisation des sauts brusques d'assignation entre notes consécutives proches.

### 4.3 Algorithme *Smart Fit* (Adaptation non-destructive 61 touches)

Exécuté à la volée lorsque le profil actif a une plage restreinte (`Startone MK-300`, `min = 36 [C2]`, `max = 96 [C7]`) :
1. **Inspection d'amplitude :** Calcul de `[songMin, songMax]` sur l'ensemble des notes du `SongDocument`.
2. **Cas 1 — Tout rentre (`songMin >= 36 && songMax <= 96`) :** Mapping 1:1 sans aucune modification.
3. **Cas 2 — Transposition globale d'octave possible (`songMax - songMin <= 60`) :** Si un décalage entier d'octaves (`±12` ou `±24` demi-tons) fait rentrer 100 % des notes dans `36..96` (ex. un morceau descendant jusqu'en `G1 = 31` et plafonnant à `G5 = 79` est simplement monté de `+12`), l'app applique ce décalage global uniforme (préservant parfaitement tous les accords et renversements).
4. **Cas 3 — Repli intelligent à l'octave (*Smart Octave Fold*) :** Si l'étendue dépasse 5 octaves, chaque note individuelle hors plage est ramenée dans la première octave disponible en conservant sa **classe de hauteur (`midi % 12`)** :
   - Si `midi < 36` : `target = 36 + ((midi - 36) % 12)` (ou boucle `+12` jusqu'à `>= 36`).
   - Si `midi > 96` : boucle `-12` jusqu'à `<= 96`.
   - **Anti-collision :** Si la note cible est déjà jouée au même instant (`± 30 ms`) dans le morceau, la note repliée est marquée comme *doublure absorbée* pour éviter de déclencher deux `NoteOn` impossibles sur la même touche physique en mode *Wait-for-me*.

---

## 5. Protocole temps réel `App ↔ ESP32-S3`

### 5.1 Découverte, réseau Android (LNA) et plan de contrôle (HTTP REST / JSON)
- **mDNS & Secours IP :** Chaque boîtier s'annonce sur le réseau domestique sous un nom dédié (`http://piano-startone.local`, `http://piano-yamaha.local`), avec saisie d'adresse IP locale mémorisée en fallback si mDNS est bloqué sur Android.
- **Compatibilité Android Chrome (HTTPS ↔ LAN / LNA) :** WebMIDI et les APIs PWA exigent `https://` (ou `localhost`), tandis que l'ESP32 expose `ws://` sur le réseau local. Sur Chrome Android récent, cela déclenche les règles **Local Network Access (LNA)** : l'application intègre un écran d'aide guidant l'utilisateur pour autoriser **« Appareils à proximité »** dans les paramètres Chrome Android.
- **Endpoints REST principaux :**
  - `GET /api/status` : Version firmware, modèle carte, `rssi`, mémoire libre (SRAM/PSRAM), mode actif (`bridge` | `usb_host`), état USB-MIDI (`connected`, `deviceName`), estimation courant mA en cours, partition OTA active.
  - `GET /api/profile` & `POST /api/profile` : Lecture/sauvegarde persistante (NVS) du `HardwareProfile` (`ledCount`, `ledStart`, `ledEnd`, `reversed`, `dataPin`, `maxBrightnessPct`, `maxCurrentMa`, `midiRange`).
  - `POST /api/calibrate/preview` : Allume une unique LED repère à un index donné (pour l'assistant 2 clics) en passant par le `LedPowerLimiter`.
  - `POST /api/ota` : Réception streaming d'un binaire `.bin` avec vérification taille/checksum et marquage de test post-reboot.

### 5.2 Plan de données temps réel (WebSocket binaire `ws://<host>/ws`)
Pour garantir une latence `< 15–20 ms`, le socket utilise `TCP_NODELAY = true` et échange des trames binaires compactes (Little-Endian) précédées d'un en-tête minimal de **4 octets** : `[opcode: u8][seq: u8][payloadLen: u16]`.

| Opcode | Nom | Direction | Taille Payload | Usage & Sémantique |
| :--- | :--- | :--- | :--- | :--- |
| **`0x01`** | `FRAME_RGB_FULL` | App → ESP32 | `3 × N` octets *(max 528 o pour 176 LEDs)* | Trame complète RGB de tout le ruban (utilisée à l'init, en calibration ou en mode arc-en-ciel continu). Tient dans **1 seul paquet MTU Wi-Fi**. |
| **`0x02`** | `FRAME_RGB_SPARSE` | App → ESP32 | `1 + 4 × K` octets *(count + [idx: u8, R, G, B])* | Mise à jour différentielle des `K` seules LEDs modifiées (ex. 2 à 10 LEDs lors d'un accord). Ultra-léger (~10–40 octets). |
| **`0x03`** | `NOTE_STATE_EVENT` | App → ESP32 | `6 × M` octets *([midi: u8, role: u8, R, G, B, flags])* | Envoi sémantique des notes actives (MD/MG/Erreur/Guide) ; l'ESP32 réalise lui-même le mapping calibration et les fondus fluides à **120 Hz** sur Core 1. |
| **`0x04`** | `MIDI_UPSTREAM` | ESP32 → App | `4 + 3` octets *(relTimeMs: u32, status, data1, data2)* | *(Mode 2)* Événement MIDI capté sur le port `USB OTG` de l'ESP32 (Startone ou DOREMiDi) et relayé à la Web App. |
| **`0x05`** | `MIDI_DOWNSTREAM` | App → ESP32 | `3` octets *(status, data1, data2)* | *(Mode 2)* Événement MIDI envoyé par la Web App vers l'ESP32 pour faire sonner les haut-parleurs du piano via USB-OTG. |
| **`0x06`** | `HEARTBEAT_SYNC` | Bidirectionnel | `8` octets *(clientTs: u32, serverTs: u32)* | Mesure de latence aller-retour (RTT) et maintien du *watchdog* de sécurité LED (timeout `3000 ms`). |

---

## 6. Architecture interne du Firmware ESP32-S3

Le microcontrôleur **`ESP32-S3-DevKitC-1 N16R8`** dispose d'un processeur Dual-Core Xtensa LX7 à 240 MHz, de 16 Mo de Flash et de 8 Mo d'Octal PSRAM. L'architecture FreeRTOS isole strictement les tâches réseau non-déterministes de l'exécution temps réel MIDI/LED.

```mermaid
flowchart TB
    subgraph CORE0["Core 0 - PRO_CPU (Reseau & Services)"]
        WIFI["Wi-Fi STA/AP + mDNS"]
        HTTP["AsyncHTTP + WS Server (TCP_NODELAY)"]
        OTA["Gestionnaire OTA (ota_0 / ota_1 + Rollback)"]
        BLE["Option Phase 5 : BLE-MIDI / rtpMIDI"]
        HTTP --> WIFI
        OTA --> HTTP
    end

    subgraph IPC["Memoire partagee sans blocage"]
        RB1["RingBuffer / Queue Atomique (App -> LEDs)"]
        RB2["RingBuffer MIDI Upstream (OTG -> WS)"]
    end

    subgraph CORE1["Core 1 - APP_CPU (Temps reel deterministe)"]
        USB["USB Host MIDI Driver (TinyUSB OTG GPIO 19/20)"]
        ANIM["Moteur LED 120 Hz + Mapping Calibration + Fade"]
        PWR["LedPowerLimiter (Plafond 35-50 pct & Budget <= 850-1000 mA)"]
        RMT["Peripherique RMT + DMA -> GPIO 4 (WS2812B)"]
        STAT["LED Etat Carte (GPIO 48 / 38)"]

        USB --> ANIM
        ANIM --> PWR
        PWR --> RMT
    end

    HTTP --> RB1
    RB1 --> ANIM
    USB --> RB2
    RB2 --> HTTP
```

### Points critiques d'implémentation embarquée
1. **RMT + DMA sur `GPIO 4` :** L'ESP32-S3 supporte le DMA sur le canal RMT ; cela garantit que les impulsions 800 kHz très strictes du `WS2812B` ne sont jamais corrompues lors des pics d'émission Wi-Fi sur Core 0.
2. **Gestion PSRAM OPI (8 Mo) :** Activée dans la configuration de build (`BOARD_HAS_PSRAM` + mode `opi`), utilisée pour les buffers de réception OTA, le stockage temporaire d'animations complexes et le futur cache de séquences autonomes, tout en laissant les buffers critiques RMT et queues d'interruptions en SRAM interne rapide.
3. **Sécurité LED intégrée dès le boot :** Au démarrage, seule la LED d'état embarquée (`GPIO 48` / `GPIO 38`) signale l'état Wi-Fi (ambre = portail config, bleu = connexion, vert = prêt) ; le ruban externe reste éteint puis joue un court balayage doux à 20 % de luminosité borné par `LedPowerLimiter`.

---

## 7. Choix technologiques retenus & Alternatives évaluées (voir [ADR 0001](adr/0001-tech-stack.md))

| Couche | Technologie retenue | Licence | Alternatives écartées | Justification technique & juridique |
| :--- | :--- | :---: | :--- | :--- |
| **Monorepo** | **`pnpm` (v11+) workspaces** + **`TypeScript 6.0`** | MIT / Apache-2.0 | npm workspaces, TS 7.0 Go | `pnpm` bloque les scripts `postinstall` par défaut (sécurité *supply-chain*) et isole strictement les dépendances ; TS 6.0 garantit 100 % de compatibilité `typescript-eslint`. |
| **Frontend Web** | **React 19.3 + Vite 8.3 + Tailwind CSS v4.3 + Zustand 5.1** | MIT | Svelte 5, Vue 3 | SPA 100 % client-side (non exposée aux CVEs RSC de React 19), Vite 8/Rolldown ultra-rapide, Tailwind v4 (cible Android Chrome ≥ 111). |
| **Rendu Cascade & Simulateur** | **HTML5 Canvas 2D** (couche dynamique 60 FPS pré-allouée) | Natif | WebGL/PixiJS, SVG/DOM | Rendu déterministe 60 FPS de 100–200 notes + 176 LEDs sans charge GPU excessive ni surcoût de bundle. |
| **Audio Web** | **WebAudio API + `smplr`** + synthé WebAudio fallback intégré | MIT | Tone.js pur | `smplr` (`SplendidGrandPiano`) assure un piano acoustique réaliste dès le chargement avec repli synthé polyphonique local 100 % hors-ligne. |
| **Parsers Symboliques** | `@tonejs/midi` + `fflate` + `fast-xml-parser` + parseur ABC pur TS | **MIT** | `webmscore`/`libmscore` (GPLv3), `abcjs` (DOM) | Base 100 % MIT compatible open-source ET commercialisation, testable en Node pur sans DOM dans `music-core`. |
| **Transcription Audio → MIDI** | **Hybride :** `@spotify/basic-pitch` (WebWorker) + **`services/converter`** (`Demucs` + `piano_transcription_inference`) | Apache-2.0 / MIT | Rippers Spotify/YouTube (illégaux) | Zéro serveur pour courts extraits piano solo ; option haute fidélité sur PC/serveur pour MP3 complets multi-instruments. |
| **Détection Micro Acoustique (Phase 3/5)** | `AudioWorklet` DSP *score-informed* (Niveau 1) + streaming ONNX/`Basic Pitch` (Niveau 2) | **MIT / Apache-2.0** | Détecteur monophonique YIN pur, librairies GPL | Gère accords 2 mains et Safari iOS/iPadOS (`40–80 ms` en Niveau 1) sans modèle lourd ni dépendance copyleft. |
| **Firmware ESP32-S3** | **`ESP-IDF v5.x` pur (`idf.py`)** + `espressif/led_strip` (`with_dma = true`) + `esp_http_server` | **Apache-2.0** | PlatformIO + Arduino-ESP32 (`LGPL-2.1`), `NeoPixelBus` (`LGPL-3.0`), `pioarduino` | Zéro contrainte LGPL pour distribution commerciale, pilote RMT+DMA natif anti-scintillement Wi-Fi, OTA rollback & TinyUSB officiels. |
