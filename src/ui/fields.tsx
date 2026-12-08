/** Form fields for the payroll screens: text, dates (calendar sheet), choices, small numbers, list rows. */
import React, { useMemo, useState } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../state/app';
import { F, RADIUS, SPACE } from '../theme';
import { Sheet, Txt, tap, type IconName } from './kit';
import { addDays, daysInMonth, iso, monthOf, weekday, yearOf, type ISODate } from '../payroll/dates';

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  autoCapitalize = 'words',
  secure,
  keyboard,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  autoCapitalize?: 'none' | 'words' | 'sentences' | 'characters';
  secure?: boolean;
  keyboard?: 'default' | 'number-pad' | 'decimal-pad';
}) {
  const { c } = useApp();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="small" dim>{label}</Txt>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.faint}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        secureTextEntry={secure}
        keyboardType={keyboard ?? 'default'}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={label}
        style={{
          backgroundColor: c.surface2,
          borderRadius: RADIUS.m,
          paddingHorizontal: SPACE.l,
          paddingVertical: 12,
          borderWidth: 1.5,
          borderColor: focused ? c.accent : 'transparent',
          color: c.text,
          fontFamily: F.ui,
          fontSize: 16,
          ...(Platform.OS === 'web' ? { outlineStyle: 'none' as never } : null),
        }}
      />
      {hint ? <Txt variant="small" color={c.faint}>{hint}</Txt> : null}
    </View>
  );
}

/** Small numeric input in a row (hours, multipliers…). */
export function MiniNumber({ value, onChange, label, width = 84, decimals = 2 }: { value: number; onChange: (v: number) => void; label: string; width?: number; decimals?: number }) {
  const { c } = useApp();
  const [text, setText] = useState(value ? String(value) : '');
  return (
    <TextInput
      value={text}
      onChangeText={(t) => {
        setText(t);
        const v = Number(t.replace(',', '.').replace(/[^0-9.]/g, ''));
        onChange(Number.isFinite(v) ? Math.round(v * 10 ** decimals) / 10 ** decimals : 0);
      }}
      placeholder="0"
      placeholderTextColor={c.faint}
      keyboardType="decimal-pad"
      inputMode="decimal"
      accessibilityLabel={label}
      selectTextOnFocus
      style={{
        width,
        textAlign: 'right',
        backgroundColor: c.surface2,
        borderRadius: RADIUS.s,
        paddingHorizontal: 10,
        paddingVertical: 8,
        color: c.text,
        fontFamily: F.displayMedium,
        fontSize: 16,
        ...(Platform.OS === 'web' ? { outlineStyle: 'none' as never } : null),
      }}
    />
  );
}

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
};
const DOW = { en: ['S', 'M', 'T', 'W', 'T', 'F', 'S'], fr: ['D', 'L', 'M', 'M', 'J', 'V', 'S'] };

export function formatDate(d: ISODate | undefined, lang: 'en' | 'fr', withYear = true): string {
  if (!d) return '—';
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : null), timeZone: 'UTC' };
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-CA' : 'en-CA', opts).format(new Date(`${d}T00:00:00Z`));
}

export function todayISO(): ISODate {
  const n = new Date();
  return iso(n.getFullYear(), n.getMonth() + 1, n.getDate());
}

/** A date row that opens a month calendar. */
export function DateField({ label, value, onChange, hint, min }: { label: string; value?: ISODate; onChange: (d: ISODate) => void; hint?: string; min?: ISODate }) {
  const { c, lang, s } = useApp();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const d = value ?? todayISO();
    return { y: yearOf(d), m: monthOf(d) };
  });
  const days = useMemo(() => {
    const first = iso(month.y, month.m, 1);
    const lead = weekday(first);
    const n = daysInMonth(month.y, month.m);
    return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => addDays(first, i))] as (ISODate | null)[];
  }, [month]);
  const step = (k: number) => {
    const m = month.m + k;
    setMonth({ y: month.y + Math.floor((m - 1) / 12), m: ((m - 1 + 120) % 12) + 1 });
  };
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="small" dim>{label}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDate(value, lang)}`}
        onPress={() => {
          tap();
          const d = value ?? todayISO();
          setMonth({ y: yearOf(d), m: monthOf(d) });
          setOpen(true);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface2, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l, paddingVertical: 12 }}
      >
        <Txt variant="numLg" style={{ flex: 1, fontSize: 18 }}>{formatDate(value, lang)}</Txt>
        <Ionicons name="calendar-outline" size={20} color={c.dim} />
      </Pressable>
      {hint ? <Txt variant="small" color={c.faint}>{hint}</Txt> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACE.s }}>
          <Pressable onPress={() => step(-1)} hitSlop={12} accessibilityLabel="‹">
            <Ionicons name="chevron-back" size={24} color={c.text} />
          </Pressable>
          <Txt variant="heading" center style={{ flex: 1 }}>{`${MONTHS[lang][month.m - 1]} ${month.y}`}</Txt>
          <Pressable onPress={() => step(1)} hitSlop={12} accessibilityLabel="›">
            <Ionicons name="chevron-forward" size={24} color={c.text} />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {DOW[lang].map((d, i) => (
            <View key={`h${i}`} style={{ width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4 }}>
              <Txt variant="tiny" dim>{d}</Txt>
            </View>
          ))}
          {days.map((d, i) => {
            const on = d === value;
            const disabled = !d || (min !== undefined && d < min);
            return (
              <Pressable
                key={d ?? `x${i}`}
                disabled={disabled}
                onPress={() => {
                  if (!d) return;
                  tap();
                  onChange(d);
                  setOpen(false);
                }}
                style={{ width: `${100 / 7}%`, aspectRatio: 1.15, alignItems: 'center', justifyContent: 'center' }}
                accessibilityLabel={d ? formatDate(d, lang) : undefined}
              >
                {d ? (
                  <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent' }}>
                    <Txt variant="num" color={on ? c.accentText : disabled ? c.faint : c.text}>{String(Number(d.slice(8)))}</Txt>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={() => {
            onChange(todayISO());
            setOpen(false);
          }}
          style={{ alignSelf: 'center', padding: SPACE.m }}
        >
          <Txt variant="label" color={c.accent}>{s.today}</Txt>
        </Pressable>
      </Sheet>
    </View>
  );
}

/** A row that opens a list of options in a sheet. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; sub?: string }[];
  onChange: (v: T) => void;
  hint?: string;
}) {
  const { c } = useApp();
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="small" dim>{label}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${cur?.label ?? ''}`}
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface2, borderRadius: RADIUS.m, paddingHorizontal: SPACE.l, paddingVertical: 13 }}
      >
        <Txt variant="label" style={{ flex: 1 }}>{cur?.label ?? '—'}</Txt>
        <Ionicons name="chevron-down" size={18} color={c.dim} />
      </Pressable>
      {hint ? <Txt variant="small" color={c.faint}>{hint}</Txt> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        {options.map((o) => (
          <Pressable
            key={String(o.value)}
            onPress={() => {
              tap();
              onChange(o.value);
              setOpen(false);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingVertical: 12 }}
            accessibilityRole="button"
            accessibilityState={{ selected: o.value === value }}
          >
            <View style={{ flex: 1 }}>
              <Txt variant="label">{o.label}</Txt>
              {o.sub ? <Txt variant="small" dim>{o.sub}</Txt> : null}
            </View>
            {o.value === value ? <Ionicons name="checkmark-circle" size={22} color={c.accent} /> : null}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}

/** Tappable list row with an icon, title, subtitle and a value or chevron. */
export function ListRow({ icon, title, sub, value, onPress, tone }: { icon?: IconName; title: string; sub?: string; value?: string; onPress?: () => void; tone?: 'warn' | 'good' }) {
  const { c } = useApp();
  const color = tone === 'warn' ? c.amber : tone === 'good' ? c.good : c.accent;
  return (
    <Pressable
      disabled={!onPress}
      onPress={() => {
        tap();
        onPress?.();
      }}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
    >
      {icon ? (
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Txt variant="label" numberOfLines={1}>{title}</Txt>
        {sub ? <Txt variant="small" dim numberOfLines={2}>{sub}</Txt> : null}
      </View>
      {value ? <Txt variant="num">{value}</Txt> : null}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={c.faint} /> : null}
    </Pressable>
  );
}

export function BackButton({ onPress, label }: { onPress: () => void; label: string }) {
  const { c } = useApp();
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Ionicons name="chevron-back" size={22} color={c.accent} />
      <Txt variant="label" color={c.accent}>{label}</Txt>
    </Pressable>
  );
}
