# secretary-database

**Γραμματέας (Secretary)** is an app that gives business owners a voice-run secretary, with all their data available at any moment: contacts, income and expenses, invoices, reminders and daily briefings. It works in Greek and English.

- [`grammateas/app`](grammateas/app/README.md): the app (browser, and Android through Capacitor)
- [`grammateas/bridge`](grammateas/bridge): the program on the office computer that passes invoices to the invoicing software and keeps backups
- [Full guide, in Greek](grammateas/README.md)

**Quick start (Windows):** double-click `grammateas\bridge\start-bridge.cmd`, then open http://localhost:8787/

**Status:** invoices are issued in test mode only (`mock`) until the bridge is connected to a real invoicing program.

License: [MIT](grammateas/LICENSE)
