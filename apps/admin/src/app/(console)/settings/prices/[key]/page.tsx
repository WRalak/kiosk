import { localTime, MARGIN_KEYS, type MarginConfigs } from '@kiosk/utilities';
import { adminSettings } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { load } from '@/lib/api';
import { ABOUT, changes } from '@/lib/config';
import { when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { REASON } from '@/ui/record';
import { ConfigEditor } from '@/ui/config-editor';
import { Chip, Head, Section } from '@/ui/parts';

export const metadata: Metadata = { title: 'Rates and rules' };

export default async function Price({ params, searchParams }: PageProps<'/settings/prices/[key]'>) {
  const [{ key }, asked] = await Promise.all([params, searchParams]);
  const { configs, margins, drafts } = await load('/settings', adminSettings);
  const config = configs.find((c) => c.key === key);
  if (!config) notFound();
  const draft = drafts.find((d) => d.id === asked.draft && d.key === config.key);
  const now = Object.fromEntries(
    MARGIN_KEYS.map((k) => [k, configs.find((c) => c.key === k)!.value]),
  ) as unknown as MarginConfigs;
  return (
    <>
      <Head title={config.label} note={ABOUT[config.key]}>
        {draft && <Chip tone="yellow">Draft, not published</Chip>}
        <Link className="btn btn-small" href="/settings">
          All rates and rules
        </Link>
      </Head>
      <ConfigEditor
        key={draft?.id ?? config.history[0]?.id ?? 'launch'}
        saved={
          draft && {
            id: draft.id,
            value: draft.value as Record<string, unknown>,
            from: draft.effectiveFrom
              ? localTime(new Date(draft.effectiveFrom)).toISOString().slice(0, 16)
              : '',
            note: draft.reason,
          }
        }
        name={config.key}
        value={config.value as Record<string, unknown>}
        pricing={{ configs: now, zones: margins.zones, used: margins.subsidy.used }}
      />
      <div className="mt-7">
        <Section title="History">
          {config.history.length ? (
            <ol className="card divide-y divide-line py-1">
              {config.history.map((h, i) => {
                const before = config.history[i + 1];
                const list = before
                  ? changes(before.value, h.value)
                  : ['First change from the launch values'];
                return (
                  <li key={h.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">{`${when(h.effectiveFrom)} · ${h.by}`}</p>
                      <span className="flex items-center gap-2">
                        {h.state === 'past' && (
                          <Act
                            action="settings.restore"
                            id={config.key}
                            label="Go back to this"
                            fixed={{ version: h.id }}
                            title="Go back to this version?"
                            note="It becomes a new version from now. Nothing in the history is removed, and orders keep their figures."
                            fields={[
                              { ...REASON, name: 'note' },
                              {
                                name: 'acceptLoss',
                                label: 'Go ahead even if some deliveries would lose money',
                                type: 'checkbox',
                              },
                            ]}
                            done="Restored"
                          />
                        )}
                        <Chip
                          tone={h.state === 'in_force' ? 'green' : h.state === 'scheduled' ? 'navy' : 'grey'}
                        >
                          {words(h.state)}
                        </Chip>
                      </span>
                    </div>
                    {h.note && <p>{h.note}</p>}
                    <ul className="mt-1 text-[13px] text-muted">
                      {(list.length ? list : ['Nothing changed']).map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="card text-muted">Not changed since launch.</p>
          )}
        </Section>
      </div>
    </>
  );
}
