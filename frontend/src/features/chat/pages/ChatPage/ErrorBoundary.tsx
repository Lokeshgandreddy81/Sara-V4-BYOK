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

export class ChatPageErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ChatPage error caught:", error, errorInfo);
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
          <div className="w-11 h-11 rounded-[10px] bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)] flex items-center justify-center mb-4 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.10)]">
            <AlertCircle size={22} strokeWidth={1.8} />
          </div>
          <h2 className="text-[16px] font-semibold text-[var(--text-strong,#161616)] tracking-[-0.01em] mb-1.5">
            Failed to render Chat interface
          </h2>
          <p className="text-[13px] text-[var(--text-weak,#5c5c5c)] max-w-md mb-5 leading-relaxed">
            {this.state.error?.message || "An unexpected error occurred while loading chat."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[6px] bg-[var(--text-strong,#242424)] text-[var(--surface-base,#ffffff)] text-[13px] font-[530] hover:opacity-90 transition-opacity cursor-pointer border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_1.5px_0_rgba(0,0,0,0.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
          >
            <RotateCcw size={14} />
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ChatPageErrorBoundary;
