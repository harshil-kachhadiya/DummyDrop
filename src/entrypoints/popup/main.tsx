import React from 'react';
import ReactDOM from 'react-dom/client';
import { PopupApp } from '../../popup/App';
import { createChromeEnv } from '../../popup/env';
import '../../styles/app.css';

document.body.classList.add('popup');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PopupApp env={createChromeEnv()} />
  </React.StrictMode>,
);
