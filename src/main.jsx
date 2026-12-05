import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles.css'
import './app-glass.css'
import './app-polish.css'

// Android 原生输入栏 → 网页：接收文字后走同一条发送链路。
window.receiveNativeMessage = function receiveNativeMessage(message) {
  const text = typeof message === 'string' ? message : String(message ?? '')
  window.dispatchEvent(new CustomEvent('ds-native-message', { detail: text }))
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
