# Firmware ESP32-S3 (`LuceKeys`, ESP-IDF v5.4+ Apache-2.0)

Firmware temps réel dual-core pour **`ESP32-S3-DevKitC-1 N16R8`** (16 Mo Flash, 8 Mo Octal PSRAM) pilotant un ruban **`WS2812B`** sans soudure avec limitation matérielle de courant 5V, WebSocket binaire, mDNS et mises à jour OTA sécurisées.

## 1. Tests hôte (sans carte ESP32)

```bash
bash scripts/test-host.sh
```

Valide la liste blanche GPIO (`4, 5, 18`), le limiteur 5V (pire cas 176 LEDs blanches `≤ 850/1000 mA`), le mapping 61/88 touches et les codecs binaires WebSocket.

## 2. Compilation reproductible via Docker

```bash
bash scripts/build-docker.sh
```

Génère :
- `build/lucekeys.bin` — binaire applicatif pour les mises à jour **OTA Wi-Fi** depuis la Web App ou `curl`.
- `build/lucekeys_merged.bin` — image complète (bootloader + table de partitions double OTA + app) prête pour le 1er flash ou **ESP Web Tools** (flashage 1-clic depuis navigateur).

## 3. Premier flashage filaire (port `UART` obligatoire)

Branchez le câble USB sur le port sérigraphié **`UART`** (à gauche en regardant la face composants, relié au pont `CP2102` → `/dev/ttyUSB0`, jamais le port `USB` de droite pour le premier flash), puis :

```bash
bash scripts/flash-docker.sh /dev/ttyUSB0
```

*(Si le port est différent, passez `/dev/ttyUSB1` ou `/dev/ttyACM0` en argument. La LED d'état embarquée de la carte V1.0 est confirmée sur **`GPIO 48`** / `RGB@IO48`.)*

## 4. Configuration Wi-Fi initiale (Portail Captif)

1. Au premier démarrage (aucun Wi-Fi enregistré), la LED d'état passe en **ambre** et crée le réseau Wi-Fi ouvert **`LuceKeys-Setup-XXXX`**.
2. Connectez-vous à ce réseau et ouvrez **`http://192.168.4.1`** dans votre navigateur.
3. Saisissez le nom/mot de passe de votre Wi-Fi domestique et le nom mDNS souhaité (`piano-startone.local` ou `piano-yamaha.local`).
4. L'ESP32 redémarre et passe la LED embarquée au **vert discret** une fois connecté.

## 5. Mises à jour sans fil (OTA Wi-Fi)

- Depuis l'onglet **Réglages → ESP32 & OTA** de la Web App en téléversant `build/lucekeys.bin`.
- Ou en ligne de commande :
  ```bash
  curl -F "firmware=@build/lucekeys.bin" http://piano-startone.local/api/ota
  ```
En cas d'échec réseau/boot sous 15 secondes, le bootloader bascule automatiquement sur la partition précédente (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`).
