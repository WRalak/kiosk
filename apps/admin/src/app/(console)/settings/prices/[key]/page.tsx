import { MARGIN_KEYS, type MarginConfigs } from '@kiosk/utilities';
import { adminSettings } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { load } from '@/lib/api';
import { ABOUT, changes } from '@/lib/config';
import { when, words } from '@/lib/format';
import { ConfigEditor } from '@/ui/config-editor';
import { Chip, Head, Section } from '@/ui/parts';

export const metadata: Metadata = { title: 'Rates and rules' };

export default async function Price({ params }: PageProps<'/settings/prices/[key]'>) {
  const { key } = await params;
  const { configs, margins } = await load('/settings', adminSettings);
  const config = configs.find((c) => c.key === key);
  if (!config) notFound();
  const now = Object.fromEntries(
    MARGIN_KEYS.map((k) => [k, configs.find((c) => c.key === k)!.value]),
  ) as unknown as MarginConfigs;
  return (
    <>
      <Head title={config.label} note={ABOUT[config.key]}>
        <Link className="btn btn-small" href="/settings">
          Back to settings
        </Link>
      </Head>
      <ConfigEditor
        key={config.history[0]?.id ?? 'launch'}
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
                      <Chip
                        tone={h.state === 'in_force' ? 'green' : h.state === 'scheduled' ? 'navy' : 'grey'}
                      >
                        {words(h.state)}
                      </Chip>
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
