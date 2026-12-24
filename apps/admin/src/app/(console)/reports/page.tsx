import { okResponse, REPORT_KEYS, REPORTS } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { pickCountry } from '@/lib/country';
import { readFilters } from '@/lib/filters';
import { FilterForm } from '@/ui/filter-form';
import { Export, Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Reports' };

export default async function Reports({ searchParams }: PageProps<'/reports'>) {
  const [me] = await Promise.all([whoAmI(), load('/open/reports', okResponse)]);
  // Days start and end on that country’s clock.
  await pickCountry();
  const chosen = readFilters(await searchParams);
  return (
    <>
      <Head
        title="Reports"
        note="Choose a period, then download. Amounts are in shillings, from confirmed records only."
      />
      <FilterForm path="/reports" chosen={chosen} />
      <div className="grid gap-3 md:grid-cols-2">
        {REPORT_KEYS.filter((k) => me.sections.includes(REPORTS[k].section)).map((key) => (
          <article key={key} className="card flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-48 flex-1">
              <h2>{REPORTS[key].label}</h2>
              <p className="text-[13px] text-muted">{REPORTS[key].detail}</p>
            </div>
            <div className="flex gap-2">
              <Export report={key} label="CSV" query={chosen.query} />
              <Export report={key} label="Excel" format="xlsx" query={chosen.query} />
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
