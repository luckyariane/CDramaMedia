import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CDrama Media Lens boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#111113] text-[#F4F4F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-6 space-y-4">
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Something went wrong
            </h1>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              The interface hit an unexpected issue while loading your data. Try refreshing or signing back in.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-sm font-medium bg-[#F4F4F5] text-[#111113] rounded-lg hover:bg-white transition-colors cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
