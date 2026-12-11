# ROADMAP.md — Plan de Réalisation Incrémental & Jalons Testables

La feuille de route de **`LuceKeys`** est conçue pour **délivrer un outil utilisable et testable dès la Phase 1** (avant même de flasher le premier ESP32-S3) et pour isoler chaque niveau de risque matériel (électrique, Wi-Fi, transcription IA, USB-OTG).

---

## Vue d'ensemble de la progression

```mermaid
flowchart LR
    P1["Phase 1 : Web App + Simulateur LED + Formats symboliques"] --> P2["Phase 2 : Firmware ESP32-S3 + Securite 5V + Mode 1 Wi-Fi + OTA"]
    P2 --> P25["Chantier 2.5 : Vitrine lucekeys.com + Flasher + SSL"]
    P25 --> P3["Phase 3 : Transcription IA Audio vers MIDI + Mode Micro Acoustique V1 + Bibliotheque"]
    P3 --> P4["Phase 4 : Mode 2 USB-OTG Autonome + Deploiement Yamaha Maman"]
    P4 --> P5["Phase 5 : BLE-MIDI / rtpMIDI + OMR PDF/PNG + Micro IA Niveau 2"]
```

---

## Phase 1 — Fondations, Moteur Musical Symbolique & Web App + Simulateur LED
**Objectif :** Disposer d'une application web fluide, complète et testable immédiatement au clavier du PC ou en branchant le Startone/Yamaha en USB sur l'ordinateur (Mode 0 Simulateur & WebMIDI direct), **sans aucun ESP32 branché**.

### Livrables techniques
1. **Structuration du monorepo & outillage :**
   - Configuration `pnpm workspaces` + TypeScript strict + ESLint/Prettier + Vitest.
   - `packages/shared-protocol` : schémas `SongDocument` (v1), `HardwareProfile` pré-remplis (`Startone MK-300 - 61 touches`, `Yamaha Arius - 88 touches`), contrats `IMidiTransport` / `ILedSink`.
2. **Moteur musical pur (`packages/music-core`) :**
   - Adaptateurs symboliques haute fidélité : `.mid` / `.midi` / `.kar`, `.musicxml` / `.xml` / `.mxl`, `.abc`.
   - Export normalisé `.lucekeys.json` et `.mid` Type 1 propre.
   - Algorithme de séparation automatique Main Droite / Main Gauche + préservation des portées/doigtés natifs.
   - Algorithme non-destructif **Smart Fit 61 touches** (transposition globale ou repli d'octave intelligent + anti-collision).
   - Moteur pédagogique pur : *Wait-for-me* (fenêtre d'accord configurable), *Play-along* (tempo 25–200 %), mains séparées, boucle A–B.
3. **Web App (`apps/web`) :**
   - Visualiseur cascade de notes **Canvas 60 FPS** + clavier virtuel 61/88 touches + **Simulateur visuel du ruban LED (122 / 176 LEDs)** reproduisant exactement le rendu futur sur les touches blanches et noires.
   - Synthétiseur piano WebAudio (`smplr` / SoundFont + sustain `CC64`) avec sourdine par main et renvoi **MIDI Out** optionnel vers le piano.
   - Support natif **WebMIDI API** (on peut déjà jouer sur le Startone MK-300 ou le Yamaha Arius branché au PC/Android).
   - Double interface **Mode Zen** (simplifié, gros boutons tactiles) et **Mode Studio** (inspecteur *Smart Fit*, outils avancés).
   - Pack de **5 morceaux de démonstration libres de droits** dans `assets/demo-songs/` (incluant un morceau large amplitude 88 touches pour valider *Smart Fit*).

### Critères d'acceptation Phase 1
- [x] Les tests unitaires `packages/music-core` passent sur un corpus de fichiers `.mid`, `.mxl`, `.abc` (y compris vérification *Smart Fit* 61 vs 88 touches).
- [x] Glisser-déposer un `.mxl` ou `.mid` dans la Web App permet de le jouer en **Wait-for-me** avec le clavier réel (WebMIDI) ou la souris/clavier PC, en voyant le **Simulateur LED** s'illuminer à 60 FPS sans saccade.

---

## Phase 2 — Firmware ESP32-S3 Core, Sécurité Courant 5V & Mode 1 (Wi-Fi Bridge)
**Objectif :** Allumer les deux vrais rubans `WS2812B` sur les deux pianos **sans soudure**, avec une latence imperceptible via Wi-Fi (Mode 1), une protection anti-brownout inviolable et la mise à jour OTA opérationnelle.

### Livrables techniques
1. **Firmware `firmware/esp32s3` (`ESP-IDF v5.x` pur `Apache-2.0`) :**
   - Driver officiel `espressif/led_strip` (**RMT + DMA sur `GPIO 4`**) + indicateur d'état sur LED embarquée (`GPIO 48`/`38`), interdiction compilatoire/logique des broches réservées (`35, 36, 37`, etc.).
   - Couche obligatoire **`LedPowerLimiter`** : plafond défaut `35 %` (`50 %` max absolu) et budget dynamique `850 mA` (`1000 mA` max dur) avant chaque `show()`.
   - Portail Wi-Fi initial (AP captif) + mode Station + annonce mDNS (`piano-startone.local`, `piano-yamaha.local`) + aide connexion Chrome Android (`Local Network Access`).
   - Serveur HTTP + WebSocket binaire (`esp_http_server`, `TCP_NODELAY`) gérant `FRAME_RGB_FULL`, `FRAME_RGB_SPARSE`, `NOTE_STATE_EVENT`, `HEARTBEAT_SYNC` + *watchdog* fade-out 3 s.
   - Partitionnement double **OTA** (`ota_0`/`ota_1`) avec rollback automatique < 15 s.
2. **Intégration Web App (`apps/web`) :**
   - Implémentation réelle du transport WebSocket (`Esp32LedSink`), gestion reconnexion et mesure latence RTT.
   - **Assistant de calibration visuelle en 2 clics** (`led_start`, `led_end`, orientation, micro-trim, sauvegarde NVS sur l'ESP32).
   - **Mode Libre Réactif (*Artist*)** : couleurs par vélocité, traînée de fondu, arc-en-ciel, guide de gammes.
   - Onglet **Administration Matériel & OTA** dans le Mode Studio (statut ESP32, estimation courant mA en direct, téléversement OTA).

### Critères d'acceptation Phase 2
- [x] Firmware `ESP-IDF v5.4.1` compilé via Docker (`lucekeys.bin` + `lucekeys_merged.bin`), flashé sur `ESP32-S3-DevKitC-V1.0 N16R8` (`UART`/CP2102 `/dev/ttyUSB0`), 8 Mo Octal PSRAM vérifiés, et ruban `WS2812B` câblé sans soudure allumé en direct depuis le PC.
- [ ] Montage & calibration en 2 clics finalisés sur le Startone MK-300 (~122 LEDs) puis dupliqués sur le Yamaha Arius (~176 LEDs).
- [x] Déploiement HTTPS de `apps/web` (`ghcr.io/chryzalide/lucekeys-web`) sur `https://app.lucekeys.com` (VPS `51.91.159.180`, certificat Let's Encrypt `CN=app.lucekeys.com`, `HTTP/2 200`).
- [ ] Validation complète sur tablette Android (WebMIDI + permission réseau local LNA vers l'ESP32).
- [ ] Test de stress électrique en conditions réelles (`≤ 850–1000 mA`, **0 reboot**) et au moins une mise à jour OTA Wi-Fi réussie sans câble USB.

---

## Chantier prioritaire (Phase 2.5) — Site Vitrine `lucekeys.com`, Flasher 1-clic & Durcissement Proxy VPS
**Objectif :** Mettre en ligne directement la vitrine officielle [`https://lucekeys.com`](https://lucekeys.com) (`Chryzalide/lucekeys-site`) avec son propre certificat Let's Encrypt, offrir le flashage navigateur ESP Web Tools en 1 clic et sécuriser le reverse-proxy Nginx contre tout fallback SSL inter-domaines.

### Livrables techniques
1. **Dépôt vitrine (`github.com/Chryzalide/lucekeys-site`) :**
   - Vitrine produit claire (61 et 88 touches sans soudure, *Mode Zen* vs *Mode Studio*, présentation de la compatibilité future piano acoustique par micro).
   - Guide DIY pas-à-pas & BOM exacte (sans soudure), lien vers `https://app.lucekeys.com`, dépôt GitHub et soutien Ko-fi (`https://ko-fi.com/souryan`).
   - Flasher **ESP Web Tools (WebSerial)** 1-clic sur `/flash` servant `lucekeys_merged.bin` + `manifest.json` depuis `/firmware/` en même origine (artefacts issus des releases `v0.2.0` / `v0.3.0+` de `Chryzalide/lucekeys`).
2. **Conteneur & Reverse-Proxy VPS (`aopilot-proxy-nginx-1` / réseau `aopilot-public`) :**
   - Conteneur statique léger `lucekeys-site` (`nginx:1.27-alpine`, `read_only`, `mem_limit: 64m`, sans compilation sur le VPS).
   - Vhost dédié `/opt/aopilot-proxy/conf.d/lucekeys-site.conf` + certificat Let's Encrypt dédié (`/etc/letsencrypt/live/lucekeys.com/`) pour `lucekeys.com` et `www.lucekeys.com` (avec `Permissions-Policy: serial=(self)` sur `/flash`).
   - Durcissement catch-all `/opt/aopilot-proxy/conf.d/00-default-reject.conf` (`listen 443 ssl default_server;` + `ssl_reject_handshake on;`, après vérification qu'aucun autre `.conf` ne déclare déjà `default_server` sur `443`) pour empêcher toute fuite vers un autre domaine du VPS (ex. `datadosomething.com`), et alignement IPv4/IPv6 (`listen [::]`).

### Critères d'acceptation Chantier 2.5
- [x] `https://lucekeys.com` (`HTTP/2 200`) et `https://www.lucekeys.com` (`301` canonique → apex) répondent avec un certificat Let's Encrypt valide `CN=lucekeys.com`, et `00-default-reject.conf` rejette tout SNI inconnu (zéro fallback sur `datadosomething.com` ; IPv4 actif, aucun enregistrement `AAAA`).
- [x] La page `/flash` embarque ESP Web Tools localement avec `Permissions-Policy: serial=(self)` et sert `manifest.json` + `lucekeys_merged.bin` en même origine sans erreur CORS *(vérifié en production via `scripts/verify-vps.sh` ; flashage physique USB-C `UART` à revalider au prochain branchement)*.
- [x] Aucun vhost ni service existant sur le VPS n'est perturbé (`https://app.lucekeys.com` vérifié en `HTTP/2 200`).

---

## Phase 3 — Pipeline IA Audio → MIDI, Mode Piano Acoustique (Micro V1) & Bibliothèque Enrichie
**Objectif :** Permettre d'importer n'importe quel fichier audio (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`) pour le transformer en morceau jouable sous les LEDs, et rendre l'application utilisable sur un **piano acoustique (non électronique)** ainsi que sur **Safari iOS/iPadOS** via le micro.

### Livrables techniques
1. **Moteur Audio navigateur (`apps/web` + Web Worker) :**
   - Intégration de `@spotify/basic-pitch` dans un Web Worker (décodage audio + ré-échantillonnage 22,05 kHz sans bloquer l'UI).
   - Barre de progression claire et exécution 100 % locale sans serveur requis pour les pistes piano solo.
2. **Microservice optionnel haute fidélité (`services/converter`) :**
   - API Python `FastAPI` gérée avec `uv` (et `Dockerfile` optionnel) embarquant séparation de source (`Demucs`) + transcription spécialisée piano (`piano_transcription_inference` / `basic-pitch`).
   - Détection automatique par l'app Web de la disponibilité du service local (ou bascule transparente sur le moteur navigateur).
3. **Post-traitement & Éditeur léger post-transcription :**
   - Filtrage des notes parasites (`duration < 45 ms`, seuil de confiance), fusion des rebonds, quantification ajustable (`off`, `1/8`, `1/16`), réglage interactif du pivot de séparation MD/MG et ré-assignation ponctuelle de main.
4. **Bibliothèque personnelle complète (`IndexedDB`) :**
   - Sauvegarde locale persistante, recherche, favoris, suivi de progression (% précision, meilleur tempo maîtrisé), export/import `.lucekeys.json` pour transférer facilement des morceaux préparés sur PC vers la tablette de ma mère.
5. **Mode 3 — Piano Acoustique via Micro navigateur (Niveau 1 DSP guidé par la partition, voir [ADR 0003](adr/0003-acoustic-piano-mic-mode.md)) :**
   - Implémentation `AcousticMicTransport` derrière `IMidiTransport` utilisant un `AudioWorklet` (FFT/CQT + *spectral flux* + profil d'harmoniques) ciblant les `expectedNotes` de `PracticeEngine` (`40–80 ms` de latence, 100 % MIT, compatible Chrome & **Safari iOS/iPadOS**).
   - Capture `getUserMedia` brute (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`), auto-mute automatique du synthé local (`audioMuted = true`, casque optionnel) et politique de tolérance acoustique dans `PracticeEngine` (anti-faux-positifs voix/résonances, tolérance d'accordage `±35 cents` / calibration rapide `A4 = 440–442 Hz`).

### Critères d'acceptation Phase 3
- [ ] Import d'un `.mp3` de piano complet produisant un `SongDocument` propre avec séparation Main Droite / Main Gauche et export `.mid` valide.
- [ ] Le même morceau transcrit est immédiatement jouable sur le Yamaha 88 touches ET adapté automatiquement par *Smart Fit* sur le Startone 61 touches.
- [ ] Sur un piano acoustique (droit ou à queue, sans câble MIDI), jouer un morceau simple puis des accords de 3 à 5 notes en *Wait-for-me* fonctionne via le micro sur tablette/smartphone (Android et iPadOS) sans auto-déclenchement par les haut-parleurs.

---

## Phase 4 — Mode 2 Autonome (ESP32 USB-MIDI Host) & Déploiement « Clé en main » Piano Maman
**Objectif :** Rendre le piano totalement autonome vis-à-vis du PC/câble vers la tablette : le piano se branche directement sur l'ESP32-S3, les LEDs réagissent dès l'allumage même tablette éteinte, et l'iPad/tablette se connecte uniquement en Wi-Fi.

### Livrables techniques
1. **Pile USB-OTG MIDI Host (`firmware/esp32s3`, Core 1) :**
   - Support natif Class-Compliant USB-MIDI via `GPIO 19/20` (Startone MK-300 USB-B et interface `DOREMiDi MTU-11` sur Yamaha Arius), avec solution alimentation `VBUS` validée (câble OTG en Y ou pontet selon matériel).
   - Mode **Autonome Instantané** sur l'ESP32 : au simple allumage du piano (même sans Web App ouverte), le ruban joue l'effet *Mode Libre Réactif* sélectionné à < 5 ms de latence.
   - Relais WebSocket bidirectionnel `0x04 MIDI_UPSTREAM` / `0x05 MIDI_DOWNSTREAM` permettant à **Safari iPadOS / iOS** et tout navigateur sans WebMIDI de faire du *Wait-for-me* et du retour audio sur le piano !
2. **Validation ergonomique finale en conditions réelles (Persona Maman) :**
   - Installation définitive et propre sur le Yamaha Arius (protection placage bois + routage discret des câbles + étiquetage des prises).
   - Configuration PWA en écran d'accueil sur la tablette du salon en **Mode Zen** verrouillé.
   - Test d'usage réel complet sans aucune intervention technique de l'administrateur.

### Critères d'acceptation Phase 4
- [ ] Allumer le Yamaha Arius illumine les touches jouées en < 10 ms même avec le Wi-Fi/tablette éteints.
- [ ] Sur tablette (Android ou iPad), lancer un morceau en *Wait-for-me* fonctionne uniquement par Wi-Fi sans aucun câble relié à la tablette.
- [ ] Validation complète d'une séance d'apprentissage par la mère en autonomie.

---

## Phase 5 — Extensions & Interopérabilité Avancée
**Objectif :** Ouvrir l'écosystème matériel aux logiciels tiers et étendre l'import aux partitions imagées.

### Pistes d'évolution priorisées
1. **Interopérabilité MIDI sans fil standard sur ESP32-S3 :**
   - Service **BLE-MIDI** (Bluetooth Low Energy MIDI) pour connexion directe depuis iPad/Android/macOS.
   - Service **rtpMIDI (AppleMIDI)** sur Wi-Fi pour recevoir directement les sorties LED de logiciels tiers comme Synthesia.
2. **Module OMR (Optical Music Recognition) dans `services/converter` :**
   - Connecteur `ISheetMusicOmrAdapter` pour convertir des partitions `.pdf` ou photos `.png`/`.jpg` en `.musicxml`, injectées automatiquement dans le pipeline Symbolique existant.
3. **Pédagogie avancée :**
   - Suggestions automatiques de doigtés par programmation dynamique sur les morceaux qui n'en ont pas.
   - Effets lumineux réactifs avancés, statistiques de pratique hebdomadaires et synchronisation locale directe PC ↔ Tablette pour pousser de nouveaux morceaux dans la bibliothèque du salon.
4. **Mode Piano Acoustique Niveau 2 (IA polyphonique temps réel, voir [ADR 0003](adr/0003-acoustic-piano-mic-mode.md)) :**
   - Inférence streaming en fenêtre glissante (ONNX / WASM / WebGPU dérivée de `Basic Pitch`, `Apache-2.0`) permettant le **Mode Libre (*Artist*)** et la détection fine de fausses notes arbitraires sur piano acoustique (`100–200 ms`).

---

## Vision Déploiement, Open-Source & Produit (`lucekeys.com`, voir [ADR 0002](adr/0002-brand-deployment-and-open-core.md))

1. **Déploiement propre sur VPS Ubuntu 24.04 LTS existant (`app.lucekeys.com`) :**
   - Conteneur statique léger `ghcr.io/chryzalide/lucekeys-web` (`nginx:1.27-alpine`) **déployé en HTTPS** sur le réseau Docker `aopilot-public` derrière `aopilot-proxy-nginx-1`, sans perturber aucun site existant ni leurs règles de sécurité.
   - Gestion propre du cache PWA (`sw.js`, `manifest.webmanifest`) et compatibilité Chrome Android (WebMIDI + *Local Network Access* avec `targetAddressSpace: 'local'` vers l'ESP32 sur le LAN) + `Permissions-Policy` incluant `microphone=(self)`.
2. **Publication Open-Source sur GitHub (`github.com/Chryzalide/lucekeys`) & Expérience DIY clé en main :**
   - Dépôt public sous licences permissives (`MIT` pour web/core + `Apache-2.0` pour le firmware), guide pas-à-pas DIY, BOM matériel exacte et workflows CI/CD GitHub Actions générant les images Docker et artefacts firmware.
   - Flashage navigateur **1-clic via ESP Web Tools (WebSerial)** exploitant `lucekeys_merged.bin` + `manifest.json` hébergés en même origine sur la vitrine (`lucekeys.com/flash`).
3. **Mini-site vitrine séparé (`github.com/Chryzalide/lucekeys-site` → `https://lucekeys.com`, Chantier 2.5 prioritaire) :**
   - Vitrine produit soignée (couvrant claviers 61/88 touches ET la feuille de route piano acoustique via micro), lien vers le dépôt GitHub, liste matériel (liens standards ou affiliation optionnelle), flasher 1-clic, soutien via Ko-fi (`https://ko-fi.com/souryan`) et vhost SSL dédié + catch-all `ssl_reject_handshake on;` sur le VPS.
4. **Évolution long terme vers un mini-SaaS (`github.com/Chryzalide/lucekeys-cloud` → `https://api.lucekeys.com`) :**
   - Comptes utilisateurs optionnels pour ceux qui préfèrent une version hébergée (bibliothèque et profils synchronisés dans le cloud entre PC et tablette Android via `ISyncAdapter`, progression, transcription IA serveur, catalogue/partenariat partitions sous licence) — le pilotage temps réel clavier ↔ tablette ↔ ESP32 reste **100 % local sur le LAN**.
