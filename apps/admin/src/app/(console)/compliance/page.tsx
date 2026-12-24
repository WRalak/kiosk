import { adminExpiring } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { date, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { DOCUMENTS } from '@/ui/documents';
import { Chip, Head, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Expiring documents' };

export default async function Compliance() {
  const { documents } = await load('/expiring', adminExpiring);
  const now = new Date().toISOString();
  return (
    <>
      <Head
        title="Expiring documents"
        note="Licences, permits and insurance that have run out or will within 60 days."
      />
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
    </>
  );
}
