import React from 'react';
import ReactDOM from 'react-dom/client';
import { createChromeOptionsEnv } from '../../options/env';
import { OptionsApp } from '../../options/OptionsApp';
import '../../styles/app.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OptionsApp env={createChromeOptionsEnv()} />
  </React.StrictMode>,
);
