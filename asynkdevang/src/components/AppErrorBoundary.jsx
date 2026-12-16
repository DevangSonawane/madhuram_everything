import React from 'react'

export default class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Application crashed during render.', error, info)
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }

    const message = this.state.error?.message || 'Unknown application error'

    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8fafc',
          padding: '24px',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '760px',
            border: '1px solid #fecaca',
            background: '#fff1f2',
            borderRadius: '16px',
            padding: '24px',
            color: '#881337',
            boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)',
          }}
        >
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>Application Error</h1>
          <p style={{ margin: '12px 0 0', fontSize: '15px', lineHeight: 1.6 }}>
            The production bundle loaded, but the app crashed while rendering. The message below should help identify the Hostinger runtime issue.
          </p>
          <pre
            style={{
              margin: '18px 0 0',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              background: '#ffffff',
              border: '1px solid #fecdd3',
              borderRadius: '12px',
              padding: '16px',
              color: '#111827',
              fontSize: '13px',
              lineHeight: 1.6,
            }}
          >
            {message}
          </pre>
        </div>
      </div>
    )
  }
}
