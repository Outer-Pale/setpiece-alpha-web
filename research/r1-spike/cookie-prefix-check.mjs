// SPIKE R1 (OP-418): does Chromium keep a Secure cookie from http://localhost, and does it enforce __Host-Http-?
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
await p.goto('http://localhost:3000/');
const r = await p.evaluate(() => {
  document.cookie = '__Host-Http-forged=1; Secure; Path=/';   // script may not set a __Host-Http- cookie
  document.cookie = 'plain_secure=1; Secure; Path=/';          // a Secure cookie on http://localhost
  return document.cookie;
});
console.log(JSON.stringify({ browser: b.version(), documentCookieAfter: r }));
await b.close();
