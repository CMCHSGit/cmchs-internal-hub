/* Monitor Data Review for customers: the stand-alone page at /monitor-review/, built by
   ../vite.customer.config.js. The same tool as the hub Log Viewer's uMEC12 block (../src), in its
   customer edition (../src/edition.js): no sign-in, no hub header or menu, no service worker, and
   nothing else from the hub. tests/customer.test.mjs checks that nothing here reaches the hub's
   shell, Firebase or the activity log. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../shared/tokens/fonts.css'
import '../../../shared/ui/ui.css'
import '../../../shared/tokens/base.css'
import '../src/monitordata.css'
import App from '../src/App.jsx'
import { EditionContext } from '../src/edition.js'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <EditionContext.Provider value="customer">
      <App />
    </EditionContext.Provider>
  </StrictMode>,
)
