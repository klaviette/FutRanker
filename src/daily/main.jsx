import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import './daily.css'
import DailyStacker from './DailyStacker.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DailyStacker />
  </StrictMode>,
)
