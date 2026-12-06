# ADR 0003 — Compatibilité Piano Acoustique via Micro (`Mode 3 — AcousticMicTransport`)

- **Statut :** Accepté
- **Date :** 2026-12-05
- **Décideurs :** Souryan Augé (`Chryzalide`) & Agent d'architecture

---

## 1. Contexte et objectifs

Jusqu'à présent, `LuceKeys` s'appuyait exclusivement sur des événements MIDI (clavier virtuel en Mode 0, WebMIDI USB en Mode 1, ou ESP32 USB-MIDI Host en Mode 2). Or, deux cas d'usage majeurs échappent au MIDI filaire :
1. **Les pianos acoustiques (droits ou à queue)** — par exemple chez un professeur de piano ou dans un foyer équipé d'un piano non électronique — dépourvus de port USB ou DIN MIDI.
2. **Les appareils iPadOS / iOS (Safari)** en déplacement sans câble USB ni interface `ESP32` Mode 2 active, car Safari ne supporte pas WebMIDI mais supporte nativement la capture micro via `getUserMedia` en HTTPS (`https://app.lucekeys.com`).

Par ailleurs, le ruban LED `WS2812B` piloté par `ESP32-S3` est déjà totalement indépendant du MIDI : posé au-dessus d'un piano acoustique 88 touches, il peut guider le jeu sans connexion électrique au piano.

---

## 2. Décisions actées

### 2.1 Nouveau transport abstrait `AcousticMicTransport` (`IMidiTransport`)
- Ajouter une nouvelle implémentation côté navigateur respectant l'interface [`IMidiTransport`](../../packages/shared-protocol/src/transports.ts) (`kind: 'audio-mic'`), émettant des événements normalisés `MidiEvent` (`noteOn` / `noteOff`) vers [`PracticeEngine`](../../packages/music-core/src/practice-engine.ts).
- Ce mode constitue le **Mode 3 (Micro Piano Acoustique)**, interchangeable avec les Modes 0, 1 et 2 sans modifier la logique pédagogique cœur.

### 2.2 Stratégie d'implémentation incrémentale en 2 niveaux
Un simple détecteur de hauteur monophonique (type YIN / accordeur) échoue sur les accords, les deux mains et la résonance du piano acoustique. L'implémentation se fait donc en deux étapes :

1. **Niveau 1 (Phase 3 — DSP guidé par la partition / *score-informed*) :**
   - Traitement audio temps réel dans un **`AudioWorklet`** dédié (FFT / CQT + détection d'attaque par *spectral flux* + profil d'harmoniques).
   - Au lieu de classifier à l'aveugle parmi 88 touches, le détecteur vérifie prioritairement la présence des hauteurs attendues à l'instant courant (`expectedNotes` fournies par `PracticeEngine`) et de leurs harmoniques.
   - **Avantages :** très fiable sur les mélodies et accords de 3 à 5 notes en modes *Wait-for-me* et *Play-along*, latence cible **`40–80 ms`**, faible consommation CPU/batterie sur tablette, zéro modèle IA lourd à télécharger, 100 % **MIT**, compatible Chrome, Firefox et **Safari iOS/iPadOS**.
2. **Niveau 2 (Phase 5 — Transcription polyphonique IA temps réel) :**
   - Fenêtre glissante exécutée en **ONNX / WASM / WebGPU** dérivée de `Basic Pitch` (**Apache-2.0**).
   - Permet la détection non guidée de notes arbitraires pour le **Mode Libre (*Artist*)** et la détection fine de fausses notes hors partition (latence cible **`100–200 ms`**).

### 2.3 Garde-fous audio, réseau et pédagogiques obligatoires
1. **Capture micro brute (`getUserMedia`) :** désactiver impérativement `echoCancellation: false`, `noiseSuppression: false` et `autoGainControl: false`, sans quoi les navigateurs filtrent ou écrasent les notes tenues du piano.
2. **Anti-auto-écoute (larsen logique) :** lorsque `AcousticMicTransport` est actif, couper automatiquement le synthétiseur local de `PlaybackController` (`audioMuted = true`) afin que le micro ne valide pas le son issu des haut-parleurs de la tablette. L'accompagnement de l'autre main ou le métronome restent utilisables avec un casque audio.
3. **Politique de tolérance acoustique dans `PracticeEngine` :**
   - En mode micro, ne pas pénaliser immédiatement la moindre résonance, harmonique ou bruit ambiant (ex. parole du professeur) comme une fausse note (`misses++` / LED rouge uniquement sur attaque forte non ambiguë, ou désactivation de la pénalité *wrong* en *Wait-for-me* acoustique).
   - Intégrer une tolérance d'accordage de **`±35 cents`** ainsi qu'une calibration rapide du diapason (`A4 = 440–442 Hz`, fréquent sur pianos acoustiques).
4. **En-tête HTTP `Permissions-Policy` (`app.lucekeys.com`) :** autoriser explicitement `microphone=(self)` aux côtés de `midi=(self)` et `serial=(self)` dans la configuration Nginx de production.

### 2.4 Intégration matérielle sur piano acoustique
- Le boîtier `ESP32-S3` + ruban `WS2812B` fonctionne déjà sans aucune liaison MIDI avec le piano.
- Pour la pose sur un piano acoustique verni (droit ou à queue), la documentation DIY et la vitrine `lucekeys.com` doivent recommander une **fixation amovible non abrasive** (bande feutrine/silicone ou réglette amovible sans colle permanente, n'entravant pas la fermeture du cylindre).

---

## 3. Conséquences
- `packages/shared-protocol` étendra le type `IMidiTransport['kind']` avec `'audio-mic'` lors de l'implémentation Phase 3.
- `apps/web` et `deploy/vps/nginx-proxy/lucekeys-app.conf` préparent dès maintenant l'autorisation `microphone=(self)` dans `Permissions-Policy`.
- Aucune dépendance `GPL` / `LGPL` n'est introduite (code DSP maison sous `MIT`, futur modèle streaming `Apache-2.0`).
- La feuille de route publique sur la vitrine `lucekeys.com` (`Chryzalide/lucekeys-site`) intègre cette compatibilité piano acoustique comme proposition de valeur différenciante.
