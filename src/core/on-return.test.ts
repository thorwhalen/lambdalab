import { describe, expect, it, vi } from 'vitest';
import { refreshOnReturn } from './on-return';

function surroundings(where: 'device' | 'account' | null) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let time = 0;
  const refresh = vi.fn(async () => undefined);
  refreshOnReturn({ refresh, get: () => ({ where }) as never }, { window, document, now: () => time });
  return { window, document, refresh, later: (ms: number) => void (time += ms) };
}
const shown = (persisted: boolean) => Object.assign(new Event('pageshow'), { persisted });

describe('coming back to the page', () => {
  it('signed in, asks again at once, however the return is announced', () => {
    const { window, document, refresh } = surroundings('account');
    window.dispatchEvent(new Event('focus'));
    expect(refresh).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(2);
    window.dispatchEvent(shown(true));
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('does not ask when the page goes out of view, or is shown for the first time', () => {
    const { window, document, refresh } = surroundings('account');
    document.visibilityState = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    document.visibilityState = 'visible';
    window.dispatchEvent(shown(false));
    expect(refresh).not.toHaveBeenCalled();
  });

  it('asks less often for a visitor, but always for a page the browser had kept', () => {
    const { window, refresh, later } = surroundings('device');
    window.dispatchEvent(new Event('focus'));
    expect(refresh).not.toHaveBeenCalled();
    later(31_000);
    window.dispatchEvent(new Event('focus'));
    expect(refresh).toHaveBeenCalledTimes(1);
    window.dispatchEvent(shown(true));
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
