const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
// Renders the email header logo (Circle D plus the white lowercase "diversified" wordmark) at 2x
// into public/email, served from beta.divprojecthub.com/email/. Email clients cannot load web fonts,
// so the wordmark ships as an image. Run from the repo root: node scripts/build-email-logo.cjs
const root = path.resolve(__dirname, '..')
const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64')
const font = 'data:font/woff2;base64,' + b64('node_modules/@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2')
const mark = 'data:image/png;base64,' + b64('public/brand/diversified-circle-d.png')
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage({ deviceScaleFactor: 2 })
  await p.setContent(`<style>@font-face{font-family:Mont;src:url(${font});font-weight:100 900}
html,body{margin:0;background:transparent}
#l{display:inline-flex;align-items:center;gap:9px;padding:0 1px}
img{width:30px;height:30px;display:block}
span{font-family:Mont;font-weight:700;font-size:20px;line-height:1;letter-spacing:-0.025em;color:#fff;white-space:nowrap;padding-bottom:2px}</style>
<div id="l"><img src="${mark}"><span>diversified</span></div>`)
  await p.evaluate(() => document.fonts.ready)
  const el = await p.$('#l')
  await el.screenshot({ path: path.join(root, 'public/email/diversified-logo-white@2x.png'), omitBackground: true })
  const box = await el.boundingBox()
  console.log('logo css size', Math.round(box.width), 'x', Math.round(box.height))
  await b.close()
})()
