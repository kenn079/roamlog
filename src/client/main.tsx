import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

const splashStart = (window as any).__ROAMLOG_SPLASH_START__ || Date.now();
const minSplashMs = 1100;
const remaining = Math.max(0, minSplashMs - (Date.now() - splashStart));
window.setTimeout(() => {
  (window as any).__hideRoamLogSplash?.();
}, remaining);

if ((import.meta as { env?: { PROD?: boolean } }).env?.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
