# Politique de sécurité — LuceKeys

## Signaler une vulnérabilité

Si tu découvres une faille de sécurité (dans l'application Web, le firmware ESP32-S3 ou le protocole WebSocket), merci de **ne pas ouvrir d'issue publique** avant correction.

Contacte le mainteneur directement via les canaux privés GitHub (*Private Vulnerability Reporting* sur `github.com/Chryzalide/lucekeys`) en décrivant :
- Le composant concerné (`apps/web`, `packages/*`, `firmware/esp32s3`)
- Les étapes de reproduction
- L'impact potentiel

## Sécurité électrique & matérielle (ESP32-S3 + WS2812B 5V)

- **Alimentation 5V sans soudure :** le firmware applique un plafond logiciel strict via `LedPowerLimiter` (`≤ 50 %` luminosité, `≤ 1000 mA` estimés, défaut `35 %` / `850 mA`) pour éviter toute surcharge de la diode 5V de la carte `ESP32-S3-DevKitC-1`.
- **Ne contournez pas** les garde-fous de `gpio_safety.c` ni de `led_power_limiter.c` si vous alimentez le ruban directement depuis la broche `5V` de la carte.
- **Usage réseau :** le boîtier ESP32-S3 est conçu pour être utilisé uniquement sur un **réseau local Wi-Fi privé (LAN)** protégé par WPA2/WPA3. N'exposez jamais directement les ports HTTP/WebSocket d'un ESP32-S3 sur Internet.
