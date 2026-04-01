# Claude Code Prompt — Zeiterfassung Tennisschule

## Kontext
Ich habe ein fertiges Zeiterfassungs-Tool für die Vilstal Tennisschule als React + Vite Projekt vorbereitet. Alle Dateien liegen im Ordner `Zeiterfassung` auf meinem Desktop. Das Projekt muss auf Vercel deployed werden mit Vercel KV als persistente Datenbank — genau wie mein Courtside-Projekt.

## Was bereits da ist
- `package.json` — Dependencies (React 18, Vite 5, @vercel/kv)
- `vite.config.js` — Vite config mit API proxy für dev
- `index.html` — Entry point mit PWA meta tags
- `src/main.jsx` — React entry
- `src/index.css` — Global styles (Bebas Neue + DM Sans)
- `src/App.jsx` — Komplette App (~960 Zeilen, single file)
- `api/kv.js` — Vercel serverless function für KV read/write
- `vercel.json` — Rewrites für API + SPA
- `public/manifest.json` — PWA manifest
- `public/favicon.svg` — Favicon
- `.gitignore`

## Was du tun musst

### 1. Git + GitHub Repo aufsetzen
```bash
cd ~/Desktop/Zeiterfassung
git init
git add .
git commit -m "Initial commit: Zeiterfassung Vilstal Tennisschule"
```
Erstelle ein neues GitHub Repo namens `zeiterfassung-tennisschule` und pushe dahin.

### 2. Dependencies installieren & testen
```bash
npm install
npm run dev
```
Die App sollte auf localhost laufen. Ohne Vercel KV wird der API call fehlschlagen — das ist okay für local dev. Für lokales Testen kannst du den Storage temporär auf localStorage umstellen.

### 3. Vercel Deployment
```bash
npx vercel link
npx vercel env pull
```
- Verbinde mit Vercel
- Erstelle einen **Vercel KV Store** im Vercel Dashboard (Storage → KV → Create)
- Verbinde den KV Store mit dem Projekt
- Die Env-Variablen (KV_REST_API_URL, KV_REST_API_TOKEN etc.) werden automatisch gesetzt

### 4. Deploy
```bash
npx vercel --prod
```

## Wichtige Details

### Architektur
- **Frontend**: React + Vite, single page app
- **Backend**: Vercel Serverless Function (`/api/kv.js`) als Proxy zu Vercel KV
- **Datenbank**: Vercel KV (Redis), zwei Keys: `zeiterfassung-entries` und `zeiterfassung-payouts`
- **Auth**: Keine — nur ein User (Dominik)

### Features
- Tagesansicht mit manuellem Eintragen (On Court / Administrativ)
- Mini-Kalender Dropdown in der Tagesansicht
- Wochenansicht mit Balkendiagramm
- Monatsansicht mit Kalender-Grid
- Gesamtübersicht mit allen Monaten
- 165€/Monat Budget-Tracker (15,50€/h netto, ~10h39min = 165€)
- Ansparkonto: Stunden über 165€ werden angespart, rollieren in den nächsten Monat
- Auszahlungsfunktion für angesparte Stunden
- CSV Export (Tag/Woche/Monat/Gesamt)
- Einträge bearbeiten + löschen

### Design System
- Farben: Brown `#3B2F1E`, Orange `#E85D1A`, Green `#3DA512`, `#2D6B1E`, Cream `#FAF7F2`, Sand `#E8E0D4`
- Fonts: Bebas Neue (Display), DM Sans (Body)
- Branding: "VILSTAL TENNISSCHULE"

### Bekannte Hinweise
- `toKey()` nutzt lokale Zeitzone (kein UTC) — wichtig für deutsche Zeitzonen
- Budget-Berechnung läuft mit Dezimalminuten (638.71 = 165€), Anzeige rundet auf volle Minuten
- Keine `confirm()` Dialogs — stattdessen Custom-Modal für Löschbestätigung
