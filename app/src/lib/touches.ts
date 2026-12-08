type Touch = { notification: { request: { identifier: string; content: { data?: Record<string, unknown> | null } } } };

/**
 * The phone keeps the last touched notification until told otherwise, and it is read again after each
 * refresh or new login: each touch must open its alert once.
 */
export class TouchMemory {
  private handled = new Set<string>();

  /** The link to open (null: « Aujourd'hui »), or null when there is nothing new to open. */
  take(response: Touch | null): { link: string | null } | null {
    if (!response) return null;
    const id = response.notification.request.identifier;
    if (this.handled.has(id)) return null;
    this.handled.add(id);
    const link = response.notification.request.content.data?.link;
    return { link: typeof link === "string" ? link : null };
  }
}
