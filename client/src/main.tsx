import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
import './shared/styles/fonts.css';
import './shared/styles/tokens.css';
import './app/App.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
