// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OFFLINE_TEXT, OfflineStatus, type OfflineProbe, type OfflineState } from './OfflineStatus';

afterEach(cleanup);

describe('OfflineStatus', () => {
  it('says nothing about being ready until the probe confirms', () => {
    const probe: OfflineProbe = () => new Promise(() => {});
    render(<OfflineStatus probe={probe} />);
    const el = screen.getByRole('status');
    expect(el.textContent).toBe(OFFLINE_TEXT.checking);
    expect(el.textContent).not.toMatch(/Ready to work offline/);
  });

  it('shows ready in a polite live region and does not claim the sitting is saved', async () => {
    render(<OfflineStatus probe={async () => 'ready'} />);
    const el = await screen.findByText(/Ready to work offline/);
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(el.textContent).toMatch(/closing the page still loses an open sitting/);
    expect(el.textContent).not.toMatch(/saved/i);
  });

  it('shows a plain failure message when the probe rejects', async () => {
    const probe: OfflineProbe = () => Promise.reject(new Error('x'));
    render(<OfflineStatus probe={probe} />);
    expect(await screen.findByText(OFFLINE_TEXT.failed)).toBeTruthy();
    expect(screen.queryByText(/Ready to work offline/)).toBeNull();
  });

  it('shows the failed and unsupported results', async () => {
    for (const s of ['failed', 'unsupported'] as OfflineState[]) {
      const { unmount } = render(<OfflineStatus probe={async () => s} />);
      expect(await screen.findByText(OFFLINE_TEXT[s])).toBeTruthy();
      unmount();
    }
  });

  it('reports a later update without any reload button', async () => {
    let push: (s: OfflineState) => void = () => {};
    const probe: OfflineProbe = async (on) => {
      push = on;
      return 'ready';
    };
    render(<OfflineStatus probe={probe} />);
    await screen.findByText(/Ready to work offline/);
    act(() => push('update-waiting'));
    expect(screen.getByRole('status').textContent).toMatch(/once all SCRIBE tabs are closed/);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
