/**
 * One poll at a time (pure). A timer's tick is dropped while a poll runs: the next tick is soon enough. A poll someone asked
 * for (their own trade, another list) is not: the running one may have been read before it, so one more follows at once.
 */
export function createLivePoll(run: () => Promise<void>, visible: () => boolean): (asked?: boolean) => Promise<void> {
  let busy = false;
  let again = false;
  return async (asked = false) => {
    if (!visible()) return;
    if (busy) {
      if (asked) again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await run();
      } while (again && visible());
    } finally {
      busy = false;
    }
  };
}
