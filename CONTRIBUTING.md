# Contribuer à LuceKeys

Merci pour ton intérêt pour **LuceKeys** ! Toutes les contributions (correctifs, parseurs musicaux, traductions, améliorations firmware ou documentation matérielle) sont les bienvenues.

## 1. Règles non négociables

1. **Licences permissives uniquement (`MIT` / `Apache-2.0` / `BSD` / `ISC`) :**
   - Aucune dépendance `GPL` ni `LGPL` dans les packages TypeScript, la Web App ou le firmware ESP32-S3 ([ADR 0001](docs/adr/0001-tech-stack.md)).
   - Aucun outil d'extraction/téléchargement de services protégés (Spotify, Deezer, YouTube, etc.).
2. **Invariants matériels ESP32-S3 (`AGENTS.md` — H1 à H4) :**
   - **Broches interdites (H1) :** ne jamais utiliser `GPIO 35, 36, 37` (Octal PSRAM), `26–32` (Flash), `19, 20` (USB OTG), `43, 44` (UART0), `0, 3, 45, 46` (strapping) ni `38, 48` (LED d'état).
   - **Sécurité 5V (H2) :** toute commande LED doit passer par `LedPowerLimiter` (plafond luminosité `≤ 50 %`, budget courant `≤ 1000 mA`, défaut `35 %` / `850 mA`).
   - **OTA & rétrocompatibilité NVS (H3) :** ne jamais casser la compatibilité des clés NVS (`"piano_cfg"`) ni le rollback OTA automatique.

## 2. Commandes de validation avant PR

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
bash firmware/esp32s3/scripts/test-host.sh
```

Si tu modifies `firmware/esp32s3`, valide également la compilation complète via Docker (`espressif/idf:v5.4.1`) :

```bash
bash firmware/esp32s3/scripts/build-docker.sh
```

## 3. Conventions

- Commits atomiques suivant *Conventional Commits* (`feat(music-core):`, `fix(web):`, `safety(firmware):`, `docs:`).
- Les PRs doivent conserver la compatibilité complète avec **61 touches (`C2–C7`)** et **88 touches (`A0–C8`)**, ainsi que le fonctionnement hors-ligne sur le simulateur sans ESP32 branché.
