import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './refresh.css';
import './theme-claude.css';
import './theme-quiet.css';

async function boot() {
  // Chỉ khi phát triển trong trình duyệt thường (không có preload của Electron): dùng dữ liệu giả để xem giao diện.
  if (import.meta.env.DEV && !(window as unknown as { studio?: unknown }).studio) await import('./dev/mockStudio');
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode><App/></React.StrictMode>
  );
}
void boot();
