import { adminAudit, adminExpiring } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { date, listQuery, roleLabel, search, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { DOCUMENTS } from '@/ui/documents';
import { Chip, Export, Filters, Head, Pager, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Compliance' };

export default async function Compliance({ searchParams }: PageProps<'/compliance'>) {
  const query = listQuery(await searchParams);
  const [audit, { documents }] = await Promise.all([
    load(`/audit${search(query)}`, adminAudit),
    load('/expiring', adminExpiring),
  ]);
  const now = new Date().toISOString();
  return (
    <>
      <Head
        title="Compliance"
        note="Audit log and documents that expire soon. Entries can’t be edited or deleted."
      >
        <Export report="audit" label="Export audit log" />
      </Head>
      <Section title="Documents running out" note="Run out already, or within 60 days.">
        <Table
          cols={['Who', 'Document', 'Runs out', '']}
          count={documents.length}
          empty="Nothing runs out in the next 60 days."
        >
          {documents.map((d) => (
            <tr key={d.ownerId + d.type}>
              <td>
                <span className="font-bold">{d.name}</span>
                <div className="text-xs text-muted">{words(d.kind)}</div>
              </td>
              <td>{DOCUMENTS[d.type]}</td>
              <td>
                <Chip tone={d.expiresAt < now ? 'red' : 'orange'}>{date(d.expiresAt)}</Chip>
              </td>
              <td className="text-right">
                <Act
                  action="expiring.remind"
                  label="Send reminder"
                  fixed={{ kind: d.kind, ownerId: d.ownerId, type: d.type }}
                  done="Reminder sent"
                />
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Audit log">
        <Filters
          path="/compliance"
          query={query}
          placeholder="Person, action or record"
          views={[
            ['all', 'All'],
            ['ok', 'Done'],
            ['denied', 'Denied'],
            ['failed', 'Failed'],
          ]}
        />
        <Table
          cols={['When', 'Who', 'Role', 'What', 'Record', 'Result']}
          count={audit.rows.length}
          empty="No entries match."
        >
          {audit.rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap">{when(r.at)}</td>
              <td>{r.actor}</td>
              <td>{roleLabel(r.role)}</td>
              <td className="font-semibold">{r.action}</td>
              <td className="max-w-60 break-words text-muted">{r.target}</td>
              <td>
                <Chip tone={tone(r.outcome)}>{r.outcome === 'ok' ? 'Done' : words(r.outcome)}</Chip>
              </td>
            </tr>
          ))}
        </Table>
        <Pager path="/compliance" query={query} total={audit.total} pageSize={audit.pageSize} />
      </Section>
    </>
  );
}
