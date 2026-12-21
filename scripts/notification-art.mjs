// Run with node scripts/notification-art.mjs. Windows needs real PNG files outside app.asar.
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Bot, CircleAlert, ArrowDownToLine, MessageCircle, Terminal, Check, MessageCircleQuestion, ShieldCheck } from 'lucide-react';

const dir = new URL('../build/notices/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
async function draw(name, w, h, body) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`);
  fs.writeFileSync(new URL(name + '.png', dir), await page.screenshot({ omitBackground: true }));
}

const icons = {
  agent: [Bot, '#ccbdff'], cli: [Terminal, '#92dfff'], chat: [MessageCircle, '#8af3d5'],
  update: [ArrowDownToLine, '#c8f169'], done: [Check, '#c8f169'], error: [CircleAlert, '#ffada0'],
  question: [MessageCircleQuestion, '#ffdb91'], approval: [ShieldCheck, '#ffcf87']
};
for (const [name, [icon, color]] of Object.entries(icons)) {
  const shape = renderToStaticMarkup(createElement(icon, { size: 34, strokeWidth: 2.1, color }));
  await draw(name, 64, 64, `
  <defs><linearGradient id="t" x2=".7" y2="1"><stop stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}" stop-opacity=".04"/></linearGradient></defs>
  <rect width="64" height="64" fill="#151522" rx="18"/><rect x="1" y="1" width="62" height="62" rx="17" fill="url(#t)" stroke="${color}" stroke-opacity=".46" stroke-width="2"/>
  <g transform="translate(15 15)">${shape}</g>`);
}

// Night flight. Deterministic stars, contours and foreground trees at toast scale.
let seed = 42;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const repeat = (n, fn) => Array.from({length:n}, (_,i) => fn(i)).join('');
const stars = repeat(115, () => `<circle cx="${random()*480}" cy="${random()*150}" r="${.3+random()*.75}" fill="white" opacity="${.2+random()*.7}"/>`);
const pines = (x, base, h) => `<path transform="translate(${x} ${base}) scale(${h/100})" d="M0 -100 L-9 -63 -4 -65 -15 -40 -8 -44 -22 -9 -3 -13 -3 8 3 8 3 -13 22 -9 8 -44 15 -40 4 -65 9 -63Z"/>`;
const forest = repeat(112, i => {
  const x = i * 4.5, bank = Math.max(0, (Math.abs(x - 220) - 78) / 160);
  return pines(x, 246 - bank * 64, 6 + random() * (12 + bank * 47));
});
await draw('flight', 480, 236, `
<defs>
  <linearGradient id="sky" x2=".18" y2="1"><stop stop-color="#10112b"/><stop offset=".45" stop-color="#343479"/><stop offset=".74" stop-color="#9986df"/><stop offset="1" stop-color="#ffccad"/></linearGradient>
  <radialGradient id="light"><stop stop-color="#fff4a8"/><stop offset=".34" stop-color="#ffba94" stop-opacity=".75"/><stop offset="1" stop-color="#ff8eba" stop-opacity="0"/></radialGradient>
  <linearGradient id="moon" x2=".35" y2="1"><stop stop-color="#feffda"/><stop offset="1" stop-color="#c8f169"/></linearGradient>
  <linearGradient id="trail"><stop stop-color="#a692ff" stop-opacity="0"/><stop offset=".5" stop-color="#9bcfff"/><stop offset="1" stop-color="#ecffa6"/></linearGradient>
  <linearGradient id="plane" x2=".5" y2="1"><stop stop-color="white"/><stop offset=".84" stop-color="#c8f169"/></linearGradient>
  <path id="spark" d="M0 -7Q.6 -.6 5 0Q.6 .6 0 7Q-.6 .6 -5 0Q-.6 -.6 0 -7" fill="#ffffde"/>
  <filter id="glow" x="-80%" y="-120%" width="260%" height="340%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<rect width="480" height="236" fill="url(#sky)"/>
<ellipse cx="199" cy="197" rx="200" ry="101" fill="url(#light)"/>
${stars}
<g opacity=".4" stroke="#bcb6fc"><path d="M24 80l58 -31M393 28l42 -22M167 44l32 -17"/></g>
<g transform="translate(98 77) rotate(-20)">
  <circle r="38" fill="#ddeea1" opacity=".15" filter="url(#glow)"/>
  <ellipse rx="63" ry="10" fill="none" stroke="#efeaff" stroke-width="1.6"/>
  <circle r="32" fill="url(#moon)"/>
  <path d="M-32 0A32 32 0 0 0 32 0Q0 15 -32 0" fill="#84c48c" opacity=".65"/>
  <path d="M-63 0A63 10 0 0 0 63 0" fill="none" stroke="#fff" stroke-width="3"/>
  <circle cx="53" cy="5" r="4" fill="#fff"/>
</g>
<use href="#spark" x="48" y="36"/><use href="#spark" x="204" y="81"/><use href="#spark" x="401" y="113"/><use href="#spark" x="364" y="47"/>
<g fill="none" stroke-linecap="round">
  <path id="line" d="M-34 159C102 116 174 205 278 100" stroke="url(#trail)" stroke-width="3"/>
  <use href="#line" stroke-width="8" filter="url(#glow)"/>
  <path d="M120 155Q210 179 264 119" stroke="url(#trail)" stroke-dasharray="1 7" stroke-width="2"/>
</g>
<g transform="translate(242 32)">
  <path fill="#7daf77" d="M3 41L99 5 36 80 29 55Z"/>
  <path fill="#dbff83" d="M36 80L55 62 42 56Z"/>
  <path fill="url(#plane)" d="M0 40L104 0 72 77 42 57 91 12 29 51Z"/>
  <path fill="#fffff6" d="M0 40L104 0 29 51Z"/>
</g>
<path fill="#7067ad" d="M0 148L45 122 97 158 123 150 169 174 203 166 240 181 304 148 322 154 395 122 432 140 480 108V236H0Z"/>
<path fill="#484184" d="M0 115L47 146 68 141 117 171 138 167 215 196 254 176 267 180 335 149 362 153 426 121 480 143V236H0Z"/>
<path fill="#282855" d="M0 137Q58 148 117 184T230 211Q339 195 390 164T480 127V236H0Z"/>
<g fill="#13162f">${forest}<path d="M0 176Q134 238 213 229T480 171V236H0Z"/>${pines(25,188,87)}${pines(450,192,92)}${pines(427,203,68)}${pines(65,203,57)}</g>
`);
await browser.close();
