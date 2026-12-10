import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { consumeConnectResult } from './api/session';
import { AppProvider } from './state';
import './app.css';

// Pick up the result of a Pinterest sign-in before the router reads the URL.
const outcome = consumeConnectResult();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider outcome={outcome}>
      <App />
    </AppProvider>
  </StrictMode>,
);
