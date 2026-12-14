// Αντιγράφει το runtime του Capacitor για browser στο www/vendor/, ώστε η εφαρμογή (απλή JavaScript,
// χωρίς bundler) να φτάνει στα plugins του κινητού με registerPlugin(), όπως μια κανονική εφαρμογή Capacitor.
// Το τρέχει το «npm run android:sync».
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(app, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js');
if (!existsSync(src)) {
  console.error(`Δεν βρέθηκε το ${src}. Τρέξε πρώτα «npm install».`);
  process.exit(1);
}
mkdirSync(join(app, 'www', 'vendor'), { recursive: true });
copyFileSync(src, join(app, 'www', 'vendor', 'capacitor.js'));
console.log('OK: www/vendor/capacitor.js');
