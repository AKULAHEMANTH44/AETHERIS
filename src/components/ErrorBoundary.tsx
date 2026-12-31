import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#020204] p-6 text-slate-100">
          <div className="max-w-md rounded-[2px] border border-rose-500/40 bg-[#080a0f] p-6 text-center">
            <h1 className="font-display text-lg font-semibold text-rose-300">Workspace Recovery</h1>
            <p className="mt-2 text-sm text-slate-400">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Reload Aetheris
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
