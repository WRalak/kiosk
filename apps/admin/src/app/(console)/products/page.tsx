import { adminProducts } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { ksh, listQuery, search } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Pager, Table } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Products' };

export default async function Products({ searchParams }: PageProps<'/products'>) {
  const query = listQuery(await searchParams, 'flagged');
  const mayClear = (await whoAmI()).powers.includes('licences');
  const data = await load(`/products${search(query)}`, adminProducts);
  return (
    <>
      <Head title="Products" note="Listings flagged by customers or automatic checks" />
      <Filters
        path="/products"
        query={query}
        views={[
          ['flagged', 'Flagged'],
          ['prescription', 'Prescription only'],
          ['age', 'Age restricted'],
          ['odd', 'Unusual price'],
          ['hidden', 'Hidden by KIOSK'],
          ['every', 'All'],
        ]}
      />
      <Table
        cols={['Product', 'Business', '#Price', 'Why it’s here', '#Reports', 'Action']}
        count={data.rows.length}
        empty="Nothing to check."
      >
        {data.rows.map((p) => (
          <tr key={p.id}>
            <td className="font-bold">{p.name}</td>
            <td>{p.business}</td>
            <td className="num">{ksh(p.price)}</td>
            <td>
              {p.reason}
              <div className="mt-1 flex gap-1">
                {p.prescription && <Chip tone="navy">Prescription</Chip>}
                {p.ageRestricted && <Chip tone="navy">Age restricted</Chip>}
                {p.blocked && <Chip tone="red">Hidden</Chip>}
              </div>
            </td>
            <td className="num">{p.reports}</td>
            <td>
              <div className="flex flex-wrap gap-2">
                {!p.prescription && (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="Prescription only"
                    fixed={{ action: 'prescription' }}
                    title={`Mark ${p.name} as prescription only?`}
                    note="Customers must show a prescription."
                    fields={[REASON]}
                  />
                )}
                {(p.ageRestricted || p.reason === 'Looks age restricted') && mayClear && (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="No minimum age"
                    fixed={{ action: 'age_clear' }}
                    title={`${p.name} has no minimum age?`}
                    note="For something that only sounds like alcohol, such as ginger beer. It can then be sold without a licence. Renaming it undoes this."
                    fields={[REASON]}
                  />
                )}
                {!p.ageRestricted && (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="Mark 18+"
                    fixed={{ action: 'age' }}
                    title={`Mark ${p.name} as 18+?`}
                    fields={[REASON]}
                  />
                )}
                {p.blocked ? (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="Show again"
                    kind="green"
                    fixed={{ action: 'show' }}
                    title={`Show ${p.name} again?`}
                    fields={[REASON]}
                  />
                ) : (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="Hide"
                    kind="red"
                    fixed={{ action: 'hide' }}
                    title={`Hide ${p.name}?`}
                    note="Customers stop seeing it. The business can’t bring it back by itself."
                    fields={[REASON]}
                  />
                )}
                {p.photo && (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="Take down photo"
                    fixed={{ action: 'photo' }}
                    title={`Take down the photo of ${p.name}?`}
                    note="A plain picture takes its place. Price and stock don’t change. The shop is told why and can add another photo."
                    fields={[{ ...REASON, note: 'The shop sees this.' }]}
                  />
                )}
                {p.reports > 0 && (
                  <Act
                    action="product.act"
                    id={p.id}
                    label="It’s fine"
                    fixed={{ action: 'dismiss' }}
                    title="Clear the reports?"
                    fields={[REASON]}
                  />
                )}
              </div>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/products" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}
