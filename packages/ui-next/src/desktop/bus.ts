import { Context } from 'cordis';

export interface EventMap {
  'desktop/container/select': (container: string, page: string) => void;
  'desktop/sudo/queue-change': () => void;
}

const context = new Context();

export const desktopBus = {
  emit<K extends keyof EventMap>(name: K, ...args: Parameters<EventMap[K]>): void {
    (context as any).emit(name, ...args);
  },
  on<K extends keyof EventMap>(name: K, listener: EventMap[K]): () => void {
    const dispose = context.on(name as any, listener as any);
    return () => { dispose(); };
  },
};
