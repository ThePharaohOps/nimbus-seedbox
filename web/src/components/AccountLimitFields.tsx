import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';
import type { AccountLimits } from '../lib/types.ts';
import { Field, Input } from './ui/form.tsx';

/** Quota et débits d'un compte, saisis en Go et en Ko/s (vide : illimité). */

const messages = defineMessages({
  fr: {
    quota: 'Quota (Go)',
    quotaHint: 'Vide = illimité',
    downloadLimit: 'Réception max. (Ko/s)',
    uploadLimit: 'Envoi max. (Ko/s)',
    limitHint: 'Vide = illimité · partagé entre ses torrents',
  },
  en: {
    quota: 'Quota (GB)',
    quotaHint: 'Empty = unlimited',
    downloadLimit: 'Max. download (KB/s)',
    uploadLimit: 'Max. upload (KB/s)',
    limitHint: 'Empty = unlimited · shared by their torrents',
  },
});

const GiB = 1024 ** 3;

/** Valeurs telles que saisies. */
export type LimitInputs = Record<keyof AccountLimits, string>;

export const NO_LIMITS: LimitInputs = { quotaBytes: '', downloadLimit: '', uploadLimit: '' };

export const limitsToInputs = ({ quotaBytes, downloadLimit, uploadLimit }: AccountLimits): LimitInputs => ({
  quotaBytes: quotaBytes ? String(Math.round((quotaBytes / GiB) * 10) / 10) : '',
  downloadLimit: downloadLimit ? String(Math.round(downloadLimit / 1024)) : '',
  uploadLimit: uploadLimit ? String(Math.round(uploadLimit / 1024)) : '',
});

const toBytes = (value: string, unit: number): number | null => {
  const n = Number(value.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * unit) : null;
};

export const inputsToLimits = (inputs: LimitInputs): AccountLimits => ({
  quotaBytes: toBytes(inputs.quotaBytes, GiB),
  downloadLimit: toBytes(inputs.downloadLimit, 1024),
  uploadLimit: toBytes(inputs.uploadLimit, 1024),
});

/** Les trois champs, à placer dans une grille. */
export function AccountLimitFields({
  value,
  onChange,
}: {
  value: LimitInputs;
  onChange: (value: LimitInputs) => void;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const fields = [
    { key: 'quotaBytes', label: t.quota, hint: t.quotaHint },
    { key: 'downloadLimit', label: t.downloadLimit, hint: t.limitHint },
    { key: 'uploadLimit', label: t.uploadLimit, hint: t.limitHint },
  ] as const;
  return fields.map(({ key, label, hint }) => (
    <Field key={key} label={label} hint={hint}>
      {(id, describedBy) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          value={value[key]}
          onChange={(e) => {
            const input = key === 'quotaBytes' ? e.target.value : e.target.value.replace(/\D/g, '');
            onChange({ ...value, [key]: input });
          }}
          inputMode={key === 'quotaBytes' ? 'decimal' : 'numeric'}
          placeholder={c.unlimited}
        />
      )}
    </Field>
  ));
}
