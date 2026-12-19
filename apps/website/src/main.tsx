import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/theme.css';

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(): void {
    const key = 'custos_hmr_reload_ts';
    const prev = Number(window.sessionStorage.getItem(key) || '0');
    if (Date.now() - prev > 4000) {
      window.sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '48px 24px', textAlign: 'center', fontFamily: 'sans-serif' }}>
          <p>Đang tải mới giao diện Custos...</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: '12px',
              padding: '8px 18px',
              borderRadius: '999px',
              border: '1px solid #E6DFD2',
              cursor: 'pointer',
            }}
          >
            Tải lại ngay
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    </React.StrictMode>
  );
}
