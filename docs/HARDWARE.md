# HARDWARE.md — Guide Matériel, Câblage Sans Soudure & Sécurité 5V

Ce document constitue la référence physique complète pour assembler, protéger, calibrer et dépanner les deux kits LED de **`LuceKeys`** **sans aucune soudure requise**.

---

## 1. Inventaire exact du matériel reçu (BOM complète ×2 pianos)

### 1.1 Équipement commun (×2 exemplaires)
| Quantité | Composant | Spécifications exactes | Rôle dans le montage |
| :---: | :--- | :--- | :--- |
| **2×** | **`ESP32-S3-DevKitC-1 N16R8`** *(révision **`ESP32-S3-DevKitC-V1.0`**, 44 broches, picots pré-soudés)* | 16 Mo Flash, **8 Mo Octal PSRAM (`OPI`)**, pont **SiLabs CP2102** (`/dev/ttyUSB0`), LED **`RGB@IO48`**, Wi-Fi 2.4 GHz, BLE 5, 2 ports USB-C (`UART` + `USB`) | Cerveau Wi-Fi / BLE / USB Host pilotant le ruban LED |
| **1 lot** | **Fils DuPont Mâle-Femelle (20 cm)** | Connecteurs 2,54 mm | Liaison sans soudure entre les broches de l'ESP32-S3 et le connecteur JST-SM du ruban |
| **2×** | **Alimentations 5V USB-A + câbles USB-A → USB-C** | Chargeurs secteur **USB-A classiques 5V (2A à 3A)** *(pas d'USB-C PD)* | Alimentation stable et sûre de l'ESP32-S3 et du ruban LED |

### 1.2 Kit Piano #1 — Mon clavier : **Startone MK-300**
- **Clavier :** 61 touches (36 blanches + 25 noires, 5 octaves), notes MIDI **`36` (C2) à `96` (C7)**.
- **Largeur utile des touches :** ≈ **84 cm**.
- **Connectique piano :** Port arrière **`USB-B` (« USB to Host »)**, MIDI bidirectionnel *Class-Compliant* sensible à la vélocité (supporte aussi l'entrée MIDI pour jouer sur ses haut-parleurs intégrés).
- **Câble MIDI reçu :** Câble **`USB-B vers USB-C` (1,5 m)**.
- **Ruban LED reçu :** **`WS2812B` 5V, 144 LEDs/mètre, IP30 (non-étanche, PCB blanc), longueur 1 mètre** (à découper à ~84–85 cm, soit **~120–122 LEDs**, ~2 LEDs/touche).

### 1.3 Kit Piano #2 — Piano de ma mère : **Yamaha Arius (YDP-131 ou YDP-213)**
- **Clavier :** 88 touches (52 blanches + 36 noires, 7 octaves ¼), notes MIDI **`21` (A0) à `108` (C8)**.
- **Largeur utile des touches :** ≈ **122 cm**.
- **Connectique piano :** **AUCUN port USB.** Uniquement deux prises rondes **MIDI DIN 5 broches (`MIDI IN` et `MIDI OUT`)**.
- **Interface MIDI reçue :** Interface **`DOREMiDi MTU-11`** (2 prises DIN 5 broches vers `USB-C`, longueur 2 m, *Class-Compliant*).
- **Ruban LED reçu :** **`WS2812B` 5V, 144 LEDs/mètre, IP30 (non-étanche, PCB blanc), longueur 2 mètres** (à découper à ~122 cm, soit **~176 LEDs**, ~2 LEDs/touche).

---

## 2. Cartographie des broches `ESP32-S3-DevKitC-1 N16R8`

### 2.1 Identifier les deux ports USB-C et les 44 broches (`ESP32-S3-DevKitC-V1.0`)

**1) Vue RECTO (face composants / blindage `ESP32-S3-N16R8`, les deux ports USB-C en bas) :**

```text
                ┌──────────────────────────────────┐
                │   [ Antenne / Blindage N16R8 ]   │
                │                                  │
             ┌──┤ 3V3                          G   ├──┐
             │  │ 3V3                         TX   │  │ (GPIO 43 - NE PAS TOUCHER)
             │  │ RST                         RX   │  │ (GPIO 44 - NE PAS TOUCHER)
   DATA ────►│  │  4  (4e en haut - SÛR !)     1   │  │
             │  │  5                           2   │  │
             │  │  6                          42   │  │
             │  │  7                          41   │  │
             │  │ 15                          40   │  │
             │  │ 16                          39   │  │
             │  │ 17                          38   │  │
             │  │ 18      [ RGB@IO48 ]        37   │  │ (Octal PSRAM - INTERDIT)
             │  │  8                          36   │  │ (Octal PSRAM - INTERDIT)
             │  │  3  (strapping)             35   │  │ (Octal PSRAM - INTERDIT)
             │  │ 46  (strapping)              0   │  │ (strapping / BOOT)
             │  │  9                          45   │  │ (strapping)
             │  │ 10   [CP2102 USB-UART]      48   │  │ (LED RGB@IO48)
             │  │ 11                          47   │  │
             │  │ 12                          21   │  │
             │  │ 13                          20   │  │ (USB OTG D+ - INTERDIT)
             │  │ 14     [BOOT]    [RESET]    19   │  │ (USB OTG D- - INTERDIT)
   +5V  ────►│  │ 5V  (avant-dernière)         G   │  │
   GND  ────►│  │  G  (tout en bas)            G   │  │
             └──┤                                  ├──┘
                │   [UART]               [USB]     │
                └─────┬────────────────────┬───────┘
                      │                    │
              Port USB-C GAUCHE     Port USB-C DROITE
              (Alim 5V + 1er Flash   (USB OTG natif
               CP2102 /dev/ttyUSB0)   futur Mode 2)
```

**2) Mémo pratique en vue VERSO (picots jaunes face à vous pour enficher les fils DuPont, ports USB-C en bas) :**
Lorsque vous retournez la carte pour voir la sérigraphie **`ESP32-S3-DevKitC-V1.0`** et les picots jaunes, gauche et droite s'inversent en miroir — **les 3 fils du ruban se branchent tous sur la rangée de DROITE** (au-dessus du port `UART`) :
- **`4`** (`DATA` / `DIN` du ruban) → **4e picot en partant du haut** (juste sous `3V3`, `3V3`, `RST`).
- **`5V`** (`+5V` du ruban) → **avant-dernier picot en bas** (juste au-dessus du dernier `G`).
- **`G`** (`GND` du ruban) → **dernier picot tout en bas à droite**.

> **RÈGLE D'OR AVANT BRANCHEMENT :** Lisez toujours la sérigraphie blanche imprimée directement sur le PCB à côté de chaque broche (`4`, `5V`, `G`) avant d'enfoncer un fil DuPont.

### 2.2 Tableau des broches autorisées et broches interdites

| Broche sérigraphiée | Affectation projet | Statut | Raison technique critique |
| :--- | :--- | :---: | :--- |
| **`5V`** *(21e broche côté `UART`)* | **`+5V` du ruban WS2812B** | **UTILISER** | Alimente le ruban depuis le rail 5V USB (protégé logiciellement ≤ 850–1000 mA) |
| **`G`** *(22e broche tout en bas côté `UART`, ou autres `G`)* | **`GND` (Masse) du ruban** | **UTILISER** | Masse commune indispensable entre ESP32-S3 et WS2812B |
| **`4`** (`GPIO 4`, 4e broche en haut côté `UART`) | **`DATA` (`DIN`) du ruban** | **RECOMMANDÉ** | Broche libre compatible RMT+DMA haute vitesse sans conflit |
| `5` / `18` (`GPIO 5/18`) | Alternatives `DATA` | Autorisé | Uniquement si besoin secondaire configurable |
| `48` (`RGB@IO48`) | LED RGB intégrée PCB | Interne seul | Confirmée sur `GPIO 48` sur cette carte V1.0 (état Wi-Fi/OTA) |
| **`35, 36, 37`** | Bus **Octal PSRAM (`OPI`)** | **INTERDIT** | **Crash immédiat du CPU** sur module `N16R8` |
| **`26 – 32`** | Bus Flash SPI interne *(non exposées)* | **INTERDIT** | Corruption / blocage firmware |
| **`19, 20`** | Bus natif **USB OTG (`D-/D+`)** | **INTERDIT** | Réservé au port USB-C de droite **`USB`** (Mode 2 MIDI) |
| **`TX` (`43`), `RX` (`44`)** | `UART0` (`CP2102`) | **INTERDIT** | Réservé au port USB-C de gauche **`UART`** (flashage & logs) |
| **`0, 3, 45, 46`** | *Strapping pins* de boot | **INTERDIT** | Empêche le démarrage correct de la carte |

---

## 3. Guide de câblage pas-à-pas SANS SOUDURE

### 3.1 PIÈGE CRITIQUE N°1 — Identifier le bon sens du ruban (`DI → DO`)
Un ruban `WS2812B` est **unidirectionnel** : le signal numérique entre par **`DIN` (`DI`)** et ressort par **`DOUT` (`DO`)**. Si vous branchez l'ESP32 sur la sortie `DO`, **aucune LED ne s'allumera**.

1. Regardez de près les petites flèches imprimées sur le PCB blanc entre chaque LED : **`───►`**.
2. Les flèches doivent **partir du connecteur que vous câblez** vers le reste du ruban (`Connecteur ──► LED 1 ──► LED 2 ...`).
3. Sur un ruban neuf de 1 m ou 2 m, le côté d'entrée (`DIN`) est généralement muni d'un **connecteur JST-SM 3 broches femelle** accompagné de deux fils supplémentaires (rouge et blanc) libres destinés à une alimentation externe.

### 3.2 Schéma de câblage sans soudure (JST-SM ↔ DuPont ↔ ESP32-S3)

Les 3 broches à câbler (`4`, `5V`, `G`) sont toutes alignées sur la **même rangée côté port `UART`** (à droite quand vous regardez les picots jaunes côté verso, ports USB-C en bas) :

```text
  ESP32-S3-DevKitC-V1.0       Fils DuPont M-F (20 cm)          Connecteur JST-SM 3 pts (Entrée DIN)
  (Rangée côté port UART)
  ┌─────────────────────┐     ┌─────────────────────┐          ┌──────────────────────────────────┐
  │ Pin [5V] (21e)      ├─────┤ Femelle ══════ Mâle ├─────────►│ Fil ROUGE  (+5V)                 │
  │ Pin [4]  (4e haut)  ├─────┤ Femelle ══════ Mâle ├─────────►│ Fil VERT   (DATA / DIN)   ──► LEDs
  │ Pin [G]  (22e bas)  ├─────┤ Femelle ══════ Mâle ├─────────►│ Fil BLANC  (GND)                 │
  └─────────────────────┘     └─────────────────────┘          └──────────────────────────────────┘
                                                                 (Vérifier flèches PCB: ──►)
```

**Étapes de montage propre :**
1. **Isoler les 2 fils libres d'injection :** Si votre connecteur d'entrée possède 2 fils nus supplémentaires (un rouge `+5V` et un blanc `GND` qui pendent à côté du JST-SM), repliez leurs extrémités séparément et enroulez **individuellement** un petit morceau de ruban isolant d'électricien autour de chacun pour éviter tout court-circuit fatal contre du métal ou entre eux.
2. **Enficher les 3 fils DuPont (côté Mâle) dans le connecteur JST-SM du ruban :**
   - Vérifiez l'alignement réel des pistes sur le PCB blanc (`+5V`, `DIN`/`DI`, `GND`) car les couleurs de fils peuvent parfois varier selon le fabricant ! **Faites confiance au marquage texte sur le PCB (`+5V`, `DI`, `GND`), pas uniquement à la couleur du plastique.**
3. **Enficher les 3 fils DuPont (côté Femelle) sur l'ESP32-S3 hors tension** : `+5V` → **`5V`**, `DI` → **`4`** (`GPIO 4`), `GND` → **`G`** (`GND`).
4. **Sécuriser mécaniquement :** Entourez la jonction entre les fiches Mâles DuPont et le connecteur JST-SM d'un tour de ruban adhésif d'électricien (ou gaine/collier) pour éviter qu'un mouvement derrière le piano ne débranche le fil `5V` ou `DATA`.
5. **Note sur le niveau logique (3,3 V vs 5 V) :** L'ESP32-S3 sort un signal `DATA` en 3,3 V alors que le `WS2812B` est alimenté en 5 V. Avec des fils DuPont courts (≤ 20 cm) et des puces WS2812B modernes, le seuil logique passe directement sans convertisseur de niveau (*level shifter*). Ne rallongez jamais le fil `DATA` au-delà de 30 cm sans adaptation.

---

## 4. Installation physique et découpe par piano

> **Conseil d'or avant de couper ou coller :** Effectuez d'abord un **montage à blanc** en fixant provisoirement le ruban déroulé avec de petits morceaux de ruban de masquage peintre. Les LEDs excédentaires au bout d'un ruban non coupé peuvent être simplement ignorées par logiciel lors de la calibration ! Ne coupez qu'une fois certain du placement exact.

### 4.1 Piano #1 — Startone MK-300 (61 touches, ~84 cm)
1. **Positionnement :** Juste derrière les touches noires, sur la lèvre horizontale ou verticale face au joueur selon le dégagement du châssis Startone.
2. **Découpe (optionnelle) :** Comptez la longueur exacte couvrant de l'extrême gauche du `Do2` (`C2`) à l'extrême droite du `Do7` (`C7`) (~84–85 cm, soit **~121–122 LEDs**). Si vous coupez les ~22 LEDs en trop, coupez **exclusivement au milieu des 3 pastilles de cuivre ovales marquées d'une ligne/icône ciseaux** avec des ciseaux droits, puis isolez le bout coupé avec un bout de ruban adhésif.
3. **Branchement MIDI :**
   - **Mode 1 (WebMIDI Bridge — recommandé au départ) :** Câble `USB-B → USB-C` branché entre l'arrière du Startone (`USB to Host`) et votre PC/tablette. L'ESP32-S3 est branché sur le chargeur secteur USB-A via son port `UART`.
   - **Mode 2 (Autonome OTG — Phase 4) :** Câble `USB-B → USB-C` branché directement sur le port `USB OTG` de l'ESP32-S3 (voir section 7 pour l'alimentation `VBUS`).

### 4.2 Piano #2 — Yamaha Arius YDP-131 / YDP-213 (88 touches, ~122 cm)
1. **Protection impérative du meuble bois :** L'adhésif 3M au dos du ruban LED est très agressif et peut arracher le placage/vernis d'un Yamaha Arius si on le retire un jour. **Posez d'abord une bande de ruban de masquage peintre haute qualité (ex. Tesa surfaces délicates)** ou fixez le ruban sur une fine baguette plastique PVC posée derrière les touches, puis collez le ruban WS2812B par-dessus. Prenez soin de ne pas gêner la fermeture du couvercle de clavier coulissant.
2. **Découpe :** Mesurez la largeur utile de `La0` (`A0`) à `Do8` (`C8`) (~122 cm, soit **~176 LEDs**). Coupez le ruban de 2 m uniquement sur les pastilles de cuivre ciseaux après ~122,5 cm (gardez le bout restant comme pièce de rechange ou ruban d'extension).
3. **Branchement CRUCIAUX de l'interface `DOREMiDi MTU-11` (Règle du branchement croisé) :**
   Sur le protocole MIDI DIN 5 broches, une sortie envoie vers une entrée. **L'erreur la plus fréquente est de brancher `IN` dans `IN`.**

   ```text
   Côté Yamaha Arius (sous le clavier)         Interface DOREMiDi MTU-11
   ┌───────────────────────────────┐             ┌─────────────────────────┐
   │  Prise [ MIDI OUT ] ──────────┼────────────►│ Fiche marquée [ IN  ]   │  (Capture les notes jouées)
   │  Prise [ MIDI IN  ] ◄─────────┼─────────────┤ Fiche marquée [ OUT ]   │  (Envoie son vers haut-parleurs)
   └───────────────────────────────┘             └────────────┬────────────┘
                                                              │ Câble USB-C (2 m)
                                                              ▼
                                                  PC / Tablette (Mode 1)
                                                  ou ESP32 OTG (Mode 2)
   ```

   - **Diagnostic par les voyants du `DOREMiDi MTU-11` :**
     - Voyant **Alimentation (Power)** fixe → l'interface reçoit bien le 5V USB.
     - Voyant **`IN` clignote** lorsque vous appuyez sur une touche du Yamaha → la fiche `IN` du câble est bien sur `MIDI OUT` du piano (tout est bon !). Si rien ne clignote quand vous jouez, inversez les deux fiches DIN.

---

## 5. Sécurité électrique 5V, Budget courant et Alimentation

### 5.1 Bilan électrique maximal sécurisé
En alimentant le ruban via la broche `5V` de la carte ESP32-S3, le courant traverse la piste USB et la diode de protection Schottky de la carte (généralement dimensionnée pour ~1,5 A à 2 A en continu).

| Poste de consommation | Courant mesuré / estimé | Remarque |
| :--- | :---: | :--- |
| `ESP32-S3` (Wi-Fi actif + Dual-Core) | `~250 – 320 mA` | Pics brefs à ~400 mA à la connexion Wi-Fi |
| Courant de repos (176 puces WS2812B éteintes) | `~125 mA` | Chaque puce consomme ~0,7 mA même à `#000000` |
| Interface `DOREMiDi MTU-11` *(si alimentée via OTG)* | `~50 – 80 mA` | Négligeable, mais à compter |
| **Budget LEDs actives (plafond firmware)** | **`≤ 850 mA` *(défaut)* / `1000 mA` max** | Équivaut largement à allumer ~25–35 LEDs colorées vives ou tout le ruban en mode doux 30 % |
| **Total global sur chargeur 5V** | **`~1,25 A – 1,45 A` max** | Marge confortable avec un chargeur **5V / 2A à 3A** |

> **Pourquoi le plafond logiciel est non négociable :** Sans limiteur, allumer les 176 LEDs du Yamaha en blanc `#FFFFFF` à 100 % tirerait **~8,8 A**, provoquant instantanément la chute de tension de l'alimentation (reboot en boucle / *brownout*) et un échauffement dangereux de la carte ESP32-S3. Le firmware plafonne systématiquement la luminosité à **35 % par défaut (50 % max)** et réduit proportionnellement la puissance avant chaque `show()` dès que la somme dépasse **`850 mA`**.

### 5.2 Choix de l'alimentation : USB-A classique vs USB-C PD
- **À UTILISER OBLIGATOIREMENT :** Un **chargeur secteur USB-A standard 5V (2A ou 3A)** relié par un **câble USB-A vers USB-C** sur le port **`UART/COM`** de l'ESP32-S3. Le 5V est fourni immédiatement et passivement dès le branchement.
- **À ÉVITER :** Les chargeurs **USB-C Power Delivery (PD) "intelligents"** (chargeurs rapides de PC/téléphone avec câble USB-C ↔ USB-C). Beaucoup de cartes clones `ESP32-S3-DevKitC-1` omettent les deux résistances de tirage `CC1/CC2` de `5,1 kΩ` sur le port USB-C : le chargeur PD ne détecte aucun périphérique et laisse le rail à **0 V** (la carte ne s'allume même pas !).

---

## 6. Calibration visuelle et géométrie (144 LEDs/m vs Pas du clavier)

Un clavier standard de piano possède un pas moyen d'octave d'environ **`164,5 mm`** (`13,7 mm` par demi-ton en projection frontale, avec espacement irrégulier des touches noires).  
Un ruban à **144 LEDs/m** possède un pas fixe de **`1000 / 144 = 6,944 mm`** entre chaque LED (`23,69 LEDs` par octave, et non exactement 24).

Si l'on appliquait naïvement « 2 LEDs fixes par note », le décalage atteindrait près de **2,5 LEDs (~1,7 cm) d'erreur** au bout des 88 touches du Yamaha Arius !

### Solution par calibration en 2 clics dans la Web App
1. **Point de départ (`led_start`) :** Via le curseur de calibration, on déplace une LED repère jusqu'au centre visuel de la 1re touche (`C2` sur Startone, `A0` sur Yamaha).
2. **Point d'arrivée (`led_end`) :** On place la LED repère au centre de la dernière touche (`C7` sur Startone, `C8` sur Yamaha).
3. **Interpolation géométrique :** La Web App et l'ESP32 calculent la position physique proportionnelle exacte de chaque touche `k` (en tenant compte du ratio touches blanches/noires sur l'octave) entre `led_start` et `led_end`, allumant **1 ou 2 LEDs centrées** exactement derrière la touche correspondante, avec possibilité d'un micro-décalage manuel fin si nécessaire.

---

## 7. Diagnostic et dépannage USB-OTG (`VBUS` 5V) et matériel

### 7.1 Problème connu du port `USB OTG` sur `ESP32-S3-DevKitC-1`
Lorsque vous passez en **Mode 2 (ESP32 USB-MIDI Host)**, le clavier `Startone` (auto-alimenté par son bloc secteur) n'a pas besoin de beaucoup de courant sur USB, mais l'interface **`DOREMiDi MTU-11`** tire son alimentation 5V depuis le port USB auquel elle est branchée.

Or, sur les cartes officielles Espressif et les révisions **`ESP32-S3-DevKitC-V1.0`** reçues (dont le verso ne comporte pas de pastilles `USB_OTG` sérigraphiées), le port USB-C de droite marqué **`USB`** possède une diode qui empêche le 5V du port `UART` de ressortir vers le port `USB` (`OTG`). Conséquence : branché sur le port `USB` (`OTG`), le `DOREMiDi MTU-11` reste éteint.

**Trois solutions graduées (de 0 soudure à la solution définitive) :**
1. **Solution A — Rester en Mode 1 (WebMIDI Bridge) :** Branchez le câble `Startone` ou `DOREMiDi MTU-11` sur le PC ou la tablette Android ; la Web App pilote les LEDs de l'ESP32 par Wi-Fi. **Zéro modification matérielle, fonctionne immédiatement en Phases 1 et 2.**
2. **Solution B — Mode 2 SANS AUCUNE SOUDURE (Câble répartiteur USB-C OTG en Y — recommandé sur cette V1.0) :** Utilisez un petit adaptateur **USB-C OTG en Y avec prise d'alimentation 5V** entre le port `USB` (droite) de l'ESP32, l'interface MIDI et le chargeur 5V : le chargeur injecte le 5V directement sur le bus USB pour alimenter l'ESP32 ET le `DOREMiDi MTU-11`. *(Ne branchez alors pas un second chargeur sur le port `UART` simultanément.)*
3. **Solution C — Mode 2 par pontet PCB (non applicable sans pontet `USB_OTG` sérigraphié au verso) :** Sur les révisions qui exposent les pastilles `USB_OTG` / `IN-OUT`, un pont de soudure relie `5V` à `VBUS`. Sur la révision V1.0 reçue (verso lisse sans pastilles dédiées), privilégiez exclusivement la Solution A ou B.

### 7.2 Tableau de dépannage rapide

| Symptôme observé | Cause la plus probable | Action corrective immédiate |
| :--- | :--- | :--- |
| **La carte ESP32 ne s'allume pas du tout** | Chargeur USB-C PD utilisé sur clone sans résistances `CC` | Remplacer par un chargeur **USB-A 5V classique + câble USB-A → USB-C** sur le port `UART`. |
| **Le ruban LED reste totalement noir** | Ruban branché à l'envers (`DOUT` au lieu de `DIN`) ou fil `DATA` sur mauvaise broche | Vérifier le sens des flèches **`──►`** sur le PCB du ruban et contrôler le branchement sur **`GPIO 4`** + masse commune `GND`. |
| **Les LEDs scintillent ou affichent des couleurs aléatoires** | Masse `GND` mal enfoncée, fil `DATA` trop long ou driver non RMT | Enfoncer fermement le fil DuPont `GND` et vérifier que le firmware utilise `GPIO 4` via RMT+DMA. |
| **L'ESP32 reboote dès que beaucoup de LEDs s'allument** | Chute de tension (`brownout`) sur chargeur faible ou limiteur désactivé | Vérifier câble USB-A court/de bonne section + chargeur ≥ 2A ; confirmer le plafond firmware `≤ 850 mA / 35 %`. |
| **Aucune note reçue depuis le Yamaha Arius** | Inversion des fiches DIN 5 broches sur le `DOREMiDi MTU-11` | Croiser les fiches : **`IN` du câble → `MIDI OUT` du Yamaha**, **`OUT` du câble → `MIDI IN` du Yamaha**. |
| **Le `DOREMiDi` reste éteint branché sur l'ESP32 OTG** | Port `USB OTG` de la carte ne fournit pas le `5V VBUS` | Utiliser le **Mode 1 (WebMIDI sur PC/Android)** ou un **câble OTG en Y avec injection 5V**. |
| **`piano-yamaha.local` introuvable sur Android/tablette** | mDNS mal relayé par le routeur domestique ou ancien Android | Saisir l'adresse IP locale fixe/réservée du boîtier dans le profil matériel de la Web App. |
