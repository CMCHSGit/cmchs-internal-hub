/* Deliveries as a section of the one app: the hub (apps/hub/src/App.jsx) opens this at /deliveries/, under its own
   header (Service menu). Everyone signed in sees and changes the trips; who books the trucks is an admin's to set. */
import './deliveries.css'
import App from './App.jsx'

export default function DeliveriesSection() {
  return <App />
}
