import { mount } from 'svelte'
import App from './App.svelte'
import './app.css'
import { startAi } from './lib/ai.svelte'
import { startScan, wake } from './lib/scan.svelte'
import { startPwa } from './lib/pwa.svelte'
import { startSync } from './lib/sync.svelte'

startPwa()
startSync().catch(console.error)
startAi().then(startScan).then(wake).catch(console.error)

export default mount(App, { target: document.getElementById('app')! })
