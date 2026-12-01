import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useState } from 'react';

export interface TestProps {
  /** Panel heading text. */
  title?: string;
  /** Optional description rendered under the title. */
  description?: string;
  /** Initial display value, e.g. "12.5". */
  initialValue?: string;
  /** Legacy seed value kept for backwards compatibility with the old counter. */
  initialCount?: number;
  /** Extra content rendered under the keypad. */
  children?: ReactNode;
}

const BLACK = '#120c02';
const INK = '#1c1405';
const INK_LIFT = '#241a06';
const WHITE = '#fffdf2';
const CREAM_TEXT = 'rgba(255, 249, 224, 0.74)';
const CREAM_TEXT_SOFT = 'rgba(255, 249, 224, 0.56)';
const LINE = 'rgba(255, 214, 51, 0.24)';
const LINE_STRONG = 'rgba(255, 214, 51, 0.46)';
const YELLOW = '#ffd633';
const YELLOW_LIGHT = '#ffee99';
const YELLOW_DEEP = '#c99400';
const ON_YELLOW = '#2a2000';

const MAX_DIGITS = 12;

type Operator = '+' | '−' | '×' | '÷';

interface CalcState {
  /** Raw entry text, e.g. "-12.5". */
  entry: string;
  /** Left-hand operand waiting for the next operator. */
  accumulator: number | null;
  /** Pending operator. */
  operator: Operator | null;
  /** True when the next digit should start a fresh entry. */
  awaitingEntry: boolean;
  /** Secondary line describing the pending computation. */
  expression: string;
  /** Non-null when the last operation failed. */
  error: string | null;
  /** Operand/operator replayed when "=" is pressed again. */
  repeat: { operator: Operator; operand: number } | null;
}

const makeInitialState = (seed: string): CalcState => {
  const trimmed = seed.trim();
  const numeric = Number(trimmed);
  const entry = trimmed !== '' && Number.isFinite(numeric) ? trimmed : '0';
  return {
    entry,
    accumulator: null,
    operator: null,
    awaitingEntry: true,
    expression: '',
    error: null,
    repeat: null,
  };
};

/** Compact raw string for a computed number (no grouping separators). */
function raw(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toPrecision(12));
  return String(rounded);
}

/** Formats an entry/computation result with thousands separators. */
function formatEntry(entry: string): string {
  const negative = entry.startsWith('-');
  const body = negative ? entry.slice(1) : entry;
  const [intPart, decPart] = body.split('.');
  const grouped = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const decimal = body.includes('.') ? `.${decPart ?? ''}` : '';
  return `${negative ? '-' : ''}${grouped}${decimal}`;
}

function compute(left: number, right: number, operator: Operator): number {
  switch (operator) {
    case '+':
      return left + right;
    case '−':
      return left - right;
    case '×':
      return left * right;
    case '÷':
      return right === 0 ? Number.NaN : left / right;
  }
}

function fail(state: CalcState, message: string, expression: string): CalcState {
  return { ...state, entry: '0', error: message, expression, awaitingEntry: true, repeat: null };
}

function inputDigit(state: CalcState, digit: string): CalcState {
  const base = state.error ? makeInitialState('0') : state;
  if (base.awaitingEntry) return { ...base, entry: digit, awaitingEntry: false };
  if (base.entry.replace(/[-.]/g, '').length >= MAX_DIGITS) return base;
  if (base.entry === '0') return { ...base, entry: digit };
  if (base.entry === '-0') return { ...base, entry: `-${digit}` };
  return { ...base, entry: `${base.entry}${digit}` };
}

function inputDot(state: CalcState): CalcState {
  const base = state.error ? makeInitialState('0') : state;
  if (base.awaitingEntry) return { ...base, entry: '0.', awaitingEntry: false };
  if (base.entry.includes('.')) return base;
  return { ...base, entry: `${base.entry}.` };
}

function toggleSign(state: CalcState): CalcState {
  const base = state.error ? makeInitialState('0') : state;
  if (Number(base.entry) === 0) return base;
  const entry = base.entry.startsWith('-') ? base.entry.slice(1) : `-${base.entry}`;
  return { ...base, entry };
}

function percent(state: CalcState): CalcState {
  const base = state.error ? makeInitialState('0') : state;
  const value = Number(base.entry) / 100;
  if (!Number.isFinite(value)) return fail(base, 'Result is out of range', base.expression);
  return { ...base, entry: raw(value), awaitingEntry: true };
}

function backspace(state: CalcState): CalcState {
  if (state.error) return makeInitialState('0');
  if (state.awaitingEntry) return state;
  const next = state.entry.slice(0, -1);
  if (next === '' || next === '-') return { ...state, entry: '0' };
  return { ...state, entry: next };
}

function chooseOperator(state: CalcState, operator: Operator): CalcState {
  const base = state.error ? makeInitialState('0') : state;
  const value = Number(base.entry);

  if (base.operator !== null && base.accumulator !== null && !base.awaitingEntry) {
    const result = compute(base.accumulator, value, base.operator);
    if (!Number.isFinite(result)) {
      const message = Number.isNaN(result) ? 'Cannot divide by zero' : 'Result is out of range';
      return fail(base, message, `${formatEntry(raw(base.accumulator))} ${base.operator} ${formatEntry(base.entry)}`);
    }
    const next = raw(result);
    return {
      entry: next,
      accumulator: result,
      operator,
      awaitingEntry: true,
      expression: `${formatEntry(next)} ${operator}`,
      error: null,
      repeat: null,
    };
  }

  const left = base.accumulator !== null && base.awaitingEntry ? base.accumulator : value;
  const next = raw(left);
  return {
    ...base,
    entry: next,
    accumulator: left,
    operator,
    awaitingEntry: true,
    expression: `${formatEntry(next)} ${operator}`,
    repeat: null,
  };
}

function equals(state: CalcState): CalcState {
  if (state.error) return makeInitialState('0');

  const value = Number(state.entry);

  if (state.operator !== null && state.accumulator !== null) {
    const operand = state.awaitingEntry ? state.accumulator : value;
    const result = compute(state.accumulator, operand, state.operator);
    const expression = `${formatEntry(raw(state.accumulator))} ${state.operator} ${formatEntry(raw(operand))} =`;
    if (!Number.isFinite(result)) {
      const message = Number.isNaN(result) ? 'Cannot divide by zero' : 'Result is out of range';
      return fail(state, message, expression);
    }
    return {
      entry: raw(result),
      accumulator: null,
      operator: null,
      awaitingEntry: true,
      expression,
      error: null,
      repeat: { operator: state.operator, operand },
    };
  }

  if (state.repeat) {
    const result = compute(value, state.repeat.operand, state.repeat.operator);
    const expression = `${formatEntry(raw(value))} ${state.repeat.operator} ${formatEntry(raw(state.repeat.operand))} =`;
    if (!Number.isFinite(result)) {
      const message = Number.isNaN(result) ? 'Cannot divide by zero' : 'Result is out of range';
      return fail(state, message, expression);
    }
    return { ...state, entry: raw(result), awaitingEntry: true, expression, error: null };
  }

  return { ...state, awaitingEntry: true, expression: `${formatEntry(state.entry)} =` };
}

const rootStyle: CSSProperties = {
  position: 'relative',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  gap: '1rem',
  padding: '1.35rem 1.35rem 1.2rem',
  borderRadius: '18px',
  border: `1px solid ${LINE_STRONG}`,
  background: `linear-gradient(150deg, ${INK} 0%, ${BLACK} 52%, ${INK_LIFT} 100%)`,
  boxShadow:
    'inset 0 1px 0 rgba(255, 214, 51, 0.24), 0 1px 2px rgba(0, 0, 0, 0.6), 0 10px 28px -14px rgba(0, 0, 0, 0.85), 0 28px 54px -34px rgba(122, 92, 0, 0.9)',
  color: CREAM_TEXT,
};

/** Yellow accent: top hairline rule + warm corner glow. */
const accentStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  background: `linear-gradient(90deg, rgba(255, 214, 51, 0) 0%, rgba(255, 214, 51, 0.8) 30%, ${YELLOW} 50%, rgba(255, 214, 51, 0.8) 70%, rgba(255, 214, 51, 0) 100%) top / 100% 2px no-repeat, radial-gradient(90% 70% at 100% 0%, rgba(255, 214, 51, 0.2) 0%, rgba(255, 214, 51, 0) 62%)`,
};

const headerStyle: CSSProperties = {
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.3rem',
  paddingRight: '0.5rem',
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: '1.0625rem',
  fontWeight: 650,
  lineHeight: 1.35,
  letterSpacing: '-0.012em',
  background: `linear-gradient(180deg, ${WHITE} 0%, ${YELLOW_LIGHT} 55%, ${YELLOW_DEEP} 100%)`,
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  WebkitTextFillColor: 'transparent',
  color: WHITE,
};

const descStyle: CSSProperties = {
  margin: 0,
  maxWidth: '48ch',
  fontSize: '0.8125rem',
  lineHeight: 1.55,
  color: CREAM_TEXT_SOFT,
};

const bodyStyle: CSSProperties = {
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.875rem',
};

const displayStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-end',
  justifyContent: 'flex-end',
  gap: '0.2rem',
  minHeight: '4.75rem',
  padding: '0.7rem 0.9rem 0.6rem',
  borderRadius: '14px',
  border: `1px solid ${LINE}`,
  overflow: 'hidden',
  background:
    'linear-gradient(180deg, rgba(255, 214, 51, 0.1) 0%, rgba(0, 0, 0, 0.42) 100%)',
  boxShadow:
    'inset 0 1px 0 rgba(255, 214, 51, 0.18), inset 0 -2px 6px rgba(0, 0, 0, 0.55)',
};

const expressionStyle: CSSProperties = {
  maxWidth: '100%',
  minHeight: '1rem',
  fontSize: '0.75rem',
  lineHeight: 1.3,
  letterSpacing: '0.01em',
  fontVariantNumeric: 'tabular-nums',
  color: 'rgba(255, 240, 170, 0.5)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const keypadStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: '0.4rem',
};

const extraStyle: CSSProperties = {
  paddingTop: '0.8rem',
  borderTop: `1px dashed ${LINE}`,
  fontSize: '0.8125rem',
  lineHeight: 1.55,
  color: CREAM_TEXT,
};

type KeyVariant = 'digit' | 'operator' | 'function' | 'equals';

interface KeyTokens {
  background: string;
  hoverBackground: string;
  color: string;
  borderColor: string;
  boxShadow: string;
  hoverShadow: string;
}

const KEY_VARIANTS: Record<KeyVariant, KeyTokens> = {
  digit: {
    background:
      'linear-gradient(180deg, rgba(255, 249, 224, 0.12) 0%, rgba(255, 214, 51, 0.04) 100%)',
    hoverBackground:
      'linear-gradient(180deg, rgba(255, 249, 224, 0.22) 0%, rgba(255, 214, 51, 0.1) 100%)',
    color: WHITE,
    borderColor: LINE,
    boxShadow: 'inset 0 1px 0 rgba(255, 249, 224, 0.1), 0 1px 2px rgba(0, 0, 0, 0.4)',
    hoverShadow: 'inset 0 1px 0 rgba(255, 249, 224, 0.18), 0 2px 8px rgba(122, 92, 0, 0.5)',
  },
  operator: {
    background:
      'linear-gradient(180deg, rgba(255, 214, 51, 0.26) 0%, rgba(255, 214, 51, 0.1) 100%)',
    hoverBackground:
      'linear-gradient(180deg, rgba(255, 214, 51, 0.42) 0%, rgba(255, 214, 51, 0.2) 100%)',
    color: YELLOW_LIGHT,
    borderColor: LINE_STRONG,
    boxShadow: 'inset 0 1px 0 rgba(255, 230, 128, 0.22), 0 1px 2px rgba(0, 0, 0, 0.45)',
    hoverShadow: 'inset 0 1px 0 rgba(255, 230, 128, 0.32), 0 2px 10px rgba(122, 92, 0, 0.6)',
  },
  function: {
    background: 'rgba(255, 249, 224, 0.05)',
    hoverBackground: 'rgba(255, 214, 51, 0.16)',
    color: 'rgba(255, 244, 194, 0.76)',
    borderColor: LINE,
    boxShadow: 'inset 0 1px 0 rgba(255, 249, 224, 0.08)',
    hoverShadow: 'inset 0 1px 0 rgba(255, 249, 224, 0.14)',
  },
  equals: {
    background: `linear-gradient(180deg, ${YELLOW_LIGHT} 0%, ${YELLOW} 42%, ${YELLOW_DEEP} 100%)`,
    hoverBackground: `linear-gradient(180deg, #fff6c2 0%, #ffe066 55%, #e0a800 100%)`,
    color: ON_YELLOW,
    borderColor: 'rgba(255, 238, 153, 0.85)',
    boxShadow:
      'inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 1px 2px rgba(0, 0, 0, 0.5), 0 6px 16px -8px rgba(255, 214, 51, 0.5)',
    hoverShadow:
      'inset 0 1px 0 rgba(255, 255, 255, 0.85), 0 2px 8px rgba(0, 0, 0, 0.55), 0 12px 24px -10px rgba(255, 214, 51, 0.65)',
  },
};

interface CalcKeyProps {
  label: string;
  ariaLabel: string;
  variant: KeyVariant;
  className: string;
  onPress: () => void;
}

/** Internal calculator key with hover / active / focus states. */
function CalcKey({ label, ariaLabel, variant, className, onPress }: CalcKeyProps) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [focused, setFocused] = useState(false);

  const tokens = KEY_VARIANTS[variant];
  const active = hovered || focused;

  const style: CSSProperties = {
    appearance: 'none',
    cursor: 'pointer',
    height: '2.7rem',
    padding: 0,
    borderRadius: '12px',
    border: `1px solid ${tokens.borderColor}`,
    background: active ? tokens.hoverBackground : tokens.background,
    color: tokens.color,
    font: 'inherit',
    fontSize: variant === 'equals' ? '1.05rem' : '1rem',
    fontWeight: variant === 'equals' ? 700 : 600,
    lineHeight: 1,
    fontVariantNumeric: 'tabular-nums',
    boxShadow: focused
      ? `0 0 0 3px rgba(255, 214, 51, 0.5), ${active ? tokens.hoverShadow : tokens.boxShadow}`
      : active
        ? tokens.hoverShadow
        : tokens.boxShadow,
    transform: pressed ? 'translateY(1px) scale(0.98)' : 'translateY(0)',
    transition: 'background 140ms ease, box-shadow 140ms ease, transform 90ms ease',
    WebkitTapHighlightColor: 'transparent',
    touchAction: 'manipulation',
  };

  return (
    <button
      type="button"
      className={className}
      style={style}
      aria-label={ariaLabel}
      onClick={onPress}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setPressed(false);
      }}
      onMouseDown={() => setPressed(true)}
      onMouseUp={() => setPressed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        setPressed(false);
      }}
    >
      {label}
    </button>
  );
}

interface KeyDef {
  label: string;
  ariaLabel: string;
  variant: KeyVariant;
  className: string;
  onPress: () => void;
}

/** Yellow-accented four-function calculator panel. */
export function Test({
  title = 'Calculator',
  description,
  initialValue,
  initialCount,
  children,
}: TestProps) {
  const seed = initialValue ?? (initialCount != null ? String(initialCount) : '0');
  const [state, setState] = useState<CalcState>(() => makeInitialState(seed));

  const reset = () => setState(makeInitialState(seed));

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { key } = event;
      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        setState((prev) => inputDigit(prev, key));
        return;
      }
      switch (key) {
        case '.':
        case ',':
          event.preventDefault();
          setState(inputDot);
          break;
        case '+':
          event.preventDefault();
          setState((prev) => chooseOperator(prev, '+'));
          break;
        case '-':
          event.preventDefault();
          setState((prev) => chooseOperator(prev, '−'));
          break;
        case '*':
        case 'x':
        case 'X':
          event.preventDefault();
          setState((prev) => chooseOperator(prev, '×'));
          break;
        case '/':
          event.preventDefault();
          setState((prev) => chooseOperator(prev, '÷'));
          break;
        case '=':
        case 'Enter':
          event.preventDefault();
          setState(equals);
          break;
        case 'Backspace':
          event.preventDefault();
          setState(backspace);
          break;
        case '%':
          event.preventDefault();
          setState(percent);
          break;
        case 'Escape':
        case 'Delete':
        case 'c':
        case 'C':
          event.preventDefault();
          setState(makeInitialState(seed));
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [seed]);

  const displayText = state.error ?? formatEntry(state.entry);
  const displayLength = displayText.length;
  const valueFontSize =
    displayLength > 16 ? '1.15rem' : displayLength > 12 ? '1.4rem' : displayLength > 9 ? '1.7rem' : '2.1rem';

  const valueStyle: CSSProperties = {
    maxWidth: '100%',
    fontSize: valueFontSize,
    fontWeight: 700,
    lineHeight: 1.15,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
    fontFeatureSettings: '"tnum" 1',
    background: state.error
      ? 'linear-gradient(180deg, #e6dcb8 0%, #8a7a44 100%)'
      : `linear-gradient(180deg, ${WHITE} 0%, ${YELLOW_LIGHT} 48%, ${YELLOW} 100%)`,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    color: YELLOW,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };

  const rows: KeyDef[][] = [
    [
      { label: 'AC', ariaLabel: 'Clear all', variant: 'function', className: 'uix-test__key uix-test__key--clear', onPress: reset },
      { label: '⌫', ariaLabel: 'Backspace', variant: 'function', className: 'uix-test__key uix-test__key--back', onPress: () => setState(backspace) },
      { label: '%', ariaLabel: 'Percent', variant: 'function', className: 'uix-test__key uix-test__key--percent', onPress: () => setState(percent) },
      { label: '÷', ariaLabel: 'Divide', variant: 'operator', className: 'uix-test__key uix-test__key--operator', onPress: () => setState((prev) => chooseOperator(prev, '÷')) },
    ],
    [
      { label: '7', ariaLabel: '7', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '7')) },
      { label: '8', ariaLabel: '8', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '8')) },
      { label: '9', ariaLabel: '9', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '9')) },
      { label: '×', ariaLabel: 'Multiply', variant: 'operator', className: 'uix-test__key uix-test__key--operator', onPress: () => setState((prev) => chooseOperator(prev, '×')) },
    ],
    [
      { label: '4', ariaLabel: '4', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '4')) },
      { label: '5', ariaLabel: '5', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '5')) },
      { label: '6', ariaLabel: '6', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '6')) },
      { label: '−', ariaLabel: 'Subtract', variant: 'operator', className: 'uix-test__key uix-test__key--operator', onPress: () => setState((prev) => chooseOperator(prev, '−')) },
    ],
    [
      { label: '1', ariaLabel: '1', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '1')) },
      { label: '2', ariaLabel: '2', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '2')) },
      { label: '3', ariaLabel: '3', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '3')) },
      { label: '+', ariaLabel: 'Add', variant: 'operator', className: 'uix-test__key uix-test__key--operator', onPress: () => setState((prev) => chooseOperator(prev, '+')) },
    ],
    [
      { label: '±', ariaLabel: 'Toggle sign', variant: 'function', className: 'uix-test__key uix-test__key--sign', onPress: () => setState(toggleSign) },
      { label: '0', ariaLabel: '0', variant: 'digit', className: 'uix-test__key uix-test__key--digit', onPress: () => setState((prev) => inputDigit(prev, '0')) },
      { label: '.', ariaLabel: 'Decimal point', variant: 'digit', className: 'uix-test__key uix-test__key--decimal', onPress: () => setState(inputDot) },
      { label: '=', ariaLabel: 'Equals', variant: 'equals', className: 'uix-test__key uix-test__key--equals', onPress: () => setState(equals) },
    ],
  ];

  return (
    <section className="uix-test" style={rootStyle}>
      <span className="uix-test__accent" aria-hidden="true" style={accentStyle} />
      <div className="uix-test__header" style={headerStyle}>
        <h2 className="uix-test__title" style={titleStyle}>{title}</h2>
        {description ? <p className="uix-test__desc" style={descStyle}>{description}</p> : null}
      </div>
      <div className="uix-test__body" style={bodyStyle}>
        <div className="uix-test__display" style={displayStyle}>
          <span className="uix-test__expression" style={expressionStyle}>
            {state.expression || '\u00a0'}
          </span>
          <span
            className="uix-test__value"
            style={valueStyle}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {displayText}
          </span>
        </div>
        <div className="uix-test__keypad" style={keypadStyle}>
          {rows.map((row, rowIndex) =>
            row.map((key) => (
              <CalcKey
                key={`${rowIndex}-${key.label}`}
                label={key.label}
                ariaLabel={key.ariaLabel}
                variant={key.variant}
                className={key.className}
                onPress={key.onPress}
              />
            )),
          )}
        </div>
        {children != null ? <div className="uix-test__extra" style={extraStyle}>{children}</div> : null}
      </div>
    </section>
  );
}