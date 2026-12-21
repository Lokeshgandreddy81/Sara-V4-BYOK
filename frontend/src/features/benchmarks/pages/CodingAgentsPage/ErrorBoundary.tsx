import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class CodingAgentsPageErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("CodingAgentsPage error caught:", error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mb-4 border border-rose-100">
            <AlertCircle size={28} />
          </div>
          <h2 className="text-xl sm:text-2xl font-serif font-normal text-neutral-900 tracking-tight mb-2">
            Failed to render Coding Agents view
          </h2>
          <p className="text-sm text-neutral-500 max-w-md mb-6 leading-relaxed">
            {this.state.error?.message ||
              "An unexpected error occurred while loading coding agent benchmarks."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-neutral-900 text-white text-sm font-medium hover:bg-neutral-800 transition-all active:scale-[0.98] cursor-pointer shadow-xs border-0"
          >
            <RotateCcw size={16} />
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default CodingAgentsPageErrorBoundary;
