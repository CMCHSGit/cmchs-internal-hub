/* A QR code (drawn here, nothing sent anywhere) and a link that open one of the Test Bench's tabs on a phone: the MAC reader's and the Photos
   tab's "Open on your phone". The phone has to be signed in to the hub as the same person for what it sends to reach this PC. */
import { useMemo } from 'react'
import { Copy } from 'lucide-react'
import { Button, Dialog, Toast, useToast } from '../../../shared/ui/index.jsx'
import { qrSvg } from '../../qr/src/qr.js'
import { copyText } from './clipboard.js'

export default function PhoneDialog({ url, title, steps, onClose }) {
  const [toast, say] = useToast()
  const svg = useMemo(() => { try { return qrSvg(url, { level: 'M', px: 5 }) } catch { return '' } }, [url])
  return (
    <Dialog title={title} description="Scan this with the phone’s camera, signed in to the hub as you." onClose={onClose} width={420}>
      <div className="tb-mac-qr">
        {svg
          ? <div className="tb-mac-qr-code" role="img" aria-label={`QR code that opens ${title.toLowerCase()}`} dangerouslySetInnerHTML={{ __html: svg }} />
          : <p className="tb-mac-note">The QR code couldn’t be drawn: copy the link instead.</p>}
        <p className="tb-mac-note">{steps}</p>
        <div className="tb-mac-actions">
          <Button variant="secondary" iconLeft={<Copy size={14} aria-hidden="true" />} onClick={async () => say((await copyText(url)) ? 'Link copied' : 'Couldn’t copy the link')}>Copy link</Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
      <Toast message={toast} />
    </Dialog>
  )
}
