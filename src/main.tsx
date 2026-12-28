import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './ui/base.css'
import './ui/home.css'
import { App } from './ui/App'

class SafetyNet extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <main className="card empty" style={{ margin: 80 }}>
        <h1>AutoMark stopped this view</h1>
        <p>{this.state.error.message}</p>
        <p>Reopen your local library to return to the last saved change.</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Reopen library
        </button>
      </main>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <SafetyNet>
    <App />
  </SafetyNet>
)
