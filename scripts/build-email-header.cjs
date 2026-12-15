const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
// Renders the whole email top bar (navy, logo, "Project Hub") as one image at 2x into
// public/email, served from beta.divprojecthub.com/email/. Outlook for Mac repaints navy
// backgrounds purple in dark mode, but leaves images alone, so the bar ships as a picture.
// Run from the repo root: node scripts/build-email-header.cjs
const root = path.resolve(__dirname, '..')
const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64')
const inter = 'data:font/woff2;base64,' + b64('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
const logo = 'data:image/png;base64,' + b64('public/email/diversified-logo-white@2x.png')
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage({ deviceScaleFactor: 2, viewport: { width: 600, height: 66 } })
  await p.setContent(`<style>@font-face{font-family:Inter;src:url(${inter});font-weight:100 900}
html,body{margin:0}
#bar{width:600px;height:66px;box-sizing:border-box;padding:0 32px;background:#141A55;display:flex;align-items:center}
img{width:146px;height:30px;display:block}
span{margin-left:12px;padding-left:12px;border-left:1px solid #3A417A;font-family:Inter;font-weight:500;font-size:13px;line-height:20px;color:#C4C9E8;white-space:nowrap}</style>
<div id="bar"><img src="${logo}"><span>Project Hub</span></div>`)
  await p.evaluate(() => document.fonts.ready)
  await (await p.$('#bar')).screenshot({ path: path.join(root, 'public/email/header-bar@2x.png') })
  await b.close()
  console.log('Wrote public/email/header-bar@2x.png (1200x132)')
})()
