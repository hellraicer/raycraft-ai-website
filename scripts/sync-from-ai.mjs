import fs from 'node:fs';
import path from 'node:path';

const readmePath = path.resolve('source-ai/README.md');
const docsSrc = path.resolve('source-ai/docs');
const docsDest = path.resolve('docs');
const indexPath = path.resolve('index.html');

// 1. Version aus source-ai/README.md lesen
const readme = fs.readFileSync(readmePath, 'utf8');
const versionMatch = readme.match(/\b(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?)\b/);

if (!versionMatch) {
  console.error('Keine Versionsnummer in source-ai/README.md gefunden.');
  process.exit(1);
}

const version = versionMatch[1];
console.log(`Gefundene Version: ${version}`);

// 2. Alle PNG-Bilder aus source-ai/docs/ nach docs/ kopieren
if (fs.existsSync(docsSrc)) {
  fs.mkdirSync(docsDest, { recursive: true });
  for (const file of fs.readdirSync(docsSrc)) {
    if (file.endsWith('.png')) {
      fs.copyFileSync(path.join(docsSrc, file), path.join(docsDest, file));
      console.log(`Bild kopiert: docs/${file}`);
    }
  }
}

// 3. Version in index.html aktualisieren
let html = fs.readFileSync(indexPath, 'utf8');

html = html.replace(
  /(<span class="(?:brand-)?badge">)v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?(<\/span>)/g,
  `$1v${version}$2`
);
html = html.replace(
  /(<title>[^<]*\()v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?(\)<\/title>)/g,
  `$1v${version}$2`
);
html = html.replace(
  /(©\s*\d{4}\s+RayCraft AI Plugin\s*\()v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?(\))/g,
  `$1v${version}$2`
);

fs.writeFileSync(indexPath, html, 'utf8');
console.log(`index.html erfolgreich auf v${version} aktualisiert.`);