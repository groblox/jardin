import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** A caught error is cleared when this changes (the open tab), so one broken view never traps you on it. */
  resetKey?: string;
  /** `view`: a card where the page was, rest of the app keeps working. `app`: full screen, last resort. */
  level?: 'view' | 'app';
  /** What failed, in words: "Beds", "Settings". */
  label?: string;
}

interface State {
  error: Error | null;
  componentStack: string;
  key: string | undefined;
}

/**
 * Without one of these, an error while rendering any view unmounts the whole React tree and leaves a
 * blank page. A view-level boundary keeps the header, tabs and autosave alive and offers a reload;
 * the app-level one is the fallback for errors in the shell itself.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, componentStack: '', key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { key: props.resetKey, error: null, componentStack: '' } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error in', this.props.label ?? 'the app', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;
    const details = `${error.name}: ${error.message}${error.stack ? '\n\n' + error.stack.split('\n').slice(1, 8).join('\n') : ''}${componentStack ? '\n\nIn:' + componentStack.split('\n').slice(0, 8).join('\n') : ''}`;
    const reload = () => window.location.reload();
    if (this.props.level === 'app')
      return (
        <div className="boot boot-error" role="alert">
          <h1>Jardin hit a problem</h1>
          <p>Something went wrong while drawing the page. Anything already saved is untouched.</p>
          <button className="primary" onClick={reload}>Reload this page</button>
          <details className="crash-details">
            <summary>Error details</summary>
            <pre>{details}</pre>
          </details>
        </div>
      );
    return (
      <section className="card crash" role="alert">
        <h2>{this.props.label ? `${this.props.label} hit a problem` : 'This page hit a problem'}</h2>
        <p>The rest of Jardin still works: you can switch to another tab, and your changes keep saving.</p>
        <div className="row gap wrap">
          <button className="primary" onClick={reload}>Reload this page</button>
          <button onClick={() => this.setState({ error: null, componentStack: '' })}>Try again</button>
        </div>
        <details className="crash-details">
          <summary>Error details</summary>
          <pre>{details}</pre>
        </details>
      </section>
    );
  }
}
