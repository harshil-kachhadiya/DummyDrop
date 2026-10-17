import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PopupApp } from '../../src/popup/App';
import type { Variant } from '../../src/popup/env';
import { createTestEnv, ONBOARDED, type TestEnv } from './helpers/popupEnv';

let current: TestEnv | null = null;

const FORM = `
  <label for="e">Email</label><input id="e" name="email" type="email">
  <label for="m">Mobile number</label><input id="m" name="mobile" type="tel">`;

function open(variant: Variant, opts: Parameters<typeof createTestEnv>[0] = {}) {
  current = createTestEnv({
    html: FORM,
    settings: ONBOARDED,
    panel: variant === 'panel',
    ...opts,
  });
  render(<PopupApp env={current.env} variant={variant} />);
  return current;
}

const stored = async (t: TestEnv): Promise<{ keepOpen?: boolean }> =>
  ((await t.kv.get('dd:settings')) ?? {}) as { keepOpen?: boolean };
const rows = () => screen.findAllByTestId('field-row');
const box = (label: string) =>
  within(screen.getAllByTestId('field-row').find((r) => r.textContent?.includes(label)) as HTMLElement).getByRole(
    'checkbox',
  );

afterEach(() => {
  current?.destroy();
  current = null;
});

describe('pinning from the popup', () => {
  it('opens the side panel, closes the popup and remembers the choice', async () => {
    const t = open('popup');
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep open in side panel' }));
    // Saving the setting and opening the panel both finish before the popup closes; allow for a busy machine.
    await waitFor(() => expect(t.closeSelf).toHaveBeenCalled(), { timeout: 5000 });
    expect(t.panelOpen).toHaveBeenCalledTimes(1);
    expect((await stored(t)).keepOpen).toBe(true);
  });

  it('stays in the popup and explains when the panel cannot open', async () => {
    const t = open('popup');
    t.panelOpen.mockRejectedValueOnce(new Error('unsupported'));
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep open in side panel' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent("Couldn't open the side panel");
    expect(t.closeSelf).not.toHaveBeenCalled();
  });

  it('shows no pin button on browsers without a side panel', async () => {
    current = createTestEnv({ html: FORM, settings: ONBOARDED });
    current.env.panel.supported = false;
    render(<PopupApp env={current.env} />);
    await rows();
    expect(screen.queryByRole('button', { name: /side panel/ })).not.toBeInTheDocument();
  });

  it('unpins when already pinned', async () => {
    const t = open('popup', { settings: { ...ONBOARDED, keepOpen: true } });
    await rows();
    const pin = screen.getByRole('button', { name: 'Unpin from side panel' });
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(pin);
    await waitFor(async () => expect((await stored(t)).keepOpen).toBe(false));
    expect(t.panelOpen).not.toHaveBeenCalled();
  });
});

describe('the side panel', () => {
  it('shows the pinned state and unpins, telling the user how to close the panel', async () => {
    const t = open('panel', { settings: { ...ONBOARDED, keepOpen: true } });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Unpin from side panel' }));
    await waitFor(async () => expect((await stored(t)).keepOpen).toBe(false));
    expect(await screen.findByTestId('toast')).toHaveTextContent('The icon opens the popup again');
    expect(screen.getByRole('button', { name: 'Keep open in side panel' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('does not nag when the browser can close the panel itself', async () => {
    open('panel', { settings: { ...ONBOARDED, keepOpen: true }, closePanelWorks: true });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Unpin from side panel' }));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
  });

  it('asks for a click on the icon when the tab is not readable yet, and shows no fill buttons', async () => {
    open('panel', { noGrant: true });
    expect(await screen.findByText('Click the DummyDrop icon on this page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Fill selected/ })).not.toBeInTheDocument();
  });

  it('scans as soon as the icon is clicked on that tab (granted signal)', async () => {
    const t = open('panel', { noGrant: true });
    await screen.findByText('Click the DummyDrop icon on this page');
    t.setActiveTab({ id: 1, url: 'https://shop.example.com/signup' });
    act(() => t.emitTab({ tabId: 1, kind: 'granted' }));
    expect(await rows()).toHaveLength(2);
  });

  it('ignores a grant signal on a tab that is already being scanned', async () => {
    const t = open('panel');
    await rows();
    const calls = t.getActiveTab.mock.calls.length;
    act(() => t.emitTab({ tabId: 1, kind: 'granted' }));
    await new Promise((r) => setTimeout(r, 250));
    expect(t.getActiveTab.mock.calls.length).toBe(calls);
    expect(screen.getAllByTestId('field-row')).toHaveLength(2); // no flash back to a skeleton
  });

  it('follows the user to another tab and starts that tab with a fresh selection', async () => {
    const t = open('panel');
    await rows();
    await userEvent.click(box('Mobile number')); // untick a default-ticked field
    expect(box('Mobile number')).not.toBeChecked();

    t.setActiveTab({ id: 2, url: 'https://other.example.org/' });
    act(() => t.emitTab({ tabId: 2, kind: 'activated' }));
    await waitFor(() => expect(screen.getByText('other.example.org')).toBeInTheDocument());
    await waitFor(() => expect(box('Mobile number')).toBeChecked()); // new tab: defaults again
  });

  it('keeps your selection when the same tab reloads or navigates', async () => {
    const t = open('panel');
    await rows();
    await userEvent.click(box('Mobile number'));
    const calls = t.getActiveTab.mock.calls.length;
    act(() => t.emitTab({ tabId: 1, kind: 'navigating' }));
    await waitFor(() => expect(t.getActiveTab.mock.calls.length).toBeGreaterThan(calls), { timeout: 3000 });
    await rows();
    expect(box('Mobile number')).not.toBeChecked();
    expect(box('Email')).toBeChecked();
  });

  it('ignores navigation of background tabs', async () => {
    const t = open('panel');
    await rows();
    const calls = t.getActiveTab.mock.calls.length;
    act(() => t.emitTab({ tabId: 99, kind: 'navigating' }));
    await new Promise((r) => setTimeout(r, 700));
    expect(t.getActiveTab.mock.calls.length).toBe(calls);
  });

  it('fills and undoes exactly like the popup', async () => {
    const t = open('panel');
    await rows();
    await userEvent.click(screen.getByRole('button', { name: /Fill selected/ }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Filled 2 of 2');
    expect((t.page.getElementById('e') as HTMLInputElement).value).toContain('@');
    await userEvent.click(screen.getByRole('button', { name: 'Undo last fill' }));
    await waitFor(() => expect((t.page.getElementById('e') as HTMLInputElement).value).toBe(''));
  });
});

describe('keeping DummyDrop active on a site', () => {
  const PATTERN = '*://shop.example.com/*';

  it('asks for access to exactly this host when the shield is switched on', async () => {
    const t = open('popup');
    await rows();
    const shield = screen.getByRole('button', { name: 'Keep DummyDrop active on shop.example.com' });
    expect(shield).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(shield);
    expect(t.siteRequests).toEqual([[PATTERN]]);
    expect(await screen.findByTestId('toast')).toHaveTextContent('Active on shop.example.com');
    expect(screen.getByRole('button', { name: 'Stop keeping DummyDrop active on shop.example.com' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('shows an existing grant and removes it on request', async () => {
    const t = open('popup', { siteGrants: [PATTERN] });
    await rows();
    const shield = await screen.findByRole('button', { name: 'Stop keeping DummyDrop active on shop.example.com' });
    expect(shield).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(shield);
    expect(await screen.findByTestId('toast')).toHaveTextContent('No longer always active on shop.example.com');
    expect(t.siteGrants.has(PATTERN)).toBe(false);
    expect(screen.getByRole('button', { name: 'Keep DummyDrop active on shop.example.com' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('explains a declined request and stays off', async () => {
    open('popup', { denySite: true });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep DummyDrop active on shop.example.com' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Access was not granted');
    expect(screen.getByRole('button', { name: 'Keep DummyDrop active on shop.example.com' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('follows a grant or revoke made elsewhere (settings, the browser)', async () => {
    const t = open('popup');
    await rows();
    expect(screen.getByRole('button', { name: /^Keep DummyDrop active on/ })).toBeInTheDocument();
    await act(async () => {
      await t.env.siteAccess.request([PATTERN]);
    });
    expect(await screen.findByRole('button', { name: /^Stop keeping DummyDrop active on/ })).toBeInTheDocument();
  });

  it('is not offered where the browser forbids extensions', async () => {
    open('popup', { url: 'chrome://extensions' });
    await screen.findByText("Browsers don't allow extensions here");
    expect(
      screen.queryByRole('button', { name: /keeping DummyDrop active|Keep DummyDrop active/ }),
    ).not.toBeInTheDocument();
  });

  it('points to settings from the "click the icon" state, where the host is unknown', async () => {
    const t = open('panel', { noGrant: true });
    await screen.findByText('Click the DummyDrop icon on this page');
    expect(screen.queryByRole('button', { name: /Keep DummyDrop active on/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Always-on sites' }));
    expect(t.openOptions).toHaveBeenCalledWith('access');
  });

  it('re-reads the tab when its page finishes loading (final address known), ignoring other tabs', async () => {
    const t = open('panel');
    await rows();
    const calls = t.getActiveTab.mock.calls.length;
    act(() => t.emitTab({ tabId: 99, kind: 'loaded' }));
    await new Promise((r) => setTimeout(r, 700));
    expect(t.getActiveTab.mock.calls.length).toBe(calls);
    act(() => t.emitTab({ tabId: 1, kind: 'loaded' }));
    await waitFor(() => expect(t.getActiveTab.mock.calls.length).toBeGreaterThan(calls), { timeout: 3000 });
  });
});

describe('the floating window style', () => {
  const FLOAT = { ...ONBOARDED, openStyle: 'floating' };

  it('pins into a floating window (not the side panel) from the popup', async () => {
    const t = open('popup', { settings: FLOAT });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep open in floating window' }));
    await waitFor(() => expect(t.closeSelf).toHaveBeenCalled());
    expect(t.floatingOpen).toHaveBeenCalledTimes(1);
    expect(t.panelOpen).not.toHaveBeenCalled();
    expect((await stored(t)).keepOpen).toBe(true);
  });

  it('says "floating window" when it cannot open, and keeps the popup', async () => {
    const t = open('popup', { settings: FLOAT });
    t.floatingOpen.mockRejectedValueOnce(new Error('blocked'));
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep open in floating window' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent("Couldn't open the floating window");
    expect(t.closeSelf).not.toHaveBeenCalled();
  });

  it('unpinning from inside the floating window closes it on the spot', async () => {
    const t = open('floating', { settings: { ...FLOAT, keepOpen: true } });
    await rows();
    const pin = screen.getByRole('button', { name: 'Unpin from floating window' });
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(pin);
    await waitFor(async () => expect((await stored(t)).keepOpen).toBe(false));
    expect(t.floatingCommands).toContainEqual({ cmd: 'close' });
  });

  it('fades the window while a field row is pointed at, and restores it on leaving', async () => {
    const t = open('floating', { settings: FLOAT });
    await rows();
    await userEvent.hover(screen.getAllByTestId('field-row')[0] as HTMLElement);
    await waitFor(() => expect(t.floatingCommands).toContainEqual({ cmd: 'peek', on: true }));
    await userEvent.unhover(screen.getAllByTestId('field-row')[0] as HTMLElement);
    await waitFor(() => expect(t.floatingCommands.at(-1)).toEqual({ cmd: 'peek', on: false }));
  });

  it('does not fade when the user turned that off', async () => {
    const t = open('floating', { settings: { ...FLOAT, floatingFade: false } });
    await rows();
    await userEvent.hover(screen.getAllByTestId('field-row')[0] as HTMLElement);
    await new Promise((r) => setTimeout(r, 200));
    expect(t.floatingCommands.filter((c) => c.cmd === 'peek')).toEqual([]);
  });

  it('never fades the popup or the side panel (they cannot be see-through)', async () => {
    const t = open('panel', { settings: FLOAT });
    await rows();
    await userEvent.hover(screen.getAllByTestId('field-row')[0] as HTMLElement);
    await new Promise((r) => setTimeout(r, 200));
    expect(t.floatingCommands).toEqual([]);
  });

  it('the side panel style still pins to the panel', async () => {
    const t = open('popup', { settings: { ...ONBOARDED, openStyle: 'panel' } });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Keep open in side panel' }));
    await waitFor(() => expect(t.panelOpen).toHaveBeenCalled());
    expect(t.floatingOpen).not.toHaveBeenCalled();
  });
});
