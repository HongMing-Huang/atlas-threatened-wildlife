export type AtlasEvent = "sync.started" | "sync.finished" | "sync.failed";

type Subscriber = (event: AtlasEvent, payload: unknown) => void;

const subscribers = new Set<Subscriber>();

export function subscribe(subscriber: Subscriber): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export function broadcast(event: AtlasEvent, payload: unknown): void {
  for (const subscriber of subscribers) {
    try {
      subscriber(event, payload);
    } catch {
      subscribers.delete(subscriber);
    }
  }
}

export function subscriberCount(): number {
  return subscribers.size;
}
