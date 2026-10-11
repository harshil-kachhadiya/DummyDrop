import React from 'react';
import ReactDOM from 'react-dom/client';
import { PopupApp } from '../../popup/App';
import { createChromeEnv } from '../../popup/env';
import '../../styles/app.css';

// The side panel is the popup UI in a docked, resizable, always-open container.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PopupApp env={createChromeEnv('panel')} variant="panel" />
  </React.StrictMode>,
);
