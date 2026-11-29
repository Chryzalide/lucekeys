# ADR 0001 — Choix de la stack technique, licences et contraintes Android

- **Statut :** Accepté  
- **Date :** 2026-11-22  
- **Décideurs :** Créateur du projet & Agent d'architecture  

---

## 1. Contexte et objectifs

Le projet **`LuceKeys`** vise un usage personnel/familial immédiat (Startone MK-300 et Yamaha Arius sous **écosystème Android**), tout en gardant la porte ouverte à un **partage open-source ou à une commercialisation ultérieure** (logiciel et/ou kits matériels).  
Chaque choix technologique doit donc satisfaire quatre critères :
1. **Sécurité & pérennité** des dépendances (versions stables fin 2026, gestion des CVEs).
2. **Liberté juridique totale (licences permissives MIT / Apache-2.0)** — aucune contamination copyleft forte (`GPLv3`) ni contrainte de relinkage statique (`LGPL`) dans le cœur logiciel ou le firmware.
3. **Expérience grand public la plus simple possible** (import MuseScore / fichiers audio locaux sans serveur obligatoire, interface tactile Android).
4. **Conformité légale stricte** vis-à-vis des plateformes de streaming.

---

## 2. Décisions actées

### 2.1 Monorepo et TypeScript
- **Gestionnaire de paquets :** **`pnpm` (v11.x)** avec `onlyBuiltDependencies` pour bloquer par défaut les scripts `postinstall` des dépendances tierces (sécurité *supply-chain*) et isolation stricte des dépendances entre workspaces.
- **TypeScript :** **`6.0.3`** (Apache-2.0), dernière version de la branche JS classique assurant une compatibilité complète avec `typescript-eslint@8.73` avant l'adoption progressive de TypeScript 7.0 (Go).

### 2.2 Application Web (`apps/web`)
- **Stack :** **`React 19.3` + `Vite 8.3` (Rolldown/Oxc) + `Tailwind CSS v4.3` + `Zustand 5.1` + `Canvas 2D` + `WebAudio (`smplr`)` + `WebMIDI`** (100 % **MIT / Apache-2.0**).
- **Analyse sécurité :**
  - Les CVEs critiques de React 19 (`CVE-2025-55182` et dérivées) concernent exclusivement **React Server Components (RSC)** côté serveur. `apps/web` étant une **SPA/PWA 100 % client-side**, cette surface d'attaque est **inexistante**.
  - Les failles Vite (`CVE-2025-31125`, `CVE-2026-39364/39365`) ciblent le serveur de dev exposé sur le réseau (`--host`) ; le serveur de dev reste lié à `127.0.0.1` par défaut.
- **Cible navigateurs Android :** Tailwind CSS v4 s'appuyant sur `@layer`, `oklch()` et `color-mix()`, il requiert **Chrome / Android Chrome ≥ 111** (tous appareils Android 13+ ou Chrome mis à jour depuis 2023).

### 2.3 Écosystème Android & Contrainte Local Network Access (LNA)
- Toi et ta mère utilisez exclusivement **Android** : **WebMIDI** fonctionne nativement dans Chrome sur Android dès les Phases 1 et 2 (Mode 1 USB-C direct).
- En Phase 2+ (pilotage ESP32 sur LAN depuis une PWA HTTPS), Chrome applique les règles **Local Network Access (LNA)** : l'application devra intégrer un guide utilisateur pour autoriser la permission Android **« Appareils à proximité »** à Chrome et toujours offrir une saisie d'IP locale en secours de `.local` (mDNS).

### 2.4 Import multi-formats & Audio → MIDI (Politique légale & licences)
- **Zéro dépendance GPL/LGPL :**
  - Exclusion de `webmscore` / `libmscore` (**GPLv3**) au profit de parseurs **MIT** légers et rapides : `.mid`/`.kar` (`@tonejs/midi`), `.musicxml`/`.xml`/`.mxl` (`fflate` + `fast-xml-parser`), et parseur `.abc` pur TypeScript sans dépendance DOM dans `packages/music-core`.
- **Aucune intégration Spotify / Deezer / YouTube :**
  - Les flux Spotify/Deezer sont protégés par **DRM** et leurs APIs ne livrent aucun audio brut ; l'extraction YouTube enfreint leurs CGU et expose tout produit distribué ou commercialisé à des blocages et litiges de droits d'auteur.
  - Le système accepte les **fichiers audio locaux** (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`) et les partitions standards exportées depuis MuseScore (`.mxl`, `.musicxml`, `.mid`).
- **Contrat `IAudioTranscriber` hybride (Phase 3) :**
  - Mode navigateur zéro-serveur (`@spotify/basic-pitch`, Apache-2.0, WebWorker, adapté aux extraits piano solo `< 60 s`).
  - Connecteur optionnel vers `services/converter` (`FastAPI` + `Demucs` + `piano_transcription_inference`, MIT) pour les MP3 complets multi-instruments.

### 2.5 Firmware ESP32-S3 (`firmware/esp32s3`, Phase 2+)
- **Toolchain retenue : `ESP-IDF v5.x` pur (Apache-2.0)** en lieu et place de PlatformIO + `Arduino-ESP32` (`LGPL-2.1`) / `NeoPixelBus` (`LGPL-3.0`) / fork communautaire `pioarduino`.
- **Avantages déterminants :**
  - **Licence Apache-2.0 propre :** librement open-sourçable ou commercialisable sans obligation de relinkage objet imposée par la LGPL sur microcontrôleur.
  - **Driver LED officiel `espressif/led_strip` (Apache-2.0) avec `with_dma = true` sur RMT** : élimine tout scintillement WS2812B durant le trafic Wi-Fi.
  - Pile native `esp_http_server` (WebSocket binaire `TCP_NODELAY`), `esp_ota_ops` (double partition + rollback) et TinyUSB Host MIDI officiellement maintenus par Espressif.

---

## 3. Conséquences
- Tous les packages TypeScript du cœur (`shared-protocol`, `music-core`, `web`) n'utilisent que des dépendances **MIT / Apache-2.0 / ISC / BSD**.
- Le firmware Phase 2 utilisera exclusivement les outils officiels Espressif (`idf.py`) sous licence **Apache-2.0**.
- Les documents [AGENTS.md](../../AGENTS.md) et [ARCHITECTURE.md](../ARCHITECTURE.md) sont mis à jour en conséquence.
