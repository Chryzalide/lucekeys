# AGENTS.md — Règles d'ingénierie, invariants matériels et workflows

Ce document définit les règles impératives, les contraintes matérielles non négociables et les conventions de développement applicables à l'ensemble du dépôt **`lucekeys`** (**LuceKeys** — développeurs humains et agents IA).

> **État actuel du dépôt :** **Phase 2 implémentée et validée sur matériel (Startone MK-300 + `ESP32-S3-DevKitC-V1.0 N16R8`)** et **PWA `https://app.lucekeys.com` déployée en HTTPS sur VPS** — Monorepo TypeScript complet (`shared-protocol`, `music-core`, `apps/web` PWA avec Simulateur LED, WebMIDI, client WebSocket `Esp32LedSink` avec `targetAddressSpace: 'local'`, calibration 2 clics et OTA) et firmware `ESP-IDF v5.4.1` (`firmware/esp32s3`) compilé/flashé via Docker avec ruban `WS2812B` fonctionnel en direct depuis le PC. Prochain chantier prioritaire : vitrine `lucekeys.com` (`Chryzalide/lucekeys-site`) + durcissement proxy VPS ([ADR 0002](docs/adr/0002-brand-deployment-and-open-core.md)), suivi de la Phase 3 incluant le **Mode 3 Micro Piano Acoustique** ([ADR 0003](docs/adr/0003-acoustic-piano-mic-mode.md)). Tout développement doit respecter strictement les invariants ci-dessous et la politique de licences permissives ([ADR 0001](docs/adr/0001-tech-stack.md), [ADR 0002](docs/adr/0002-brand-deployment-and-open-core.md) et [ADR 0003](docs/adr/0003-acoustic-piano-mic-mode.md)).

---

## 1. Vue d'ensemble du monorepo et index documentaire

```text
lucekeys/
├── AGENTS.md                   # (Ce fichier) Règles strictes, invariants ESP32-S3 et workflows
├── README.md                   # Portail d'accueil et démarrage rapide
├── docs/
│   ├── PRD.md                  # Spécifications produit, personas, cas d'usage, exigences F & NF
│   ├── ARCHITECTURE.md         # Architecture système, SongDocument, pipeline multi-formats, protocole WS
│   ├── HARDWARE.md             # BOM exacte, câblage sans soudure 2 pianos, sécurité 5V, dépannage OTG
│   ├── ROADMAP.md              # Plan incrémental par phases testables (Web App + Simulateur dès Phase 1)
│   ├── adr/                    # Architecture Decision Records (à alimenter dès la Phase 1)
│   └── research/               # Notes d'expérimentation et benchmarks (transcription IA, latence)
├── packages/
│   ├── shared-protocol/        # Source unique de vérité : schémas TypeScript/JSON & opcodes binaires
│   └── music-core/             # Logique musicale pure (parsers symboliques, Smart Fit, split MD/MG)
├── apps/
│   └── web/                    # Web App PWA (Canvas 60 FPS, Simulateur LED, WebAudio, WebMIDI, UI)
├── services/
│   └── converter/              # Microservice Python optionnel (Audio→MIDI haute fidélité, OMR futur)
├── firmware/
│   └── esp32s3/                # Firmware ESP32-S3-DevKitC-1 N16R8 (RMT+DMA, WS, USB-OTG Host, OTA)
└── assets/
    └── demo-songs/             # Morceaux libres de droits et séquences de calibration
```

Avant toute modification dans un module, consulter les spécifications correspondantes :
- Produit & ergonomie (Mode Zen vs Mode Studio) : [docs/PRD.md](docs/PRD.md)
- Contrats de données & protocole temps réel : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Câblage physique, broches & sécurité électrique : [docs/HARDWARE.md](docs/HARDWARE.md)
- Jalons et critères d'acceptation : [docs/ROADMAP.md](docs/ROADMAP.md)

---

## 2. INVARIANTS MATÉRIELS CRITIQUES (RÈGLES ABSOLUES — NE JAMAIS VIOLER)

Le matériel déployé repose sur deux cartes **`ESP32-S3-DevKitC-1 N16R8`** (16 Mo Flash Quad/Octal selon module, **8 Mo Octal PSRAM / OPI PSRAM**, 2 ports USB-C `UART` et `USB OTG`) pilotant des rubans **`WS2812B 5V 144 LEDs/m`** (~122 LEDs sur le Startone MK-300 et ~176 LEDs sur le Yamaha Arius).

Toute violation des règles H1 à H4 ci-dessous peut provoquer un crash système, un *brownout* électrique, une perte d'accès à distance (piano de la mère) ou une détérioration matérielle.

### Règle H1 — Broches GPIO strictement interdites et broches sûres (`ESP32-S3-N16R8`)

| Broches | Usage interne réservé | Statut | Conséquence en cas de violation |
| :--- | :--- | :--- | :--- |
| **`GPIO 35, 36, 37`** | Bus **Octal PSRAM (`OPI PSRAM` 8 Mo)** | **STRICTEMENT INTERDIT** | Crash CPU immédiat (*Guru Meditation*), corruption PSRAM, blocage boot |
| **`GPIO 26 – 32`** | Bus Flash SPI interne (`SPI0/1`) | **STRICTEMENT INTERDIT** | Panique noyau immédiate, échec de lecture Flash |
| **`GPIO 19, 20`** | Contrôleur natif **USB OTG** (`D-`, `D+`) | **STRICTEMENT INTERDIT** | Perte complète du Mode 2 (USB-MIDI Host) |
| **`GPIO 43, 44`** | `UART0` (`TX0` / `RX0`, port USB-C `UART/COM`) | **STRICTEMENT INTERDIT** | Perte des logs série et blocage du flashage UART |
| **`GPIO 0, 3, 45, 46`** | *Strapping pins* de boot (`GPIO 45` fixe `VDD_SPI`) | **INTERDIT pour le ruban LED** | Échec de démarrage ou mauvais mode de boot si tiré à la masse/VCC |
| **`GPIO 48`** *(V1.0 reçue `RGB@IO48`)* / `GPIO 38` | LED RGB embarquée sur DevKitC-1 (V1.0 reçue = `48`, v1.1 = `38`) | **État interne uniquement** | Conflit avec le driver d'état Wi-Fi/MIDI ; ne jamais y brancher le ruban externe |
| **`GPIO 4`** *(défaut)* | Signal **`DATA` (`DIN`)** du ruban WS2812B | **AUTORISÉ (RECOMMANDÉ)** | Alternatives sûres configurables uniquement : **`GPIO 5`** ou **`GPIO 18`** |

**Contrainte d'implémentation driver LED :**
- Le signal `WS2812B` sur `GPIO 4` (ou `5` / `18`) **DOIT** être généré via le périphérique matériel **RMT + DMA** de l'ESP32-S3 (ou `I2S`/LCD DMA dédié), jamais par *bit-banging* logiciel CPU, afin d'empêcher tout scintillement (*flicker*) durant les interruptions Wi-Fi / BLE / USB.

### Règle H2 — Sécurité courant 5V & Anti-Brownout obligatoire

Les rubans sont alimentés sans soudure depuis le rail **`5V`** de la carte `ESP32-S3-DevKitC-1` (en aval de la diode Schottky de protection de la carte, alimentée par un chargeur secteur USB-A 5V 2A–3A).
À pleine puissance blanche (`#FFFFFF` 100 %), 176 LEDs WS2812B consommeraient **> 8,8 A** (176 × 50 mA) — ce qui détruirait la piste 5V / diode de la carte ou ferait rebooter instantanément l'ESP32 par chute de tension (*brownout*).

**Obligations non contournables dans le firmware (`firmware/esp32s3`) :**
1. **Couche HAL LED unique :** Aucune tâche, route HTTP, handler WebSocket ou animation de boot ne doit appeler directement la bibliothèque LED sans passer par le module de sécurité `LedPowerLimiter`.
2. **Plafond de luminosité dur :**
   - Luminosité par défaut au démarrage : **`35 %` (`90 / 255`)**.
   - Plafond absolu configurable via l'UI/API en alimentation USB carte : **`50 %` (`128 / 255`)** maximum (toute valeur supérieure reçue par API/NVS doit être bornée silencieusement avec log d'avertissement).
3. **Limiteur dynamique de budget courant avant CHAQUE `show()` :**
   - Budget courant ruban par défaut : **`850 mA`** (plafond configurable maximal absolu : **`1000 mA`**), ce qui réserve une marge sûre pour l'ESP32-S3 en Wi-Fi actif (~250–350 mA), le courant de repos des 176 puces WS2812B (~125 mA) et l'interface MIDI (`DOREMiDi MTU-11`).
   - Avant chaque rafraîchissement physique, calculer le courant estimé de la trame (`sum(R+G+B)` pondéré + courant de repos) ; si le total dépasse le budget, appliquer un facteur d'échelle uniforme `scale < 1.0` sur tous les pixels dans `LedPowerLimiter` avant d'envoyer les pixels au driver officiel **`espressif/led_strip` (ESP-IDF v5.x, `with_dma = true` sur RMT)**.
4. **Interdictions & Watchdog d'extinction :**
   - Interdire toute animation de test ou de boot allumant l'ensemble du ruban en blanc pur `#FFFFFF` à forte intensité.
   - Implémenter un *watchdog* d'inactivité : si la connexion WebSocket est perdue en Mode 1 (hors mode autonome actif), déclencher une extinction progressive (*fade-out*) après **3 secondes** sans trame ni `HEARTBEAT_SYNC`.

### Règle H3 — Continuité OTA & Anti-Brick (Déploiement distant Yamaha Arius)

Le boîtier du Yamaha Arius est installé chez la mère du créateur et doit pouvoir être mis à jour à distance par Wi-Fi sans intervention physique sur le port `UART/COM`.
- **Table de partitions Flash 16 Mo obligatoire :** Utiliser un partitionnement **double OTA** (`ota_0` + `ota_1` de taille égale ≥ 3 Mo chacune + partition `nvs` + partition `coredump` + `littlefs` pour config/cache).
- **Validation & Rollback automatique (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`) :** Tout nouveau firmware flashé en OTA doit s'auto-valider (`esp_ota_mark_app_valid_cancel_rollback()`) uniquement après connexion Wi-Fi réussie et initialisation saine du driver LED + serveur HTTP (sous 15 s). En cas d'échec ou de *bootloop*, le bootloader bascule automatiquement sur l'image précédente fonctionnelle.
- **Rétrocompatibilité NVS/JSON :** Tout champ ajouté à `HardwareProfile` en NVS/LittleFS doit avoir une valeur par défaut sûre afin qu'une mise à jour OTA n'efface jamais la calibration du piano ni les identifiants Wi-Fi existants.

### Règle H4 — Support obligatoire des transports multi-modes (Simulateur, Mode 1, Mode 2, Mode 3 Micro)

Toute fonctionnalité d'apprentissage de la Web App (`apps/web`) doit rester **indépendante du transport matériel** et passer exclusivement par les interfaces abstraites `IMidiTransport` et `ILedSink` :
- **Mode 0 (Simulateur pur) :** Fonctionne sans aucun matériel ni adaptateur MIDI (clavier virtuel + simulateur ruban LED 122/176 LEDs).
- **Mode 1 (WebMIDI Bridge) :** Piano branché en USB-C sur PC/Tablette → WebMIDI navigateur → trames WebSocket binaires vers l'ESP32-S3 (prioritaire Phases 1–2, zéro dépendance à l'alimentation `VBUS` du port USB-OTG).
- **Mode 2 (ESP32-S3 USB-MIDI Host autonome) :** Piano branché sur le port `USB OTG` de l'ESP32-S3 → allumage LED local + relais WebSocket bidirectionnel vers la Web App (indispensable pour tablettes/iPad dépourvus de WebMIDI).
- **Mode 3 (Micro Piano Acoustique, Phase 3+) :** Capture audio navigateur via `AcousticMicTransport` implémentant `IMidiTransport` (`AudioWorklet` DSP *score-informed* en V1 puis IA polyphonique en V2, voir [ADR 0003](docs/adr/0003-acoustic-piano-mic-mode.md)) — permet l'apprentissage sur tout piano acoustique (non électronique) ainsi que sur Safari iOS/iPadOS sans câble MIDI.

---

## 3. Conventions d'architecture et standards de code

### 3.1 Source unique de vérité et découplage
- **Contrats partagés (`packages/shared-protocol`) :** Tous les schémas de données (`SongDocument`, `HardwareProfile`, `CalibrationConfig`, `ILibraryStorage`, `ISyncAdapter`, trames binaires WebSocket et messages JSON de contrôle) sont définis à un seul endroit et validés au runtime (ex. Zod côté TS, validation stricte côté Python/C++). Ne jamais dupliquer ces types dans `apps/web`.
- **Cœur musical pur (`packages/music-core`) :** Toute logique d'import (`.mid`, `.kar`, `.musicxml`, `.mxl`, `.abc`, `.lucekeys.json`), de séparation Main Droite / Main Gauche, de quantification, d'évaluation pédagogique (*Wait-for-me*, boucle A–B) et de *Smart Fit* 61/88 touches doit être écrite en TypeScript pur **sans aucune dépendance DOM, Canvas, React ou WebMIDI**, afin d'être testable à 100 % en environnement Node/Vitest.
- **Non-destructivité du *Smart Fit* :** L'adaptation d'un morceau 88 touches pour le profil Startone 61 touches (`MIDI 36..96`) est une **transformation de lecture/rendu** (ou une vue dérivée mémorisée à côté des notes sources). Elle ne doit jamais écraser les hauteurs originales dans le `SongDocument` stocké en bibliothèque.

### 3.2 Performance temps réel (Web 60 FPS & Firmware déterministe)
- **Web App (`apps/web`) :**
  - Dans la boucle `requestAnimationFrame` du visualiseur cascade + simulateur LED, éviter toute allocation d'objets/tableaux par frame (pré-allouer les buffers et utiliser des `TypedArray` / `Uint8Array` pour l'état LED).
  - Les imports lourds (décompression `.mxl`, parsing volumineux, inférence audio `Basic Pitch`) doivent s'exécuter dans des **Web Workers** afin de ne jamais figer l'interface ni l'audio.
  - Utiliser `AudioContext.currentTime` (horloge audio matérielle) comme horloge maître pendant la lecture audio, et non `Date.now()`.
- **Firmware (`firmware/esp32s3`) :**
  - `TCP_NODELAY` activé sur le serveur WebSocket pour éliminer le délai d'algorithme de Nagle sur les trames courtes de notes.
  - Séparation stricte FreeRTOS : **Core 0** dédié au réseau (Wi-Fi, AsyncWebServer, WebSocket, OTA, mDNS) ; **Core 1** dédié au temps réel déterministe (USB-OTG MIDI Host, moteur d'interpolation LED 120 Hz, `LedPowerLimiter`, sortie RMT+DMA).
  - Aucune allocation dynamique (`malloc`/`new`/`String` concaténation) dans les boucles temps réel sur Core 1.
  - Placer les gros tampons (buffer de réception OTA, cache de morceaux autonomes, trames d'animation précalculées) en **Octal PSRAM** (8 Mo disponibles), tout en gardant les buffers DMA critiques et ISR en SRAM interne.

### 3.3 Ergonomie duale (Persona Maman vs Persona Admin)
- Toute nouvelle fonctionnalité exposée dans l'interface utilisateur doit respecter le cloisonnement entre :
  - **Mode Zen (défaut sur le Yamaha Arius) :** Cibles tactiles `>= 48x48 px`, libellés français clairs sans jargon MIDI/technique, 4 actions immédiates visibles (*Jouer*, *Wait-for-me*, *Main D / G / 2 mains*, *Tempo*), réglages matériels/calibration protégés contre les appuis accidentels.
  - **Mode Studio (Startone & Admin) :** Accès complet aux outils d'import avancé, inspecteur *Smart Fit*, calibration LED, moniteur de trames/latence/courant et déploiement OTA.

### 3.4 Langue, licences et style du dépôt
- **Licences permissives obligatoires (`MIT` / `Apache-2.0` / `BSD` / `ISC`) :** Ne jamais introduire de dépendance `GPL` (`libmscore`, `webmscore`) ni de librairie embarquée `LGPL` statique (`Arduino-ESP32`, `NeoPixelBus`) dans le cœur applicatif ou le firmware afin de préserver la liberté de distribution open-source et commerciale ([ADR 0001](docs/adr/0001-tech-stack.md)). Aucun extracteur/ripper Spotify, Deezer ou YouTube ne doit être intégré.
- Documentation, commentaires fonctionnels destinés aux utilisateurs et libellés d'interface par défaut : **français** (ou bilingue FR/EN via i18n structuré dès le départ dans `apps/web`).
- Identifiants de code, symboles, noms de fichiers, messages de commit et schémas techniques : **anglais** clair et cohérent (`camelCase` variables/fonctions TS, `PascalCase` types/composants, `snake_case` Python et champs protocolaires JSON/C++ si convention C++, ou mapping explicite documenté dans `shared-protocol`).
- Commits atomiques suivant *Conventional Commits* (`docs:`, `feat(music-core):`, `fix(firmware):`, `safety(led):`, etc.).

---

## 4. Workflows de développement, tests et validation

*(Les commandes exactes de la Phase 1 sont configurées dans `package.json` racine et les packages du monorepo ; celles des Phases 2+ suivront dans `firmware/esp32s3/CMakeLists.txt` et `services/converter/pyproject.toml`.)*

### 4.1 Pipeline Web & Logique Musicale (Phases 1+)
```bash
# Installation des dépendances du monorepo (Node 22 + pnpm 11)
pnpm install

# Vérification statique globale (types TS + lint)
pnpm typecheck
pnpm lint

# Tests unitaires complets (shared-protocol + music-core + web)
pnpm test

# Tests unitaires music-core seuls (parsers .mid/.mxl/.abc, split MD/MG, Smart Fit 61/88, Wait-for-me)
pnpm --filter @lucekeys/music-core test

# Lancement en développement local (Web App + Simulateur LED sans ESP32)
pnpm dev

# Build de production PWA
pnpm build
```

### 4.2 Pipeline Microservice Convertisseur Python (Phase 3+, optionnel)
```bash
cd services/converter
uv sync --dev
uv run pytest                  # Tests pipeline post-traitement, normalisation MIDI, endpoints FastAPI
uv run uvicorn app.main:app --reload --port 8000
```

### 4.3 Pipeline Firmware ESP32-S3 (`ESP-IDF v5.4+`, Phases 2+)
```bash
# Tests hôte C11 rapides (gcc natif : gpio_safety, LedPowerLimiter, led_mapping, ws_protocol)
bash firmware/esp32s3/scripts/test-host.sh

# Compilation reproductible via Docker (espressif/idf:v5.4.1) -> build/lucekeys.bin + build/lucekeys_merged.bin
bash firmware/esp32s3/scripts/build-docker.sh

# Premier flashage filaire OBLIGATOIRE sur le port USB-C marqué UART (gauche vue recto, pont CP2102 -> /dev/ttyUSB0)
bash firmware/esp32s3/scripts/flash-docker.sh /dev/ttyUSB0

# Mises à jour ultérieures sans fil (OTA Wi-Fi via l'API HTTP /api/ota ou via l'UI Réglages -> ESP32 & OTA)
curl -F "firmware=@firmware/esp32s3/build/lucekeys.bin" http://piano-startone.local/api/ota
```

---

## 5. Checklist de revue avant validation d'une tâche

Avant de considérer une PR ou une phase comme terminée, vérifier systématiquement :
1. **Sécurité Broches :** Aucun accès ou affectation à `GPIO 35, 36, 37`, `19, 20`, `26–32`, `43, 44`, `0, 3, 45, 46`, ni collision avec la LED interne `GPIO 48/38`.
2. **Sécurité Électrique :** Toute nouvelle animation ou commande LED passe par `LedPowerLimiter` (plafond luminosité ≤ 50 %, budget courant ≤ 1000 mA, défaut 850 mA / 35 %).
3. **Couverture 2 Pianos :** La fonctionnalité est testée avec le profil **Startone MK-300 (61 touches, MIDI 36–96, ~122 LEDs)** **ET** le profil **Yamaha Arius (88 touches, MIDI 21–108, ~176 LEDs)**.
4. **Mode 0 / Mode 1 / Mode 2 :** La Web App reste pleinement utilisable sur le simulateur sans ESP32 branché.
5. **Protection OTA :** Aucune régression du bootloader rollback ni rupture de compatibilité des paramètres NVS sauvegardés.
