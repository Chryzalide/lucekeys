# Déploiement HTTPS de la PWA LuceKeys (`app.lucekeys.com`) sur le VPS Ubuntu 24.04

Cette procédure s'intègre **exactement** dans l'architecture existante de ton VPS (`aopilot-proxy-nginx-1`, réseau `aopilot-public`, certificats `/etc/letsencrypt`, webroot `/var/www/certbot`, confs dans `/opt/aopilot-proxy/conf.d/`), **sans modifier aucun vhost, conteneur ou règle `.htpasswd`/`auth_basic` existante**.

> **Important disque (`~81 %` utilisés sur `/dev/sda1`) :** ne fais aucun `npm`/`pnpm build` ni build ESP-IDF sur le VPS. L'image `ghcr.io/chryzalide/lucekeys-web:latest` (~45 Mo) est construite dans GitHub Actions (ou localement sur ton PC).

---

## 1. Prérequis DNS (chez ton registrar `lucekeys.com`)

Crée un enregistrement `A` pointant vers l'IP publique de ton VPS :
- `app.lucekeys.com` → `<IP_VPS>`
- *(Plus tard pour la vitrine)* `@` (`lucekeys.com`) et `www.lucekeys.com` → `<IP_VPS>`

*(Optionnel sur le VPS si tu veux libérer ~7,5 Go de cache Docker inutilisé : `docker builder prune`.)*

---

## 2. Démarrer le conteneur `lucekeys-app` sur le VPS

Sur le VPS :

```bash
mkdir -p /home/aopilot_admin/projets/lucekeys-app
cd /home/aopilot_admin/projets/lucekeys-app
# Copie deploy/vps/docker-compose.app.yml ici sous le nom compose.yaml (ou docker-compose.yml)
```

### Option A — Via GHCR (recommandé après le premier push GitHub + workflow `release.yml` ou `workflow_dispatch`)
```bash
docker compose pull
docker compose up -d
docker inspect lucekeys-app --format '{{.State.Health.Status}}'
```

### Option B — Immédiate depuis ton PC avant même de publier sur GitHub
Sur ton PC Linux (à la racine du dépôt) :
```bash
docker build -f apps/web/Dockerfile -t ghcr.io/chryzalide/lucekeys-web:latest .
docker save ghcr.io/chryzalide/lucekeys-web:latest | gzip | ssh <TON_ALIAS_VPS> 'gunzip | docker load'
```
Puis sur le VPS dans `/home/aopilot_admin/projets/lucekeys-app` :
```bash
docker compose up -d
```

---

## 3. Activer le vhost Nginx + Certificat Let's Encrypt (zéro coupure)

1. **Étape 1 — Bootstrap HTTP uniquement** (nécessaire pour que `nginx -t` passe avant que `/etc/letsencrypt/live/app.lucekeys.com/` n'existe) :
   ```bash
   sudo cp lucekeys-app.http-bootstrap.conf /opt/aopilot-proxy/conf.d/lucekeys-app.conf
   docker exec aopilot-proxy-nginx-1 nginx -t && docker exec aopilot-proxy-nginx-1 nginx -s reload
   ```

2. **Étape 2 — Obtenir le certificat TLS Certbot (webroot existant `/var/www/certbot`)** :
   ```bash
   sudo certbot certonly --webroot -w /var/www/certbot -d app.lucekeys.com
   ```

3. **Étape 3 — Basculer sur la configuration HTTPS finale** :
   ```bash
   sudo cp lucekeys-app.conf /opt/aopilot-proxy/conf.d/lucekeys-app.conf
   docker exec aopilot-proxy-nginx-1 nginx -t && docker exec aopilot-proxy-nginx-1 nginx -s reload
   ```

---

## 4. Vérifications post-déploiement

```bash
# Redirection HTTP -> HTTPS + statut 200
curl -I http://app.lucekeys.com
curl -I https://app.lucekeys.com

# Vérifier que le Service Worker n'est pas mis en cache de manière agressive
curl -I https://app.lucekeys.com/sw.js | grep -i cache-control
```

Puis sur **tablette Android (Chrome)** :
1. Ouvrir `https://app.lucekeys.com` → menu Chrome → **Installer l'application**.
2. Brancher le `Startone MK-300` en USB-C (Mode 1 WebMIDI) → vérifier la détection MIDI.
3. Aller dans **Réglages → ESP32 & OTA**, saisir `piano-startone.local` (ou l'IP locale du boîtier), cliquer **Connecter LEDs** et accepter la permission Chrome **Accès au réseau local / Appareils à proximité**.
4. Finaliser la calibration 2 clics et tester une mise à jour OTA Wi-Fi avec `lucekeys.bin`.

---

## 5. Durcissement recommandé (`aopilot-proxy-nginx-1`) & Vitrine `lucekeys.com`

1. **Empêcher toute fuite SSL inter-domaines (catch-all `default_server`) :**
   Si un domaine ou sous-domaine pointe vers l'IP du VPS sans bloc `listen 443 ssl` correspondant, Nginx bascule par défaut sur le premier vhost SSL configuré (ex. `datadosomething.com`). Avant d'ajouter un vhost catch-all, vérifier qu'aucun fichier existant ne déclare déjà `default_server` sur `443` :
   ```bash
   docker exec aopilot-proxy-nginx-1 nginx -T | grep default_server
   ```
   Puis ajouter `/opt/aopilot-proxy/conf.d/00-default-reject.conf` :
   ```nginx
   server {
       listen 443 ssl default_server;
       listen [::]:443 ssl default_server;
       ssl_reject_handshake on;
   }
   ```
   *(N'ajouter `listen [::]:443 ssl default_server;` que si IPv6 est activé sur le conteneur/hôte.)*

2. **Cohérence IPv4 / IPv6 (`A` vs `AAAA`) :**
   Si des enregistrements DNS `AAAA` existent chez le registrar pour `app.lucekeys.com` ou `lucekeys.com`, ajouter explicitement `listen [::]:80;` et `listen [::]:443 ssl;` dans les vhosts LuceKeys afin d'éviter qu'un client IPv6 ne retombe sur un autre vhost.

3. **Vitrine `lucekeys.com` & `www.lucekeys.com` :**
   Plutôt qu'une redirection temporaire vers `app.lucekeys.com`, `lucekeys.com` et `www.lucekeys.com` sont gérés directement par le chantier vitrine **`Chryzalide/lucekeys-site`** (vhost séparé `/opt/aopilot-proxy/conf.d/lucekeys-site.conf`, certificat Let's Encrypt dédié `/etc/letsencrypt/live/lucekeys.com/`, et `Permissions-Policy: serial=(self)` sur `/flash` pour ESP Web Tools).
