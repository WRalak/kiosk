import { adminSignInList } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { listQuery, search } from '@/lib/format';
import { Export, Filters, Head, Pager } from '@/ui/parts';
import { SignIns } from '@/ui/team';

export const metadata: Metadata = { title: 'Login history' };

export default async function LoginHistory({ searchParams }: PageProps<'/team/sign-ins'>) {
  const params = await searchParams;
  const person = typeof params.person === 'string' && /^\w{24}$/.test(params.person) ? params.person : '';
  const query = { ...listQuery(params), person };
  const [me, d] = await Promise.all([whoAmI(), load(`/sign-ins${search(query)}`, adminSignInList)]);
  return (
    <>
      <Head
        title="Login history"
        note="Every sign-in and every refused try. Nobody can change or delete one."
      >
        {me.sections.includes('reports') && <Export report="admin_sign_ins" />}
      </Head>
      {person && (
        <p className="mb-4">
          {`Only ${d.rows[0]?.name ?? 'one person'}. `}
          <Link className="link" href="/team/sign-ins">
            Show everyone
          </Link>
        </p>
      )}
      <Filters
        path="/team/sign-ins"
        query={query}
        placeholder="Name, email, address or reason"
        views={[
          ['all', 'Everything'],
          ['ok', 'Signed in'],
          ['failed', 'Refused'],
          ['odd', 'Stands out'],
        ]}
      />
      <SignIns rows={d.rows} />
      <Pager path="/team/sign-ins" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}
