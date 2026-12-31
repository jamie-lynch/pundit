import '@fontsource-variable/archivo/wdth.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.ts'
import { Screen } from './ui/Screen.tsx'
import './ui/style.css'

const app = new App()
void app.start()
void document.fonts.load('700 30px "Archivo Variable"').then(() => app.draw())
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Screen app={app} />
  </StrictMode>,
)
