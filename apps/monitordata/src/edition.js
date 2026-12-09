/* One tool, two editions, built from this same code so every change reaches both:

   - 'hub': the uMEC12 block of the hub's Log Viewer (/logreader/#umec12), for signed-in staff.
   - 'customer': the stand-alone page at /monitor-review/ (customer/), with no sign-in, no hub header and
     nothing else from the hub in it, to share with customers.

   The customer edition only differs in wording and in what it leaves out: it never shows a name that has not
   been confirmed on Mindray's own screens (inferred names, values by field number), and it carries a note that
   it is for reviewing recorded data, not for diagnosis. Decoding, charts and tables are the same code. */
import { createContext, useContext } from 'react'

export const EditionContext = createContext('hub')
export const useEdition = () => useContext(EditionContext)
export const isCustomer = (edition) => edition === 'customer'

/**
 * Until a manager signs the tool off for customers, the customer page says it is a preview and not for use.
 * Set to true only when the person says it has been signed off (apps/monitordata/CLAUDE.md, "Customer page").
 */
export const CUSTOMER_APPROVED = false

/** Whether a trend column is offered: unnamed ones only on request (staff only), inferred names never to customers. */
export function columnShown(col, edition, showUnnamed = false) {
  if (col.unnamed) return showUnnamed && !isCustomer(edition)
  if (col.inferred) return !isCustomer(edition)
  return true
}
