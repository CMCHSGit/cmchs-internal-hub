/* The Log Viewer as a section of the one app: the hub (apps/hub/src/App.jsx) opens this at /logreader/, under its
   own header. It holds the Mindray log reader (App.jsx) and the uMEC12 reader (apps/monitordata) as blocks. */
import './logreader.css'
import '../../monitordata/src/monitordata.css'
import './logviewer.css'
import LogViewer from './LogViewer.jsx'

export default function LogViewerSection() {
  return <LogViewer />
}
