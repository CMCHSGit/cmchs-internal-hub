// The Enquiries tab in the header, and its red count: how many website enquiries nobody has picked up yet
// ("I'll take this" in Enquiries clears one). Worked out here for every page so it's there whichever section
// is open, live as they arrive. It lands in shared/badges.js like Asks' and the demo tracker's, so it also
// reaches the phone's bottom tabs and the app icon. Only the enquiry team (isEnquiryTeam) get the tab or the
// count, and the Engineers team too, for the service requests only; everyone else's hook reads one user record
// and stops. Returns whether to show the tab.
import { useEffect, useState } from 'react'
import { setBadge } from '../../../shared/badges.js'
import { enquiryAccess, watchNewEnquiries } from './enquiries.js'

export default function useEnquiriesBadge(user, enabled) {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    if (!enabled || !user) { setAllowed(false); return }
    let live = true
    let off = () => {}
    enquiryAccess(user.uid).then(async scope => {
      if (!live) return
      setAllowed(!!scope)
      if (!scope) { setBadge('enquiries', 0); return }
      const stop = await watchNewEnquiries(n => { if (live) setBadge('enquiries', n) }, () => { if (live) { setBadge('enquiries', 0); setAllowed(false) } }, scope)
      if (live) off = stop; else stop()
    }).catch(e => console.warn('[shell] enquiries badge', e))
    return () => { live = false; off() }
  }, [user, enabled])
  return allowed
}
