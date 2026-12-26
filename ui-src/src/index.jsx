// Team Mode page entry. The host loads ui/index.mjs with React.lazy and renders
// this default export inside its AppApiProvider (website/src/components/AppHost.tsx).
// The page is the one-screen remote room page: two people's Bots in one Kiro Files room.
import RemoteApp from './RemoteApp.jsx'

export default RemoteApp
