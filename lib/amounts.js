// Validates whole chip units without silently rounding money or accepting malformed input.
export function validateChipAmount(amount, { allowZero = false, label = 'Amount' } = {}) {
  if (!Number.isSafeInteger(amount) || amount < (allowZero ? 0 : 1)) {
    throw new Error(`${label} must be ${allowZero ? 'a nonnegative' : 'a positive'} whole number of chips.`);
  }
  return amount;
}

// Parses a typed chip amount strictly so decimals and partially numeric strings are rejected.
export function parseChipAmount(value, options) {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) throw new Error('Enter a whole number of chips; decimals and other characters are not supported.');
  return validateChipAmount(Number(text), options);
}

// Parses, validates, sorts, and deduplicates the host's comma-separated chip denominations.
export function parseChipDenominations(value) {
  return [...new Set(String(value).split(',').map((part) => parseChipAmount(part)))].sort((a, b) => a - b);
}
