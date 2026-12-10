import React from "react";

/**
 * Isola falhas de renderização (inclusive de chunks carregados com React.lazy)
 * em um único painel, para que o restante do app continue utilizável.
 * O erro vai para console.error, que o telemetry.js já encaminha ao diagnóstico.
 */
export default class PanelErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, attempt: 0 };
    this.handleRetry = this.handleRetry.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error(
      "Erro no painel " + (this.props.label || "desconhecido") + ":",
      error,
      info?.componentStack,
    );
  }

  handleRetry() {
    this.setState((state) => ({ hasError: false, attempt: state.attempt + 1 }));
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="panel panel-error-boundary" role="alert">
          <strong>
            Não foi possível carregar {this.props.label || "esta seção"}.
          </strong>
          <p className="muted">
            O restante do EditalRadar continua disponível. Tente novamente ou
            recarregue a página.
          </p>
          <div className="panel-error-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={this.handleRetry}
            >
              Tentar novamente
            </button>
            <button type="button" onClick={() => window.location.reload()}>
              Recarregar página
            </button>
          </div>
        </section>
      );
    }
    return (
      <React.Fragment key={this.state.attempt}>
        {this.props.children}
      </React.Fragment>
    );
  }
}
