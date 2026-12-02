import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const output = resolve(root, 'dist');
const publicFiles = ['showcase.html', 'showcase.css', 'showcase.js', 'developer.html', 'developer.css', 'developer.js', 'index.html', 'styles.css', 'app.js', 'DESIGN-SYSTEM.md', 'business.html', 'business.css', 'business.js', 'business-landing.js', 'billing.html', 'billing.js', 'billing.css', 'personal.html', 'personal.js', 'personal.css'];
const publicAssets = ['assets/speakira-video-conversation.png', 'assets/speakira-front-desk.jpg', 'assets/speakira-shared-journey.jpg', 'assets/speakira-colleagues.jpg', 'assets/speakira-original-hero.jpg', 'assets/speakira-campus-shared-phone.jpg', 'assets/speakira-airport-help.jpg', 'assets/speakira-restaurant-order.jpg'];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(resolve(output, 'assets'), { recursive: true });
await mkdir(resolve(output, 'business'), { recursive: true });
await mkdir(resolve(output, 'billing'), { recursive: true });
await cp(resolve(root, 'billing/catalog.mjs'), resolve(output, 'billing/catalog.mjs'));
await cp(resolve(root, 'billing/stripe-environment.mjs'), resolve(output, 'billing/stripe-environment.mjs'));
await cp(resolve(root, 'billing/access-presentation.mjs'), resolve(output, 'billing/access-presentation.mjs'));
await cp(resolve(root, 'business/catalog.mjs'), resolve(output, 'business/catalog.mjs'));

for (const file of publicFiles) {
  await cp(resolve(root, file), resolve(output, file));
}
for (const file of publicAssets) {
  await cp(resolve(root, file), resolve(output, file));
}

console.log(`Prepared ${publicFiles.length} static files and ${publicAssets.length} image asset in dist/.`);
