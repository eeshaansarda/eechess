import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from "react-router";
import './index.css'
import App from './App.tsx'
import Game from './screens/Game.tsx';
import Coach from './screens/Coach.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route index element={<App />} />
        <Route path='/game' element={<Game />} />
        <Route path='/coach' element={<Coach />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
