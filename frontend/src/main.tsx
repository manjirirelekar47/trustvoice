import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import './shared/i18n';
import { ElderModeProvider } from './shared';
import App from './app/App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ElderModeProvider>
        <App />
      </ElderModeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
