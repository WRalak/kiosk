import Otp from '@kiosk/authentication/screens/otp';
import { afterSignIn } from '@/lib/start';

export default function OtpPage() {
  return <Otp next={afterSignIn} />;
}
