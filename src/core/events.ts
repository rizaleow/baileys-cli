export type BWAEvents = {
  "connection.update": { connected: boolean; qr?: string; reason?: string };
  "message.new": { id: string; chatJid: string; fromMe: boolean };
  "queue.tick": undefined;
};

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof BWAEvents, Set<Listener<any>>>();

  on<K extends keyof BWAEvents>(event: K, fn: Listener<BWAEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => set!.delete(fn);
  }

  emit<K extends keyof BWAEvents>(event: K, payload: BWAEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[events] ${String(event)} listener failed:`, err);
      }
    }
  }
}
