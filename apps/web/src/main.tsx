import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { Provider } from '@/components/ui/provider'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* The redesigned UI uses the light Stitch palette only, regardless of the OS color scheme. */}
    <Provider forcedTheme="light">
      <App />
    </Provider>
  </React.StrictMode>,
)
