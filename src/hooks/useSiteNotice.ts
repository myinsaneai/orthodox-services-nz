// src/hooks/useSiteNotice.ts
// The welcome message as the public pages see it: the saved one (or the standard one when none is saved or
// it cannot be read), and the version this browser has closed. Used by the card above the page and by the
// "Show information message" button on the Parishes page.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { subscribeSiteNotice } from '../lib/firestore';
import { DEFAULT_NOTICE, closedVersion, subscribeClosed } from '../lib/siteNotice';
import type { SiteNotice } from '../lib/siteNotice';

// Kept between pages (each page mounts its own layout), so moving around does not re-fetch or flash.
let known: SiteNotice | undefined;              // undefined = not read yet

/** Test helper: forget what was read. */
export function resetNoticeCache() { known = undefined; }

/** `notice` is undefined until it has been read. `closed` is the version this browser has closed (0 = none). */
export function useSiteNotice(): { notice: SiteNotice | undefined; closed: number } {
  const [notice, setNotice] = useState<SiteNotice | undefined>(known);
  const closed = useSyncExternalStore(subscribeClosed, closedVersion, () => 0);

  useEffect(() => subscribeSiteNotice(
    n => { known = n ?? DEFAULT_NOTICE; setNotice(known); },
    () => { known = DEFAULT_NOTICE; setNotice(known); },        // cannot read it: use the standard message
  ), []);

  return { notice, closed };
}
