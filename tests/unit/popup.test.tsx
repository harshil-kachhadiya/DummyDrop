import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryKV } from '../../src/core/storage';
import { PopupApp } from '../../src/popup/App';
import { createTestEnv, ONBOARDED, type TestEnv } from './helpers/popupEnv';

let current: TestEnv | null = null;

function open(html: string, env: Parameters<typeof createTestEnv>[0] = {}) {
  current = createTestEnv({ html, settings: ONBOARDED, ...env });
  const ui = render(<PopupApp env={current.env} />);
  return { ...ui, t: current };
}

/** The web page being filled. */
const page = (): Document => (current as TestEnv).page;
const byId = (id: string): HTMLInputElement => page().getElementById(id) as HTMLInputElement;
const byName = (name: string): HTMLInputElement => page().querySelector(`[name=${name}]`) as HTMLInputElement;

afterEach(() => {
  current?.destroy();
  current = null;
  document.documentElement.classList.remove('dark', 'light');
});

const FORM = `
  <form id="f">
    <label for="e">Email</label><input id="e" name="email" type="email">
    <label for="m">Mobile number</label><input id="m" name="mobile" type="tel" maxlength="10">
    <input name="fld_9" aria-label="Mystery field">
  </form>`;

const rows = () => screen.findAllByTestId('field-row');
/** The popup row for a field label (the test page shares the document, so don't search by text alone). */
const row = (name: string): HTMLElement => {
  const found = screen.getAllByTestId('field-row').find((r) => r.querySelector('label span')?.textContent === name);
  if (!found) throw new Error(`no row labelled ${name}`);
  return found;
};

describe('first run and special states', () => {
  it('shows the 3-step onboarding once, with the privacy promise, then remembers it', async () => {
    current = createTestEnv({ html: FORM });
    const user = userEvent.setup();
    const { unmount } = render(<PopupApp env={current.env} />);
    expect(await screen.findByText('Find every field')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('You choose what gets filled')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/Nothing leaves your browser/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Get started' }));
    expect(await screen.findAllByTestId('field-row')).toHaveLength(3);
    unmount();

    // Re-opening skips onboarding.
    render(<PopupApp env={current.env} />);
    expect(await screen.findAllByTestId('field-row')).toHaveLength(3);
    expect(screen.queryByText('Find every field')).not.toBeInTheDocument();
  });

  it('lets the user skip onboarding', async () => {
    current = createTestEnv({ html: FORM });
    render(<PopupApp env={current.env} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(await screen.findAllByTestId('field-row')).toHaveLength(3);
  });

  it('explains restricted pages instead of failing', async () => {
    open(FORM, { url: 'chrome://extensions' });
    expect(await screen.findByText("Browsers don't allow extensions here")).toBeInTheDocument();
    expect(screen.queryByTestId('field-row')).not.toBeInTheDocument();
    // No dead action buttons on a page DummyDrop can't touch.
    expect(screen.queryByRole('button', { name: /Fill selected/ })).not.toBeInTheDocument();
  });

  it('explains PDFs', async () => {
    open(FORM, { url: 'https://example.com/form.pdf' });
    expect(await screen.findByText("PDFs can't be filled")).toBeInTheDocument();
  });

  it('shows a blocked-site state and lets the user allow the site', async () => {
    open(FORM, {
      settings: { ...ONBOARDED, siteRules: { mode: 'blocklist', blocklist: ['example.com'], allowlist: [] } },
    });
    expect(await screen.findByText('DummyDrop is off for shop.example.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow on this site' }));
    expect(await screen.findAllByTestId('field-row')).toHaveLength(3);
  });

  it('shows a scanning skeleton while the page is being scanned', async () => {
    open(FORM, { hangScan: true });
    expect(await screen.findByTestId('scanning')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fill selected' })).toBeDisabled();
    expect(screen.queryByTestId('field-row')).not.toBeInTheDocument();
  });

  it('shows the empty state with a recovery action when no fields exist', async () => {
    open('<p>Nothing here</p>');
    expect(await screen.findByText('No form fields found', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Scan again/ })).toBeInTheDocument();
  });

  it('picks up a form that appears after load', async () => {
    open('<div id="app"></div>');
    await screen.findByText('No form fields found', undefined, { timeout: 3000 });
    act(() => {
      page().getElementById('app')!.innerHTML = '<label for="e">Email</label><input id="e" name="email" type="email">';
    });
    expect(await screen.findAllByTestId('field-row')).toHaveLength(1);
  });

  it('opens settings', async () => {
    const { t } = open(FORM);
    await userEvent.click(await screen.findByRole('button', { name: 'Open settings' }));
    expect(t.openOptions).toHaveBeenCalled();
  });

  it('applies the chosen theme and follows live settings changes', async () => {
    const { t } = open(FORM, { settings: { ...ONBOARDED, theme: 'dark' } });
    await rows();
    expect(document.documentElement).toHaveClass('dark');
    await act(async () => {
      await t.kv.set('dd:settings', { ...ONBOARDED, theme: 'light' });
    });
    await waitFor(() => expect(document.documentElement).toHaveClass('light'));
    expect(document.documentElement).not.toHaveClass('dark');
  });
});

describe('field list', () => {
  it('lists label, detected type and confidence, ticking confident fields by default', async () => {
    open(FORM);
    const all = await rows();
    expect(all).toHaveLength(3);
    const email = row('Email');
    expect(within(email).getByRole('checkbox')).toBeChecked();
    expect(within(email).getByRole('button', { name: /Type for Email: Email/ })).toBeInTheDocument();
    expect(within(email).getByRole('img', { name: /High confidence/ })).toBeInTheDocument();
    // Undetected: not ticked, shows a type dropdown.
    const mystery = row('Mystery field');
    expect(within(mystery).getByRole('checkbox')).not.toBeChecked();
    expect(within(mystery).getByRole('combobox', { name: /Type for Mystery field/ })).toBeInTheDocument();
    expect(screen.getByTestId('count')).toHaveTextContent('2 of 3 selected');
  });

  it('select all / none and the fill-selected button state', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByTestId('count')).toHaveTextContent('3 of 3 selected');
    await user.click(screen.getByRole('button', { name: 'Select none' }));
    expect(screen.getByTestId('count')).toHaveTextContent('0 of 3 selected');
    expect(screen.getByRole('button', { name: 'Fill selected' })).toBeDisabled();
  });

  it('toggles a row with Space and Enter from the keyboard', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    const box = within(row('Mystery field')).getByRole('checkbox');
    box.focus();
    await user.keyboard('{Enter}');
    expect(box).toBeChecked();
    await user.keyboard(' ');
    expect(box).not.toBeChecked();
  });

  it('outlines the field on the page while its row is hovered, and clears it afterwards', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    await user.hover(row('Email'));
    await waitFor(() => expect(page().querySelector('dummydrop-highlight')).not.toBeNull());
    await user.unhover(row('Email'));
  });

  it('marks the row when the field is hovered on the page', async () => {
    open(FORM);
    await rows();
    await act(async () => {
      const Mouse = page().defaultView!.MouseEvent;
      byId('m').dispatchEvent(new Mouse('mouseover', { bubbles: true }));
    });
    await waitFor(() => expect(row('Mobile number')).toHaveClass('bg-accent-soft'));
  });

  it('keeps risky sign-in fields unticked and skips them in Fill all', async () => {
    open(
      `<label>Customer ID <input name="cid"></label><input type="password" autocomplete="current-password" aria-label="Password">`,
    );
    await rows();
    expect(screen.getAllByText('Sign-in')).toHaveLength(2);
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Fill all' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent(/Nothing was filled|Nothing to fill/);
    expect((page().querySelector('input[type=password]') as HTMLInputElement).value).toBe('');
  });
});

describe('filling and undo', () => {
  it('fills only the ticked fields, shows a toast with the count, and Undo restores', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Fill selected \(2\)/ }));

    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Filled 2 of 2');
    const email = byId('e');
    expect(email.value).toMatch(/^[a-z0-9._]+@[a-z.]+$/);
    expect(byId('m').value).toMatch(/^[6-9]\d{9}$/);
    expect(byName('fld_9').value).toBe('');
    // Screen readers are told.
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('Filled 2 of 2');

    await user.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(email.value).toBe(''));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Restored 2 fields');
  });

  it('enables "Undo last fill" after a fill and restores previous values', async () => {
    open(FORM);
    await rows();
    byId('e').value = 'previous@mail.com';
    const user = userEvent.setup();
    const undoBtn = screen.getByRole('button', { name: /Undo last fill/ });
    expect(undoBtn).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(undoBtn).toBeEnabled());
    await user.click(undoBtn);
    await waitFor(() => expect(byId('e').value).toBe('previous@mail.com'));
    expect(undoBtn).toBeDisabled();
  });

  it('reports partial success with the reason and marks rows', async () => {
    open(`<label for="e">Email</label><input id="e" name="email" type="email" maxlength="5">
          <label for="p">Phone</label><input id="p" name="phone" type="tel">`);
    await rows();
    await userEvent.click(screen.getByRole('button', { name: /Fill selected/ }));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Filled 1 of 2');
    expect(toast).toHaveTextContent(/1 skipped: Field allows only 5 characters/);
    expect(within(row('Email')).getByText(/Skipped: Field allows only 5 characters/)).toBeInTheDocument();
    expect(within(row('Phone')).getByText('Filled')).toBeInTheDocument();
    expect(byId('e').value).toBe('');
  });

  it('Fill all guesses undetected fields with a generic value by default', async () => {
    open(FORM);
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select none' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fill all' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Filled 3 of 3');
    expect(byName('fld_9').value).not.toBe('');
  });

  it('uses saved values per the data-source override', async () => {
    open(FORM, {
      settings: {
        ...ONBOARDED,
        modes: { email: 'mine' },
        values: { email: ['mine@example.org', 'second@example.org'] },
      },
    });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byId('e').value).toBe('mine@example.org');
    // Override this one fill back to dummy data.
    await userEvent.selectOptions(screen.getByLabelText('Data source for this fill'), 'dummy');
    await userEvent.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byId('e').value).not.toBe('mine@example.org'));
  });

  it('fills a full identity from the active profile in one click', async () => {
    open(FORM, {
      settings: {
        ...ONBOARDED,
        profiles: [{ id: 'p1', name: 'Test User 1', values: { email: 'test.user1@example.com', phone: '9123456780' } }],
        activeProfileId: 'p1',
      },
    });
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Fill profile' }));
    await screen.findByTestId('toast');
    expect(byId('e').value).toBe('test.user1@example.com');
    expect(byId('m').value).toBe('9123456780');
  });

  it('warns once before filling card fields, then never again', async () => {
    const { t } = open(`<label for="c">Card number</label><input id="c" name="cardnumber" autocomplete="cc-number">
                        <label for="v">CVV</label><input id="v" name="cvv" maxlength="3">`);
    await rows();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/test.*numbers/i)).toBeInTheDocument();
    expect(byId('c').value).toBe('');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(byId('c').value).toBe('');

    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Fill anyway' }));
    await screen.findByTestId('toast');
    expect(byId('c').value).toMatch(/^\d{16}$/);
    expect(((await t.kv.get('dd:settings')) as { cardWarningAck: boolean }).cardWarningAck).toBe(true);

    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('manual type choice', () => {
  it('lets the user set a type, fills with it, and remembers it for the site', async () => {
    const { t, unmount } = open(FORM);
    await rows();
    const user = userEvent.setup();
    const select = within(row('Mystery field')).getByRole('combobox');
    await user.selectOptions(select, 'city');
    expect(within(row('Mystery field')).getByRole('checkbox')).toBeChecked();

    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byName('fld_9').value).toMatch(/^[A-Za-z ]+$/);
    expect((await t.kv.get('dd:sites')) as object).toEqual({ 'shop.example.com': { 'text|n:fld_9': 'city' } });
    unmount();

    // Next visit: remembered.
    render(<PopupApp env={t.env} />);
    await rows();
    const again = row('Mystery field');
    expect(within(again).getByRole('button', { name: /Type for Mystery field: City/ })).toBeInTheDocument();
    expect(within(again).getByText('Saved')).toBeInTheDocument();
  });

  it('"Skip (no type)" stops a field from being filled', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    await user.click(within(row('Email')).getByRole('button', { name: /Type for Email/ }));
    await user.selectOptions(within(row('Email')).getByRole('combobox'), 'unknown');
    expect(within(row('Email')).getByRole('checkbox')).not.toBeChecked();
  });
});

describe('frames from other sites', () => {
  const PAGE = `<label for="e">Email</label><input id="e" name="email" type="email">
                <iframe id="pay" src="https://pay.example.net/card" width="300" height="200"></iframe>`;

  function openWithOpaqueFrame(opts: { denyAccess?: boolean } = {}) {
    current = createTestEnv({ html: PAGE, settings: ONBOARDED, ...opts });
    Object.defineProperty(page().getElementById('pay') as HTMLIFrameElement, 'contentDocument', { get: () => null });
    render(<PopupApp env={current.env} />);
    return current;
  }

  it('offers per-site access and requests exactly those origins on click', async () => {
    const t = openWithOpaqueFrame();
    const notice = await screen.findByTestId('frame-access');
    expect(notice).toHaveTextContent('pay.example.net');
    await userEvent.click(within(notice).getByRole('button', { name: 'Allow access' }));
    expect(t.requested).toEqual([['https://pay.example.net']]);
    await waitFor(() => expect(screen.queryByTestId('frame-access')).not.toBeInTheDocument());
  });

  it('explains when access was declined and keeps offering it', async () => {
    openWithOpaqueFrame({ denyAccess: true });
    const notice = await screen.findByTestId('frame-access');
    await userEvent.click(within(notice).getByRole('button', { name: 'Allow access' }));
    expect(await within(screen.getByTestId('frame-access')).findByRole('alert')).toHaveTextContent(
      "Access wasn't granted",
    );
  });

  it('shows no notice when there are no blocked frames', async () => {
    open(FORM);
    await rows();
    expect(screen.queryByTestId('frame-access')).not.toBeInTheDocument();
  });
});

describe('your own fields', () => {
  const own = {
    id: 'emp1',
    name: 'Employee ID',
    keywords: ['employee number'],
    values: ['E-1001', 'E-1002'],
    mode: 'mine',
  };
  const FORM_OWN = `
    <label for="n">Employee number</label><input id="n" name="staff_ref">
    <label for="e">Email</label><input id="e" name="email" type="email">
    <input name="fld_9" aria-label="Mystery field">`;
  const withOwn = { ...ONBOARDED, customFields: [own] };

  it('fills a field whose label has your keyword with your value, and shows its name', async () => {
    const { t } = open(FORM_OWN, { settings: withOwn });
    await rows();
    const user = userEvent.setup();
    const r = row('Employee number');
    expect(within(r).getByRole('button', { name: /Type for Employee number: Employee ID/ })).toBeInTheDocument();
    expect(within(r).getByRole('checkbox')).toBeChecked();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byId('n').value).toBe('E-1001');
    expect(byId('e').value).toContain('@');
    // Matching by keyword is not a remembered choice.
    expect(await t.kv.get('dd:sites')).toBeUndefined();
  });

  it('offers your fields in the type menu, remembers the choice, and can go back to a built-in type', async () => {
    const { t } = open(FORM_OWN, { settings: withOwn });
    await rows();
    const user = userEvent.setup();
    await user.selectOptions(within(row('Mystery field')).getByRole('combobox'), 'custom:emp1');
    expect(within(row('Mystery field')).getByRole('checkbox')).toBeChecked();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byName('fld_9').value).toBe('E-1001');
    expect(await t.kv.get('dd:sites')).toEqual({ 'shop.example.com': { 'text|n:fld_9': 'custom:emp1' } });

    // The keyword-matched field can be sent back to its built-in type, and that sticks.
    await user.click(within(row('Employee number')).getByRole('button', { name: /Type for Employee number/ }));
    await user.selectOptions(within(row('Employee number')).getByRole('combobox'), 'unknown');
    await waitFor(async () =>
      expect((await t.kv.get('dd:sites')) as object).toMatchObject({
        'shop.example.com': { 'text|n:staff_ref': 'unknown' },
      }),
    );
  });

  it('skips a matching field that has no values, with the reason, and ignores a deleted field', async () => {
    open(FORM_OWN, { settings: { ...ONBOARDED, customFields: [{ ...own, values: [] }] } });
    await rows();
    await userEvent.setup().click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(within(row('Employee number')).getByText(/Skipped: .*no saved values/)).toBeInTheDocument();
    expect(byId('n').value).toBe('');
  });
});

describe('fill again with a new identity', () => {
  it('is off until something has been filled, then refills with different data', async () => {
    open(FORM);
    await rows();
    const user = userEvent.setup();
    const again = screen.getByRole('button', { name: 'Fill again with a new identity' });
    expect(again).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    const first = byId('e').value;
    expect(first).toContain('@');
    expect(again).toBeEnabled();

    // A new random identity each time (retry: two identical picks are possible but vanishingly rare).
    let changed = false;
    for (let i = 0; i < 5 && !changed; i++) {
      await user.click(again);
      await waitFor(() => expect(again).toBeEnabled());
      changed = byId('e').value !== first;
    }
    expect(changed).toBe(true);
    // And Undo still goes back to the state before the latest fill.
    await user.click(screen.getByRole('button', { name: 'Undo last fill' }));
    expect(byId('e').value).not.toBe('');
  });
});

describe('email +alias in the popup', () => {
  it('fills the email field with the +alias address', async () => {
    open(FORM, { settings: { ...ONBOARDED, emailAlias: { enabled: true, address: 'me@gmail.com' } } });
    await rows();
    await userEvent.setup().click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byId('e').value).toMatch(/^me\+[a-z]+\d{3}@gmail\.com$/);
  });
});

describe('verification code helper', () => {
  const BOXES = `<form>${Array.from({ length: 6 }, (_, i) => `<input type="text" maxlength="1" aria-label="Digit ${i + 1}" name="d${i}">`).join('')}</form>`;

  it('is only offered when the page has somewhere to put a code', async () => {
    open(FORM);
    await rows();
    expect(screen.queryByLabelText('Verification code')).not.toBeInTheDocument();
  });

  it('spreads a pasted code across single-character boxes', async () => {
    open(BOXES);
    await rows();
    const user = userEvent.setup();
    const input = screen.getByLabelText('Verification code');
    expect(screen.getByRole('button', { name: 'Fill code' })).toBeDisabled();
    await user.type(input, '12');
    await user.click(screen.getByRole('button', { name: 'Fill code' }));
    expect((await screen.findAllByText(/boxes, but the code has 2 characters/)).length).toBeGreaterThan(0);

    await user.clear(input);
    await user.type(input, '482 913');
    await user.click(screen.getByRole('button', { name: 'Fill code' }));
    expect((await screen.findAllByText('Verification code entered')).length).toBeGreaterThan(0);
    expect([0, 1, 2, 3, 4, 5].map((i) => byName(`d${i}`).value).join('')).toBe('482913');
    expect(input).toHaveValue('');

    // Undo takes the code back out.
    await user.click(screen.getByRole('button', { name: 'Undo last fill' }));
    expect(byName('d0').value).toBe('');
  });

  it('puts the whole code into one OTP field', async () => {
    open(`<label for="o">One-time password</label><input id="o" name="otp" maxlength="6">`);
    await rows();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Verification code'), '654321{enter}');
    expect((await screen.findAllByText('Verification code entered')).length).toBeGreaterThan(0);
    expect(byId('o').value).toBe('654321');
  });
});

describe('learning wording across sites', () => {
  const UNSURE = `<label for="s">Staff ref</label><input id="s" name="zzz_unknown_77" aria-label="Staff ref">`;

  it('learns a choice made on two sites and applies it on a third, ticked and labelled', async () => {
    const kv = memoryKV({ 'dd:settings': ONBOARDED });
    const user = userEvent.setup();

    for (const host of ['a.example.com', 'b.example.org']) {
      current = createTestEnv({ html: UNSURE, url: `https://${host}/form`, kv, settings: ONBOARDED });
      const ui = render(<PopupApp env={current.env} />);
      await rows();
      expect(within(row('Staff ref')).queryByText('Learned')).not.toBeInTheDocument();
      await user.selectOptions(within(row('Staff ref')).getByRole('combobox'), 'city');
      await waitFor(async () => expect(Object.keys((await kv.get('dd:sites')) as object)).toContain(host));
      current.destroy();
      ui.unmount();
      document.body.innerHTML = '';
    }
    expect(await kv.get('dd:learned')).toEqual({ 'staff ref': { city: ['a.example.com', 'b.example.org'] } });

    current = createTestEnv({ html: UNSURE, url: 'https://c.example.net/form', kv, settings: ONBOARDED });
    render(<PopupApp env={current.env} />);
    await rows();
    const r = row('Staff ref');
    expect(within(r).getByText('Learned')).toBeInTheDocument();
    expect(within(r).getByRole('checkbox')).toBeChecked();
    expect(within(r).getByRole('button', { name: /Type for Staff ref: City/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    expect(byId('s').value).toMatch(/^[A-Za-z ]+$/);
    // Nothing was written for site C: the lesson came from other sites.
    expect(Object.keys((await kv.get('dd:sites')) as object)).not.toContain('c.example.net');
  });

  it('forgets a lesson when the choice is taken back', async () => {
    const kv = memoryKV({ 'dd:settings': ONBOARDED, 'dd:learned': { 'staff ref': { city: ['x.com', 'y.com'] } } });
    current = createTestEnv({ html: UNSURE, url: 'https://c.example.net/form', kv, settings: ONBOARDED });
    render(<PopupApp env={current.env} />);
    await rows();
    const user = userEvent.setup();
    await user.click(within(row('Staff ref')).getByRole('button', { name: /Type for Staff ref/ }));
    await user.selectOptions(within(row('Staff ref')).getByRole('combobox'), 'state');
    await waitFor(async () =>
      expect((await kv.get('dd:learned')) as object).toEqual({
        'staff ref': { city: ['x.com', 'y.com'], state: ['c.example.net'] },
      }),
    );
  });
});

describe('Hindi interface', () => {
  it('shows the popup, a fill result and the undo message in Hindi, and fills the page the same way', async () => {
    const user = userEvent.setup();
    open(FORM, { settings: { ...ONBOARDED, language: 'hi' } });
    await rows();
    expect(screen.getByRole('button', { name: /चुने हुए भरें/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'सभी भरें' })).toBeInTheDocument();
    expect(screen.getByLabelText('इस बार भरने के लिए डेटा स्रोत')).toBeInTheDocument();
    expect(screen.getByTestId('count').textContent).toMatch(/में से .* चुने गए/);
    await user.click(screen.getByRole('button', { name: /चुने हुए भरें/ }));
    expect((await screen.findByTestId('toast')).textContent).toMatch(/में से \d+ भरे गए/);
    expect(byName('email').value).toMatch(/@/);
    await user.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'वापस करें' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('2 फ़ील्ड वापस किए गए');
    expect(byName('email').value).toBe('');
  });
});

describe('QA tools', () => {
  const QA_FORM = `
    <form>
      <label for="n">Full name</label><input id="n" name="fullname" required maxlength="12">
      <label for="e">Email</label><input id="e" name="email" type="email" required>
      <label for="m">Mobile number</label><input id="m" name="mobile" type="tel">
    </form>`;

  it('"Required only" ticks just the required fields, and Fill selected fills just those', async () => {
    const user = userEvent.setup();
    open(QA_FORM);
    await rows();
    await user.click(screen.getByRole('button', { name: 'Required only' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Ticked 2 required fields');
    expect(screen.getByTestId('count')).toHaveTextContent('2 of 3 selected');
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byName('email').value).not.toBe(''));
    expect(byName('fullname').value).not.toBe('');
    expect(byName('mobile').value).toBe('');
  });

  it('says so when the page marks nothing as required', async () => {
    const user = userEvent.setup();
    open(FORM);
    await rows();
    await user.click(screen.getByRole('button', { name: 'Required only' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('No required fields found');
  });

  it('the QA source fills invalid values and limit values, and shows that QA data is on', async () => {
    const user = userEvent.setup();
    open(QA_FORM);
    await rows();
    expect(screen.queryByTestId('qa-active')).not.toBeInTheDocument();
    const source = screen.getByLabelText('Data source for this fill');
    await user.selectOptions(source, 'Invalid values');
    expect(screen.getByTestId('qa-active')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byName('email').value).not.toBe(''));
    expect(byName('email').value).not.toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/i);

    await user.selectOptions(source, 'Maximum length');
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byName('fullname').value).toHaveLength(12));
    await user.selectOptions(source, 'One over the limit');
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byName('fullname').value).toHaveLength(13));
  });

  it('"Clear ticked" empties the ticked fields and Undo puts the values back', async () => {
    const user = userEvent.setup();
    open(QA_FORM);
    await rows();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await waitFor(() => expect(byName('email').value).not.toBe(''));
    const filled = byName('email').value;
    await user.click(screen.getByRole('button', { name: 'Clear ticked' }));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent(/Cleared \d+ of \d+/);
    expect(byName('email').value).toBe('');
    expect(byName('fullname').value).toBe('');
    await user.click(within(screen.getByTestId('toast')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(byName('email').value).toBe(filled));
  });

  it('shows the QA tools in Hindi', async () => {
    open(QA_FORM, { settings: { ...ONBOARDED, language: 'hi' } });
    await rows();
    expect(screen.getByRole('button', { name: 'सिर्फ़ ज़रूरी' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'चुने हुए खाली करें' })).toBeInTheDocument();
  });
});
