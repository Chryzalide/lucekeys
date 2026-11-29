# ADR 0002 — Identité LuceKeys, Topologie 3 Dépôts Open Core & Déploiement VPS

- **Statut :** Accepté
- **Date :** 2026-11-29
- **Décideurs :** Souryan Augé (`Chryzalide`) & Agent d'architecture

---

## 1. Contexte et objectifs

Suite à la validation du MVP matériel en local (`Startone MK-300` + `ESP32-S3-DevKitC-V1.0 N16R8` + ruban `WS2812B`), le projet passe à l'étape de mise en ligne HTTPS pour tablette Android, d'ouverture Open-Source sur GitHub (`https://github.com/Chryzalide/`), de création d'un mini-site vitrine et de préparation d'une future offre mini-SaaS optionnelle.

---

## 2. Décisions actées

### 2.1 Identité et nom de domaine : **LuceKeys** (`lucekeys.com`)
- Le nom de travail initial est abandonné définitivement afin d'éviter toute collision avec une marque déposée existante dans le domaine des rubans lumineux pour piano.
- Le nom retenu est **LuceKeys** (domaine acquis : **`lucekeys.com`**), utilisé uniformément dans les packages (`@lucekeys/*`), la PWA, les en-têtes/artefacts firmware (`lucekeys.bin`, `lucekeys_merged.bin`, SSID AP `LuceKeys-Setup-XXXX`) et la documentation.
- **Rétrocompatibilité OTA (Invariant H3) :** le namespace NVS interne du firmware (`"piano_cfg"`) et les hostnames mDNS par défaut (`piano-startone.local`, `piano-yamaha.local`) sont conservés afin qu'une mise à jour OTA vers un boîtier déjà flashé ne perde ni les identifiants Wi-Fi ni la calibration.

### 2.2 Architecture Open Core en 3 dépôts séparés sous `github.com/Chryzalide/`

| Dépôt | Visibilité & Licence | Contenu & Responsabilité | Cible de déploiement |
| :--- | :--- | :--- | :--- |
| **`Chryzalide/lucekeys`** | **Public** — `MIT` (web/core) + `Apache-2.0` (firmware) | Monorepo cœur : `packages/shared-protocol`, `packages/music-core`, `apps/web` (PWA 100 % client-side), `firmware/esp32s3`, `services/converter`, `docs/`, `deploy/vps/` | `ghcr.io/chryzalide/lucekeys-web` → **`https://app.lucekeys.com`** + GitHub Releases (`lucekeys.bin`, `lucekeys_merged.bin`, `manifest.json`) |
| **`Chryzalide/lucekeys-site`** | **Séparé** *(Privé ou Public)* | Vitrine marketing, BOM & liens matériel, bouton Ko-fi (`https://ko-fi.com/souryan`), documentation DIY et flasher **ESP Web Tools** 1-clic (`/flash` + `/firmware/` servis en même origine pour éviter tout blocage CORS) | Conteneur statique léger → **`https://lucekeys.com`** (+ `www`) |
| **`Chryzalide/lucekeys-cloud`** | **Privé** — Propriétaire | Futur backend mini-SaaS : comptes utilisateurs, synchro cloud PC ↔ tablette Android, espace famille, file de transcription IA serveur, facturation. Consomme `@lucekeys/shared-protocol` et `@lucekeys/music-core` | Stack Docker isolée → **`https://api.lucekeys.com`** |

### 2.3 Topologie de déploiement sur le VPS Ubuntu 24.04 LTS existant
L'audit du VPS montre une architecture saine et homogène :
- Reverse-proxy frontal unique **`aopilot-proxy-nginx-1`** (`nginx:alpine`, ports `80`/`443`), configurations dans `/opt/aopilot-proxy/conf.d/`, challenge ACME dans `/var/www/certbot`, certificats Let's Encrypt dans `/etc/letsencrypt/live/<domaine>/`, et réseau Docker externe **`aopilot-public`**.
- **Règles d'intégration sans régression :**
  1. Ne modifier aucun vhost existant ni aucune règle d'authentification existante.
  2. Déployer `app.lucekeys.com` dans un conteneur statique dédié **`lucekeys-app`** (`nginx:1.27-alpine`, ~45 Mo, `read_only`, `mem_limit: 64m`, sans port hôte exposé), relié au réseau `aopilot-public`.
  3. **Économie disque (81 % utilisés sur `/dev/sda1`) :** ne jamais compiler Node.js ou `espressif/idf` sur le VPS ; construire l'image Docker dans **GitHub Actions** et pousser sur **GHCR**.
  4. **En-têtes PWA & LNA :** ne jamais injecter `Content-Security-Policy: upgrade-insecure-requests` sur `app.lucekeys.com` pour ne pas casser `ws://192.168.x.x/ws` et `http://piano-startone.local` depuis Chrome Android.

### 2.4 Temps réel local vs Synchronisation Cloud asynchrone
- **Temps réel clavier ↔ tablette ↔ ESP32 (toujours 100 % local, même avec SaaS) :**
  - Le piano reste branché à la tablette en USB-C (Mode 1 WebMIDI) ou directement au port `USB OTG` de l'ESP32-S3 (Mode 2 autonome) et la PWA pilote les LEDs directement sur le réseau Wi-Fi domestique (`< 15 ms` de latence). Le Cloud n'intervient jamais dans la boucle temps réel MIDI/LED.
- **Ce que le futur Cloud (`lucekeys-cloud`) apporte :**
  - Synchronisation automatique *local-first* (via le contrat `ISyncAdapter` défini dans `@lucekeys/shared-protocol`) des morceaux (`SongDocument`), de la progression, des favoris et des profils matériels entre le PC de préparation et la tablette Android (et partage vers un profil famille/proche sans export manuel `.lucekeys.json`).
  - Optionnellement, exécution serveur de transcriptions Audio → MIDI lourdes (`Demucs` + transcription piano) et accès à un catalogue de partitions sous licence officielle.

---

## 3. Conséquences
- Les contrats `ILibraryStorage` et `ISyncAdapter` sont intégrés dès maintenant dans `packages/shared-protocol` sans aucune dépendance SaaS dans `apps/web`.
- La PWA Open-Source reste 100 % fonctionnelle hors-ligne avec `noopSyncAdapter` (IndexedDB local).
