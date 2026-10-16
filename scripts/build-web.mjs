import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const output = resolve(root, 'dist');
const publicFiles = ['index.html', 'styles.css', 'app.js', 'DESIGN-SYSTEM.md', 'business.html', 'business.css', 'business.js', 'business-landing.js'];
const publicAssets = ['assets/avello-front-desk.jpg', 'assets/avello-shared-journey.jpg', 'assets/avello-colleagues.jpg', 'assets/avello-original-hero.jpg', 'assets/avello-campus-shared-phone.jpg'];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(resolve(output, 'assets'), { recursive: true });
await mkdir(resolve(output, 'business'), { recursive: true });
await cp(resolve(root, 'business/catalog.mjs'), resolve(output, 'business/catalog.mjs'));

for (const file of publicFiles) {
  await cp(resolve(root, file), resolve(output, file));
}
for (const file of publicAssets) {
  await cp(resolve(root, file), resolve(output, file));
}

console.log(`Prepared ${publicFiles.length} static files and ${publicAssets.length} image asset in dist/.`);
