// Team Mode page entry. The host loads ui/index.mjs with React.lazy and renders
// this default export inside its AppApiProvider (website/src/components/AppHost.tsx).
// The first version's page; it shows the full page (App.jsx) only when the backend
// runs with every feature on (teamapp/features.py).
import SimpleApp from './SimpleApp.jsx'

export default SimpleApp
