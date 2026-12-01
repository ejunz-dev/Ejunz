export function injectedValue(key: string): unknown {
  if (typeof document === 'undefined') return undefined;
  const el = document.getElementById('__EJUNZ_INJECTION__');
  if (!el?.textContent) return undefined;
  try {
    const data = JSON.parse(el.textContent) as { args?: { UiContext?: Record<string, unknown> } };
    return data.args?.UiContext?.[key];
  } catch {
    return undefined;
  }
}

export async function putSetting(key: string, value: unknown) {
  const response = await fetch('/api/desktop/settings', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value }),
  });
  const body = await response.json().catch(() => ({} as { error?: { message?: string } }));
  if (!response.ok) throw new Error(body?.error?.message || `${response.status} ${response.statusText}`);
}
