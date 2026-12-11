# LuceKeys

Système open-source complet d'apprentissage du piano guidé par ruban LED adressable (`WS2812B` + `ESP32-S3-DevKitC-1 N16R8`) et application Web PWA moderne (`https://app.lucekeys.com`) avec import multi-formats (MIDI, MusicXML, ABC et transcription IA Audio → MIDI).

- **Site, Guide DIY & Flasher 1-clic :** [`https://lucekeys.com`](https://lucekeys.com)
- **Application PWA :** [`https://app.lucekeys.com`](https://app.lucekeys.com)
- **Dépôt Open-Source :** [`https://github.com/Chryzalide/lucekeys`](https://github.com/Chryzalide/lucekeys)
- **Soutenir le projet :** [`https://ko-fi.com/souryan`](https://ko-fi.com/souryan)

Conçu dès le départ pour équiper **deux pianos différents sans aucune soudure** :
- **Piano #1 — Startone MK-300** (61 touches `C2–C7`, MIDI `36–96`, USB-B Class-Compliant, ruban ~122 LEDs)
- **Piano #2 — Yamaha Arius YDP-131 / YDP-213** (88 touches `A0–C8`, MIDI `21–108`, MIDI DIN 5 broches via `DOREMiDi MTU-11`, ruban ~176 LEDs)

---

## Documentation fondatrice

| Document | Contenu principal |
| :--- | :--- |
| [**PRD.md**](docs/PRD.md) | Spécifications produit, personas (*Mode Zen* & *Mode Studio*), cas d'usage, exigences F & NF |
| [**AGENTS.md**](AGENTS.md) | Règles d'ingénierie, **invariants matériels critiques ESP32-S3** (GPIOs interdits, sécurité 5V, OTA) et workflows |
| [**ARCHITECTURE.md**](docs/ARCHITECTURE.md) | Topologie monorepo, architecture bi-mode (WebMIDI Bridge & USB-OTG Host), format `SongDocument`, pipeline multi-formats, protocole binaire WebSocket |
| [**HARDWARE.md**](docs/HARDWARE.md) | Inventaire exact, cartographie broches, câblage sans soudure `JST-SM` / `DuPont`, branchement croisé `DOREMiDi MTU-11`, sécurité courant et dépannage OTG |
| [**ROADMAP.md**](docs/ROADMAP.md) | Plan incrémental en 5 phases testables (Web App + Simulateur LED fonctionnels dès la Phase 1) |
| [**ADR 0001**](docs/adr/0001-tech-stack.md) | Choix technologiques, politique zéro GPL/LGPL et contraintes Android LNA |
| [**ADR 0002**](docs/adr/0002-brand-deployment-and-open-core.md) | Identité **LuceKeys** (`lucekeys.com`), topologie 3 dépôts Open Core, déploiement VPS et futur Cloud |
| [**ADR 0003**](docs/adr/0003-acoustic-piano-mic-mode.md) | Compatibilité piano acoustique via micro (`AudioWorklet` DSP guidé partition V1, IA temps réel V2, garde-fous audio/UX) |

---

## Structure du monorepo

```text
lucekeys/
├── AGENTS.md                   # Règles strictes développeurs & agents IA
├── README.md                   # Vue d'ensemble du projet
├── LICENSE                     # Licence MIT (logiciel web & packages TS)
├── deploy/vps/                 # Templates Docker & Nginx Proxy pour app.lucekeys.com
├── docs/                       # Documentation fondatrice, ADR et recherches
├── apps/
│   └── web/                    # Web App PWA (Canvas 60 FPS, Simulateur LED, WebAudio, WebMIDI)
├── packages/
│   ├── shared-protocol/        # Contrats TypeScript/JSON (SongDocument, HardwareProfile, Storage, opcodes WS)
│   └── music-core/             # Cœur musical pur (parsers, split MD/MG, Smart Fit 61/88)
├── services/
│   └── converter/              # Microservice Python optionnel (Audio -> MIDI haute fidélité, futur OMR)
├── firmware/
│   └── esp32s3/                # Firmware Dual-Core ESP32-S3-DevKitC-1 N16R8 (Apache-2.0 : RMT+DMA, WS, OTG, OTA)
└── assets/
    └── demo-songs/             # Morceaux libres de droits et séquences de test
```

> **Statut actuel :** **Phases 1 & 2, Chantier 2.5 et Mode 3 Micro Piano Acoustique V1 (`v0.3.0`) en ligne en production** (`Startone MK-300` + `ESP32-S3-DevKitC-V1.0 N16R8` + ruban `WS2812B` validés en Wi-Fi, PWA [`https://app.lucekeys.com`](https://app.lucekeys.com) en HTTPS avec Mode 3 Micro V1, et vitrine [`https://lucekeys.com`](https://lucekeys.com) + `/guide` + `/flash` + durcissement SSL `00-default-reject.conf` déployés sur le VPS). Prochaines étapes : suite de la **Phase 3** (Audio IA → MIDI + Bibliothèque IndexedDB enrichie) et **Phase 4** (Mode 2 USB-OTG autonome + déploiement Yamaha Arius).
>
> **Démarrage rapide :**
> - **Web App PWA :** `pnpm install && pnpm dev` (tests & build : `pnpm test && pnpm typecheck && pnpm lint && pnpm build`)
> - **Firmware ESP32-S3 (Docker `ESP-IDF v5.4.1`) :** `bash firmware/esp32s3/scripts/test-host.sh` • `bash firmware/esp32s3/scripts/build-docker.sh` • `bash firmware/esp32s3/scripts/flash-docker.sh /dev/ttyUSB0`
>
> **Licences :** Code Web & bibliothèques TypeScript sous licence **MIT** ([LICENSE](LICENSE)) ; firmware ESP32-S3 sous licence **Apache-2.0** ([firmware/esp32s3/LICENSE](firmware/esp32s3/LICENSE)).
