import '@/i18n';
import { AppShell } from '@kiosk/authentication/shell';
import { useGuest } from '@/stores/guest';

export { ErrorBoundary } from '@kiosk/authentication/shell';

/** Someone whose sign-in ran out keeps browsing as a guest. */
const onExpired = () => useGuest.setState({ browsing: true });
export default function RootLayout() {
  return <AppShell onExpired={onExpired} />;
}
