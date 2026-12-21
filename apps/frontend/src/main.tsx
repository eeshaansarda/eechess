import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Route, createRoutesFromElements } from "react-router";
import './index.css'
import App from './App.tsx'
import Game from './screens/Game.tsx';
import Coach from './screens/Coach.tsx';
import { Shell } from './components/Shell.tsx';

const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<Shell />}>
    <Route index element={<App />} />
    <Route path="/game" element={<Game />} />
    <Route path="/coach" element={<Coach />} />
  </Route>
));

createRoot(document.getElementById('root')!).render(
  <StrictMode><RouterProvider router={router} /></StrictMode>,
);
