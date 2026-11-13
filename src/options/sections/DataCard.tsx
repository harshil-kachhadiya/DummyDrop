import { t as tr } from '../../i18n';
import { Fragment, useState } from 'react';
import { GROUP_LABELS } from '../../core/extraFields';
import { FIELD_GROUPS, FIELD_LABELS, groupOf } from '../../core/fieldTypes';
import type { Settings } from '../../core/storage';
import { FIELD_TYPES, type FieldType, type FillMode } from '../../core/types';
import { Card, Chip, Segmented } from '../../ui/form';
import { ValueList } from '../ValueList';
import type { SaveFn } from '../types';

const MODES: { value: FillMode; label: string }[] = [
  { value: 'dummy', label: 'Dummy data' },
  { value: 'mine', label: 'My values' },
  { value: 'randomMine', label: 'Random from my values' },
];

const MODE_LABEL: Record<FillMode, string> = {
  dummy: 'Dummy data',
  mine: 'My values',
  randomMine: 'Random from mine',
};

/** Every type that has a data source, grouped (Person, Contact, Indian IDs...) so a long list stays easy to scan. */
const TYPES = FIELD_GROUPS.flatMap((g) =>
  FIELD_TYPES.filter((t): t is Exclude<FieldType, 'unknown'> => t !== 'unknown' && groupOf(t) === g),
);

/** Per-type data source plus the user's own values for that type. */
export function DataCard({ settings, save, now }: { settings: Settings; save: SaveFn; now: number }) {
  const [open, setOpen] = useState<ReadonlySet<FieldType>>(new Set());
  const ctx = { locale: settings.locale, password: settings.password, now };

  const toggle = (t: FieldType): void =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  return (
    <Card
      id="data"
      title="Data sources & my values"
      description="Choose where each field type gets its value: generated dummy data, your own saved values, or a random pick from them. You can override this for a single fill in the popup. Need a field type that isn't listed? Add your own under Your own fields."
    >
      <ul className="m-0 list-none divide-y divide-line overflow-hidden rounded-control border border-line p-0">
        {TYPES.map((t, i) => {
          const startsGroup = i === 0 || groupOf(TYPES[i - 1] as FieldType) !== groupOf(t);
          const mode = settings.modes[t] ?? 'dummy';
          const values = settings.values[t] ?? [];
          const expanded = open.has(t);
          const panelId = `data-panel-${t}`;
          return (
            <Fragment key={t}>
              {startsGroup && (
                <li className="bg-surface-2 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {tr(GROUP_LABELS[groupOf(t)])}
                </li>
              )}
              <li>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggle(t)}
                  className="flex w-full items-center gap-3 bg-bg px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface"
                >
                  <span className="flex-1 text-[13px] font-medium">{tr(FIELD_LABELS[t])}</span>
                  {values.length > 0 && <Chip>{tr('{n} saved', { n: values.length })}</Chip>}
                  <Chip tone={mode === 'dummy' ? 'neutral' : 'accent'}>{tr(MODE_LABEL[mode])}</Chip>
                  <span
                    aria-hidden="true"
                    className={`text-muted transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                  >
                    ›
                  </span>
                </button>
                {expanded && (
                  <div
                    id={panelId}
                    role="region"
                    aria-label={tr('{name} settings', { name: tr(FIELD_LABELS[t]) })}
                    className="bg-surface px-4 py-4"
                  >
                    <div className="mb-4">
                      <Segmented
                        name={`mode-${t}`}
                        label={tr('Data source for {name}', { name: tr(FIELD_LABELS[t]) })}
                        value={mode}
                        options={MODES}
                        compact
                        onChange={(m) => save((s) => void (s.modes[t] = m))}
                      />
                      {mode !== 'dummy' && values.length === 0 && (
                        <p className="m-0 mt-2 text-xs text-muted">
                          {tr('No saved values yet, so dummy data is used until you add one.')}
                        </p>
                      )}
                    </div>
                    <ValueList
                      type={t}
                      values={values}
                      ctx={ctx}
                      onChange={(next) =>
                        save((s) => {
                          if (next.length === 0) delete s.values[t];
                          else s.values[t] = next;
                        })
                      }
                    />
                  </div>
                )}
              </li>
            </Fragment>
          );
        })}
      </ul>
    </Card>
  );
}
