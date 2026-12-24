import { adminMessages } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Composer } from '@/ui/composer';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'New message' };

export default async function NewMessage() {
  const { languages, templates } = await load('/messages', adminMessages);
  return (
    <>
      <Head title="New message" note="Saved as a draft first. The next page shows who would get it." />
      <Composer languages={languages} templates={templates} />
    </>
  );
}
