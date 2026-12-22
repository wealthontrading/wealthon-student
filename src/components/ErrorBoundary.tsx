import React from 'react';
import { BullLoader } from './BrandUI';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center bg-[#F8F7FC] p-6 text-[#19122B]">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E0F2] p-6 text-center space-y-4 shadow-sm">
            <BullLoader size="md" />
            <h1 className="text-lg font-bold text-[#250B52]">Something went wrong</h1>
            <p className="text-sm text-[#5B5273]">
              Please refresh the page to continue using WealthOn Trading Academy.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg"
            >
              Refresh Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
