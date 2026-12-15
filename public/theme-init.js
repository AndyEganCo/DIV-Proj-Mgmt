// Sets light or dark before the app loads, so a dark device never flashes white.
// Same rule as src/lib/theme.tsx: the saved pick, else follow the device.
try {
  var pick = localStorage.getItem('dph.themeChoice')
  var dark = pick === 'dark' || (pick !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
} catch {}
