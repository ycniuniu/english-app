import { Component } from 'react'
import { featureCacheMissMessage } from './offline.js'

export class LoadBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const feature = this.props.feature || '这一页'
    return (
      <div className="hub-body">
        <p className="meta" role="alert">
          {featureCacheMissMessage(feature)}
        </p>
        <button type="button" className="go" onClick={() => window.location.reload()}>
          重试
        </button>
      </div>
    )
  }
}
