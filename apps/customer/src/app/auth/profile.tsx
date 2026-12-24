import Profile from '@kiosk/authentication/screens/profile';
import { afterSignIn } from '@/lib/start';

export default function ProfilePage() {
  return <Profile next={afterSignIn} />;
}
