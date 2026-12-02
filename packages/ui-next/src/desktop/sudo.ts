type SudoRequest = { resume: () => void; cancel?: () => void };
type SudoListener = () => void;

const requests: SudoRequest[] = [];
const listeners = new Set<SudoListener>();
const sudoOverlayTargets: HTMLElement[] = [];
const sudoOverlayTargetListeners = new Set<SudoListener>();

function emit() {
  listeners.forEach((listener) => listener());
}

function emitSudoOverlayTarget() {
  sudoOverlayTargetListeners.forEach((listener) => listener());
}

export function registerSudoOverlayTarget(target: HTMLElement): () => void {
  sudoOverlayTargets.push(target);
  emitSudoOverlayTarget();
  return () => {
    const index = sudoOverlayTargets.lastIndexOf(target);
    if (index === -1) return;
    sudoOverlayTargets.splice(index, 1);
    emitSudoOverlayTarget();
  };
}

export function getSudoOverlayTarget(): HTMLElement | null {
  return sudoOverlayTargets[sudoOverlayTargets.length - 1] || null;
}

export function subscribeSudoOverlayTarget(listener: SudoListener): () => void {
  sudoOverlayTargetListeners.add(listener);
  return () => sudoOverlayTargetListeners.delete(listener);
}

function isSudoUrl(value: string): boolean {
  try {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && /(?:^|\/)user\/sudo\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function isSudoResponse(response: Response): boolean {
  return (response.redirected && isSudoUrl(response.url))
    || response.headers.get('x-ejunz-page') === 'user_sudo';
}

export function requestSudo(resume: () => void, cancel?: () => void) {
  requests.push({ resume, cancel });
  emit();
}

export function hasSudoRequests(): boolean {
  return requests.length > 0;
}

export function subscribeSudo(listener: SudoListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function completeSudoRequests() {
  const pending = requests.splice(0);
  emit();
  pending.forEach((request) => request.resume());
}

export function cancelSudoRequests() {
  const pending = requests.splice(0);
  emit();
  pending.forEach((request) => request.cancel?.());
}

export function installSudoFetch(): () => void {
  const nativeFetch = window.fetch.bind(window);
  const wrapped: typeof window.fetch = async (input, init) => {
    let request: Request;
    try {
      request = new Request(input, init);
    } catch {
      return nativeFetch(input, init);
    }
    const response = await nativeFetch(request.clone());
    if (!isSudoResponse(response)) return response;
    await new Promise<void>((resolve, reject) => {
      requestSudo(resolve, () => reject(new Error('Sudo verification cancelled')));
    });
    return nativeFetch(request);
  };
  window.fetch = wrapped;
  return () => {
    if (window.fetch === wrapped) window.fetch = nativeFetch;
  };
}
