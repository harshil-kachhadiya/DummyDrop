import React from 'react';
import ReactDOM from 'react-dom/client';
import { PopupApp } from '../../popup/App';
import { createChromeEnv } from '../../popup/env';
import '../../styles/app.css';

// The floating window is the popup UI embedded in a draggable shell on the page (see floating-shell.ts).
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PopupApp env={createChromeEnv('floating')} variant="floating" />
  </React.StrictMode>,
);
