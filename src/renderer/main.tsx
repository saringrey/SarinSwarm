import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { watchAmbient } from './lib/ambient'

watchAmbient()

createRoot(document.getElementById('root')!).render(<App />)
