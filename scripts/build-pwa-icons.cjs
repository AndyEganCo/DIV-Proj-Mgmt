const { chromium } = require('playwright')
const path = require('path')
// Renders the PWA icons in public/icons. Run from the repo root: node scripts/build-pwa-icons.cjs
const root = path.resolve(__dirname, '..')
const font = 'data:font/woff2;base64,' + require('fs').readFileSync(path.join(root, 'node_modules/@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2')).toString('base64')
// pad: fraction of canvas kept clear around the mark (maskable needs ~10% safe zone each side)
const svg = (pad, rounded) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#001E62"/><stop offset="100%" stop-color="#080E2B"/></linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#00ABFA"/><stop offset="60%" stop-color="#0762C8"/><stop offset="100%" stop-color="#E4002B"/></linearGradient>
  </defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#bg)"/>
  <g transform="translate(256 256) scale(${1 - pad * 2}) translate(-256 -256)">
    <circle cx="256" cy="256" r="178" fill="none" stroke="url(#ring)" stroke-width="44"/>
    <text x="256" y="256" dy="0.355em" text-anchor="middle" font-family="Mont" font-weight="700" font-size="200" fill="#fff">D</text>
  </g>
</svg>`
const jobs = [
  ['icon-192.png', 192, 0.08, false],
  ['icon-512.png', 512, 0.08, false],
  ['icon-maskable-512.png', 512, 0.2, false],
  ['apple-touch-icon.png', 180, 0.12, false],
]
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage()
  for (const [name, size, pad, rounded] of jobs) {
    await p.setViewportSize({ width: size, height: size })
    await p.setContent(`<style>@font-face{font-family:Mont;src:url(${font});font-weight:100 900}html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg(pad, rounded)}`)
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(150)
    await p.screenshot({ path: path.join(root, 'public/icons', name), omitBackground: true })
  }
  await b.close()
})()
