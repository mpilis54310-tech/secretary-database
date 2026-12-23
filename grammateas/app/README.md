# Secretary: the app

**A private organizer for your business:** contacts, money, invoices and reminders in one calm place, run by voice.

This folder is the app itself. The whole system, including the office-computer bridge that passes invoices to your invoicing program, the phone calls and the Android build, is described in Greek in the [main README](../README.md).

## What it does

- **Today:** your money this month (in, out, profit), who owes you, what's overdue and what's due today.
- **Contacts:** clients, suppliers and others. Each contact shows their invoices, payments and reminders.
- **Money:** record income and expenses by category, browse month by month, and see where the money went.
- **Invoices:** create numbered invoices with VAT, print them or save them as PDF, and mark them paid. The payment is added to your money records automatically. With the bridge connected, an invoice is issued officially by the invoicing program on the office computer.
- **Reminders:** calls, follow-ups and deadlines, linked to the right contact. Give one a time and the secretary calls you then.
- **Voice (Greek and English):** press the microphone (or `V`) and say what you want: «κόψε τιμολόγιο στη Sara 500 συν ΦΠΑ», «άλλαξε το τηλέφωνο του Γιάννη σε …», «θύμισέ μου αύριο στις 10 να πάρω τον Γιάννη», "who owes me?". Every change can be undone right after; issuing an official invoice always asks first.
- **Calls:** a daily briefing at the time you choose, calls for reminders, and urgent calls when something is overdue or needs a check (on by default, 09:00–21:00; change it in Settings).
- **PIN lock (optional):** locks after a few idle minutes, with a growing wait after 5 wrong tries.
- **Design:** 9 templates, menu position, density and live effects, including numbers that count up on every page (with their own switch). On a phone, press the palette button at the top.
- **Greek and English:** switch the whole app with the 🌐 button.
- **Search, backup and export to CSV, light and dark mode.**

## Your data is private

Everything is stored on the device, in the browser's own storage (IndexedDB). There are no accounts, no analytics and no tracking. The optional bridge runs on **your own** computer and keeps backups there. Voice is turned into text by the phone's or browser's speech service (Google, Apple or Microsoft).

If you turn on the optional natural voice (Azure, with your own key), whatever is read aloud, including names and amounts, is sent to Microsoft to be turned into sound.

The PIN lock keeps other people out of the app on your device. It does **not** encrypt the stored data, and a forgotten PIN cannot be recovered, so keep a backup. Backups never contain the PIN, the Azure key or the bridge key.

## Run it

- **With the bridge** (recommended): double-click `../bridge/start-bridge.cmd`, then open http://localhost:8787/
- **The app alone, on Windows:** right-click `serve.ps1` → *Run with PowerShell*, then open http://localhost:8080/
- **With Python:** `python -m http.server 8080 --directory www`, then open http://localhost:8080/

Click **Try with sample data** on the first screen to try it out. You can erase the sample data later in Settings.

The microphone works on `https` pages and on `localhost` only. A phone opening the computer's address over plain `http` can type commands but not speak them: use the Android app, or HTTPS through Tailscale (see the main README).

## Android

```
npm install
npx cap add android
npm run android:setup     # microphone, notifications, exact alarms, LAN access
npm run android:sync      # copies www/ into the Android project, after every change
npx cap open android
```

Needs Node.js 24 or newer and Android Studio.

## Tests

With either server running, open `/tests/` (for example http://localhost:8787/tests/) to run the 94 logic, voice, bridge, briefing and security tests in your browser.

## How it's built

Plain HTML, CSS and JavaScript modules, with no framework and no build step.

```
www/index.html            page shell
www/manifest.webmanifest  install as an app, with "speak" and "briefing" shortcuts
www/css/styles.css        all styling (light and dark)
www/js/boot.js            applies the saved look before first paint, blocks foreign frames
www/js/app.js             navigation and startup
www/js/lock.js            PIN lock (tested)
www/js/design.js          templates, motion and the live clock
www/js/logic.js           money, VAT, invoice and date calculations (tested)
www/js/db.js              device storage
www/js/forms.js           add/edit forms
www/js/ui.js              small UI helpers
www/js/sample.js          example data
www/js/i18n.js            Greek / English texts
www/js/voice.js           the secretary's panel: listens, asks, runs commands
www/js/voice-parse.js     turns a spoken sentence into a command (tested)
www/js/speech.js          microphone and voice, in the browser and on Android
www/js/briefing.js        what the secretary says when it calls (tested)
www/js/call.js            calls: schedule, notifications, the incoming-call screen
www/js/bridge.js          talks to the bridge on the office computer
www/js/invoicing.js       the invoice as the invoicing program receives it
www/js/views/*.js         one file per screen
www/tests/                browser-based tests
capacitor.config.json     Android app settings
android-setup.ps1         adds Android permissions after "npx cap add android"
tools/vendor-core.mjs     copies Capacitor's runtime into www/vendor/ for the Android app
```

## License

MIT. See [LICENSE](../LICENSE).
