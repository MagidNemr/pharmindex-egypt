import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Unhandled application error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-right font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100"
        >
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-lg dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-2xl font-extrabold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              !
            </div>
            <h1 className="mt-4 text-lg font-extrabold text-slate-900 dark:text-white">
              حدث خطأ غير متوقع في عرض التطبيق
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              تم حماية التطبيق من التوقف الكامل. اضغط على الزر التالي لإعادة تحميل الصفحة بأمان.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-teal-800"
            >
              إعادة تحميل
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

try {
  registerSW({ immediate: true });
} catch {
  // Ignore service worker registration errors in restricted browsers
}

createRoot(document.getElementById('root')!).render(
  <GlobalErrorBoundary>
    <App />
  </GlobalErrorBoundary>
);
