import { afterEach, describe, expect, it } from 'vitest';
import { detectFieldType, type Signals } from '../../src/core/detection';
import { FieldScanner } from '../../src/core/scanner';

afterEach(() => {
  document.body.innerHTML = '';
});

const scan = (html: string) => {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false }).scan();
};
const typeOf = (s: Partial<Signals>): string => detectFieldType({ inputType: 'text', ...s }).type;

describe('labels that used to be read as something else', () => {
  it.each([
    ['Postal address', 'address1'],
    ['Emergency contact name', 'fullName'],
    ['Name as per Aadhaar', 'fullName'],
    ['Name as per PAN', 'fullName'],
    ['Name as per passport', 'fullName'],
    ['Place of birth', 'city'],
    ['Birth place', 'city'],
    ['Vehicle model', 'unknown'],
    ['Vehicle number', 'vehicleReg'],
    ['Invoice date', 'pastDate'],
    ['Invoice amount', 'unknown'],
    ['Invoice number', 'invoiceNo'],
    ['Passport expiry date', 'futureDate'],
    ['Driving licence expiry', 'futureDate'],
    ['Policy expiry date', 'futureDate'],
    ['Card expiry date', 'cardExpiry'],
    ['Expiry date', 'cardExpiry'],
    ['Unit price', 'unknown'],
    ['Rate per unit', 'unknown'],
    ['GST registered name', 'company'],
    ['GST number', 'gstin'],
    ['School phone', 'phone'],
    ['Experience (In Years)', 'experience'],
    ['Work experience', 'longText'],
    ['Text area', 'unknown'],
  ])('%s is %s', (label, type) => {
    expect(typeOf({ label })).toBe(type);
  });

  it('sees through a counter glued to a name', () => {
    expect(typeOf({ name: 'email1' })).toBe('email');
    expect(typeOf({ name: 'phone1' })).toBe('phone');
    expect(typeOf({ name: 'firstName1' })).toBe('firstName');
    expect(typeOf({ id: 'mobile1' })).toBe('phone');
    expect(typeOf({ name: 'address1' })).toBe('address1');
    expect(typeOf({ name: 'address2' })).toBe('address2');
  });

  it('trusts the words of a field over type="tel", which many pages use for its number keypad', () => {
    const tel = (label: string) => typeOf({ inputType: 'tel', label });
    expect(tel('ZIP')).toBe('pincode');
    expect(tel('CVV')).toBe('cvv');
    expect(tel('Card number')).toBe('cardNumber');
    expect(tel('OTP')).toBe('otp');
    expect(tel('Aadhaar number')).toBe('aadhaar');
    expect(tel('Age')).toBe('age');
    expect(tel('Mobile')).toBe('phone');
    expect(detectFieldType({ inputType: 'tel' })).toMatchObject({ type: 'phone', needsReview: false });
  });

  it('does not take autocomplete="new-password" on an ordinary field for a password', () => {
    expect(typeOf({ label: 'City', autocomplete: 'new-password' })).toBe('city');
    expect(typeOf({ label: 'Choose a password', autocomplete: 'new-password' })).toBe('password');
    expect(typeOf({ inputType: 'password', autocomplete: 'new-password' })).toBe('password');
  });

  it('believes the visible label over a contradicting name and id', () => {
    expect(typeOf({ label: 'Email', name: 'userName', id: 'userName' })).toBe('email');
    expect(typeOf({ label: 'User Name', name: 'email', id: 'email' })).toBe('username');
  });

  it('only gives a picker or number box a kind of value it can hold', () => {
    for (const label of ['Contact date', 'Passport', 'Company incorporation date', 'Salary date', 'Enrollment date']) {
      const type = typeOf({ inputType: 'date', label });
      expect(['unknown', 'futureDate', 'pastDate', 'currentDate', 'appointmentDate'], label).toContain(type);
    }
    expect(typeOf({ inputType: 'time', label: 'Check in' })).toBe('unknown');
    expect(typeOf({ inputType: 'number', label: 'City' })).toBe('unknown');
  });

  it('knows a title or gender list by its options', () => {
    const [title, sex] = scan(`
      <label for="t">Title</label><select id="t"><option>Mr</option><option>Mrs</option></select>
      <label for="g">I am</label><select id="g"><option>Male</option><option>Female</option></select>`);
    expect(title!.detection.type).toBe('salutation');
    expect(sex!.detection.type).toBe('gender');
  });
});

describe('scanning', () => {
  it('keeps fields that are scrolled above the screen, but not ones parked off the page', () => {
    document.body.innerHTML = `<div id="box"><label for="e">Email</label><input id="e" type="email"></div>
      <input id="trap" name="nickname">`;
    const at = (id: string, top: number): void => {
      document.getElementById(id)!.getBoundingClientRect = () =>
        ({ width: 100, height: 20, top, bottom: top + 20, left: 0, right: 100 }) as DOMRect;
    };
    at('e', -500);
    at('trap', -9999);
    const found = () => new FieldScanner(document).scan().map((f) => f.fingerprint);
    expect(found()).toEqual([]);
    document.getElementById('box')!.scrollTop = 800;
    expect(found()).toEqual(['email|l:email']);
  });

  it('leaves out fields of a disabled group, except in its first legend', () => {
    const fields = scan(`<fieldset disabled><legend><input name="kept"></legend>
      <input type="email" name="off"></fieldset>`);
    expect(fields.map((f) => f.name)).toEqual(['kept']);
  });

  it('knows a placeholder option however it is dressed up', () => {
    const first = (label: string, value = 'x', next = 'Apple') =>
      scan(
        `<select><option value="${value}">${label}</option><option>${next}</option><option>Pear</option></select>`,
      )[0]!.options![0]!.placeholder === true;
    for (const label of ['- Select -', '[Select]', '== Select ==', '--', 'Please choose', '-- None --']) {
      expect(first(label), label).toBe(true);
    }
    expect(first('Month', '0', 'January')).toBe(true);
    expect(first('Pickup')).toBe(false);
    expect(first('Selected items')).toBe(false);
    expect(first('Month', 'monthly', 'Yearly')).toBe(false);
  });

  it('keeps radio groups of two forms apart, inside one shadow root too', () => {
    document.body.innerHTML = '<div id="host"></div>';
    const form = '<form><input type="radio" name="p" value="a"><input type="radio" name="p" value="b"></form>';
    document.getElementById('host')!.attachShadow({ mode: 'open' }).innerHTML = form + form;
    expect(new FieldScanner(document, { checkLayout: false }).scan()).toHaveLength(2);
  });

  it('never fills a trap that tells people to leave it empty', () => {
    const fields = scan(`
      <label for="a">Leave this field blank to prove your humanity</label><input id="a" name="email2">
      <label for="b">If you are human, please ignore this field.</label><input id="b" name="last_name">`);
    expect(fields.map((f) => f.skipGuess)).toEqual(['captcha', 'captcha']);
  });

  it('never records a password that "show password" has made readable, or a PIN', () => {
    document.body.innerHTML = `
      <label for="p">Secret</label><input id="p" type="password" name="x1" value="hunter2">
      <label for="m">UPI PIN</label><input id="m" value="4821">
      <label for="z">PIN code</label><input id="z" value="411001">
      <label for="q">Enter password</label><input id="q" value="hunter3">`;
    const scanner = new FieldScanner(document, { checkLayout: false });
    scanner.scan();
    (document.getElementById('p') as HTMLInputElement).type = 'text';
    const values = Object.fromEntries(scanner.scan().map((f) => [f.label, scanner.readValue(f.id)]));
    expect(values).toEqual({ Secret: null, 'UPI PIN': null, 'PIN code': '411001', 'Enter password': null });
  });
});
