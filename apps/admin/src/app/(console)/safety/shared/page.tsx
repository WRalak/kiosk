import { adminLinks } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Head, Table } from '@/ui/parts';
import { Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Shared details' };

export default async function Shared() {
  const { links } = await load('/links', adminLinks);
  return (
    <>
      <Head
        title="Shared details"
        note="Shops, riders and people with something in common. A possible link, never a verdict: nothing is done to anyone because of this list."
      />
      <Table
        cols={['What they share', 'Who', 'An innocent reason']}
        count={links.length}
        empty="Nobody shares a Till, tax number, shop phone, plate or phone."
      >
        {links.map((l, i) => (
          <tr key={i} className="align-top">
            <td>
              <span className="font-semibold">{l.what}</span>
              <div className="text-[13px] text-muted">{l.shared}</div>
            </td>
            <td>
              <ul className="space-y-1">
                {l.records.map((r) => (
                  <li key={r.id}>
                    <Record kind={r.kind} id={r.id}>
                      {r.name}
                    </Record>
                    <span className="ml-2 text-[13px] text-muted">{r.detail}</span>
                  </li>
                ))}
              </ul>
            </td>
            <td className="max-w-80 text-[13px] text-muted">{l.innocent}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
