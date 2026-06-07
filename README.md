# Glasfaser Bautagebuch

Digitales Bautagebuch für Glasfaserausbau mit Nextcloud-Integration.

## Live-URL nach Einrichtung
`https://DEIN-GITHUB-USER.github.io/bautagebuch`

---

## Schritt-für-Schritt Einrichtung

### 1. GitHub Repository anlegen

1. Auf https://github.com einloggen (oder kostenloses Konto erstellen)
2. "New repository" → Name: `bautagebuch` → Public → Create
3. Diese Dateien hochladen (Upload files) oder per Git pushen:

```bash
git clone https://github.com/DEIN-USER/bautagebuch.git
cp -r bautagebuch-dateien/* bautagebuch/
cd bautagebuch
git add .
git commit -m "Initial commit"
git push origin main
```

### 2. GitHub Pages aktivieren

1. Repository → **Settings** → **Pages**
2. Source: **GitHub Actions**
3. Nach dem ersten Push läuft die App automatisch unter:
   `https://DEIN-USER.github.io/bautagebuch`

### 3. Cloudflare Worker einrichten (CORS-Proxy, KOSTENLOS)

> Warum? Browser blockieren direkte Anfragen zur Nextcloud (CORS-Sicherheitsregel).
> Der Worker leitet sie durch — Nextcloud-Passwörter verlassen deinen Browser nie unverschlüsselt.

1. Konto auf https://workers.cloudflare.com erstellen (keine Kreditkarte nötig)
2. **Workers & Pages** → **Create** → **Create Worker**
3. Den kompletten Inhalt von `proxy/worker.js` einfügen
4. In Zeile 14 deine GitHub-Pages-Domain eintragen:
   ```js
   'https://DEIN-USER.github.io',
   ```
5. **Deploy** klicken
6. Worker-URL notieren: `https://xxx.deinname.workers.dev`

### 4. Nextcloud App-Passwort erstellen (IONOS)

> Niemals dein Login-Passwort verwenden — App-Passwörter sind sicherer und widerrufbar.

1. Nextcloud öffnen → oben rechts auf Profil-Icon → **Einstellungen**
2. Links: **Sicherheit**
3. Unten: **App-Passwörter** → Name eingeben (z.B. "Bautagebuch") → **Erstellen**
4. Das angezeigte Passwort kopieren (wird nur einmal angezeigt!)

### 5. App konfigurieren

1. App öffnen → als **admin** anmelden (Standard: admin / admin123)
2. **Einstellungen** öffnen
3. Ausfüllen:
   - **Nextcloud-URL**: `https://ihre-cloud.ionos.de`
   - **Benutzername**: dein Nextcloud-Benutzername
   - **App-Passwort**: das eben erstellte App-Passwort
   - **Basis-Ordner**: `/Bautagebuch/` (wird automatisch angelegt)
   - **Proxy-URL**: deine Cloudflare Worker URL
4. **Verbindung testen** → sollte ✓ erscheinen

### 6. Projekte in Nextcloud anlegen

Die App liest Ordner aus dem Basis-Ordner (`/Bautagebuch/`) als Projekte.
Einfach in Nextcloud Unterordner anlegen:
```
/Bautagebuch/
  /Los-1-Musterstrasse/
  /Los-2-Hauptstrasse/
  /Los-3-Ringstrasse/
```

### 7. Materialliste hochladen

Für jedes Projekt eine `material.xlsx` in den Projektordner legen:

**Spaltenstruktur der Excel-Datei:**
| Spalte A | Spalte B | Spalte C |
|----------|----------|----------|
| Positionsname | Artikelnummer | Einheit |
| Leerrohr Ø 50mm | ART-001 | ST |
| Muffe Inline | ART-002 | ST |
| Microduct 7×5 | ART-003 | ST |

Zeile 1 = Überschrift (wird übersprungen), ab Zeile 2 = Daten.

---

## Standard-Zugangsdaten

> **Sofort nach Einrichtung ändern!**

| Benutzer | Passwort | Rolle |
|----------|----------|-------|
| admin | admin123 | Administrator |
| techniker | tech123 | Techniker |
| material | material123 | Material-Manager |

Benutzer verwalten: Einstellungen → Benutzerverwaltung (nur Admin)

---

## Ordnerstruktur in Nextcloud nach Upload

```
/Bautagebuch/
  /Los-1-Musterstrasse/
    /2026-06-07/
      bericht.json      ← Alle Formulardaten als JSON
      foto_01.jpg
      foto_02.jpg
    /2026-06-08/
      bericht.json
      ...
  /material.xlsx        ← Materialliste für dieses Projekt
```

---

## Technischer Hintergrund: CORS-Problem & Lösung

Browser verbieten aus Sicherheitsgründen Anfragen von `github.io` direkt an `ionos.de`
(Cross-Origin Resource Sharing). Drei Lösungswege:

| Lösung | Aufwand | Kosten |
|--------|---------|--------|
| **Cloudflare Worker** (empfohlen) | 5 Min | Kostenlos (100k Req/Tag) |
| Netlify Function | 10 Min | Kostenlos |
| Eigener Server/VPS | hoch | ab ~3€/Monat |

Der Cloudflare Worker ist die einfachste Lösung. Er fungiert als Mittelsmann:
```
Browser → Cloudflare Worker → Nextcloud (IONOS)
         (CORS ✓)            (kein Browser = kein CORS-Problem)
```

---

## Datenschutz & Sicherheit

- Alle Daten werden in deiner eigenen Nextcloud gespeichert
- Nextcloud-Passwörter werden nur im `localStorage` des Browsers gespeichert
- Der Cloudflare Worker speichert keine Daten (stateless)
- Benutzer und Einstellungen: nur lokal im Browser (je Gerät)
- Für Mehrbenutzerbetrieb empfohlen: Backend mit Datenbank (Phase 2)
