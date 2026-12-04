import { useEffect, useLayoutEffect, useRef } from 'react';

// Keeps only digits and (optionally) one decimal point. The returned string is the raw value
// that gets stored (no commas), so the rest of the app can keep using Number(value).
const sanitizeMoney = (text, maxDecimals) => {
  let cleaned = String(text ?? '').replace(/[^\d.]/g, '');
  if (maxDecimals === 0) cleaned = cleaned.replace(/\./g, '');
  const dot = cleaned.indexOf('.');
  if (dot !== -1) {
    cleaned = cleaned.slice(0, dot + 1)
      + cleaned.slice(dot + 1).replace(/\./g, '').slice(0, maxDecimals);
  }
  if (cleaned.startsWith('.')) cleaned = `0${cleaned}`;
  return cleaned.replace(/^0+(?=\d)/, '');
};

export const formatMoneyText = (raw) => {
  const text = String(raw ?? '');
  if (!text) return '';
  const [whole, decimals] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimals === undefined ? grouped : `${grouped}.${decimals}`;
};

// Text input that shows thousands separators while typing (25000 -> 25,000).
// onChange receives { target: { name, value } } where value has no commas.
export default function MoneyInput({
  value,
  onChange,
  name,
  maxDecimals = 2,
  min,
  max,
  required,
  inputMode,
  ...rest
}) {
  const inputRef = useRef(null);
  const pendingDigits = useRef(null);
  const display = formatMoneyText(value);

  // Put the caret back where the person was typing after commas are added or removed.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (pendingDigits.current === null || !el || document.activeElement !== el) return;
    let remaining = pendingDigits.current;
    let position = 0;
    while (position < display.length && remaining > 0) {
      if (/[\d.]/.test(display[position])) remaining -= 1;
      position += 1;
    }
    el.setSelectionRange(position, position);
    pendingDigits.current = null;
  });

  // The field is plain text, so enforce the range ourselves.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const amount = Number(value);
    let message = '';
    if (value !== '' && value != null && Number.isFinite(amount)) {
      if (min != null && amount < Number(min)) message = `Enter an amount of at least ${formatMoneyText(min)}.`;
      else if (max != null && amount > Number(max)) message = `Enter an amount of at most ${formatMoneyText(max)}.`;
    }
    el.setCustomValidity(message);
  }, [value, min, max]);

  const handleChange = (event) => {
    const el = event.target;
    const caret = el.selectionStart ?? el.value.length;
    pendingDigits.current = (el.value.slice(0, caret).match(/[\d.]/g) || []).length;
    onChange({ target: { name, value: sanitizeMoney(el.value, maxDecimals), type: 'text' } });
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      name={name}
      inputMode={inputMode || (maxDecimals === 0 ? 'numeric' : 'decimal')}
      autoComplete="off"
      required={required}
      value={display}
      onChange={handleChange}
    />
  );
}
