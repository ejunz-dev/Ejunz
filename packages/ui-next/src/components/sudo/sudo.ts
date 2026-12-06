import { desktopBus } from '../../desktop/bus';

type SudoRequest = { resume: () => void; cancel?: () => void };

const requests: SudoRequest[] = [];
function emit() {
  desktopBus.emit('desktop/sudo/queue-change');
}

export function isSudoUrl(value: string): boolean {
  try {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && /(?:^|\/)user\/sudo\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

export function isSudoResponse(response: Response): boolean {
  const redirect = response.headers.get('x-ejunz-redirect');
  return (response.redirected && isSudoUrl(response.url))
    || (redirect !== null && isSudoUrl(redirect))
    || response.headers.get('x-ejunz-page') === 'user_sudo';
}

export function requestSudo(resume: () => void, cancel?: () => void) {
  requests.push({ resume, cancel });
  emit();
}

export function hasSudoRequests(): boolean {
  return requests.length > 0;
}

export function subscribeSudo(listener: () => void): () => void {
  return desktopBus.on('desktop/sudo/queue-change', listener);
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
