# Kharcha Split 🧾

Expense splitter for Indian hostels and flats. Split mess bills, Wi-Fi, groceries and auto fares, see **who owes whom**, pay by **UPI**, and send **WhatsApp reminders**. Works in **English, हिंदी and मराठी**.

No build step and no frameworks. It is plain HTML, CSS and JavaScript.

## Version 1: Offline app (works right now)

1. Unzip the folder.
2. Run a small web server in it (needed for the installable app):
   ```
   cd kharcha-split
   python3 -m http.server 8000
   ```
   Open http://localhost:8000 in Chrome. (Opening `index.html` directly also works, but the install and offline features need a server.)
3. Tap **Try with sample data** to explore.

Features: groups and members with UPI IDs, expenses (equal, selected people, exact amounts), 8 categories, monthly repeating expenses, search and filter, simplified settlements, UPI Pay button, WhatsApp reminders, payment history, monthly donut and bar charts, shareable summary, dark mode, JSON backup and restore, Undo on deletes.

Money is stored in whole paise, so balances always add up to exactly zero.

## Version 2: Online sync and installable app

### Install on a phone (PWA)
Put the folder on any HTTPS host (see Hosting below). Open the link in Chrome on Android, then use **Install app** in Settings, or the browser menu → *Add to Home screen*. It then opens full screen and works offline.

### Online sync between roommates
This is optional and off until you add a free Firebase project:

1. Go to https://console.firebase.google.com and create a project.
2. Add a **Web app** and copy the `firebaseConfig` object.
3. Paste it into `js/firebase-config.js` (replace `window.KS_FIREBASE_CONFIG = null;`).
4. **Build → Authentication → Sign-in method →** enable **Anonymous**.
5. **Build → Firestore Database →** create a database, then **Rules** → paste the contents of `firestore.rules` → Publish.
6. Host the app (below).

Use: open a group → **Invite** → **Share group online** → send the 8-letter code on WhatsApp. Roommates tap **Join with code**, pick their name, and every change appears on all phones. Edits made offline sync when the phone is back online. Two people can edit at once: the newest edit to each item wins, and deletes are kept.

Privacy note: the invite code acts as the group's password, so share it only with roommates. Groups cannot be listed or searched.

### Hosting (free)
Upload the folder to Netlify Drop (drag and drop at app.netlify.com/drop), GitHub Pages or Firebase Hosting. When you change app files, bump `CACHE_VERSION` in `sw.js` so phones pick up the update.

## Tests
```
node tests/calc.test.js
```
Checks splitting, balances, debt simplification, recurring dates, sync merge and UPI links.

## Project layout
```
index.html          app shell
css/styles.css      all styling (colors are variables at the top)
js/calc.js          money maths, settlements, merge (no DOM)
js/i18n.js          all text in en / hi / mr
js/storage.js       localStorage, backup export and import
js/charts.js        canvas donut and bar charts
js/sync.js          Firebase sync (version 2)
js/firebase-config.js  your Firebase keys go here
js/app.js           screens and actions
sw.js, manifest.json, icons/   installable offline app
firestore.rules     database security rules
```

## Ideas for later
Receipt photos, CSV export, per-category budgets, push reminders, real UPI payment confirmation (needs a payment gateway).
