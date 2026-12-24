import Profile from '@kiosk/authentication/screens/profile';
import { afterSignIn } from '@kiosk/authentication/work';

export default function ProfilePage() {
  return <Profile next={afterSignIn} />;
}
