import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { CartProvider } from './market/cart';
import { BootSplash } from './components/ui/BootSplash';
import { restoreTransparency } from './lib/transparency';
import { startNativeShell } from './lib/native';
import { startShell } from './lib/shell';
import './index.css';
import './styles/app.css';
import './styles/eclipse.css';

restoreTransparency();
startNativeShell();
startShell();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BootSplash />
      <BrowserRouter>
        <AuthProvider>
          <PreferencesProvider>
            <CartProvider>
              <App />
            </CartProvider>
          </PreferencesProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
