import Otp from '@kiosk/authentication/screens/otp';
import { afterSignIn } from '@kiosk/authentication/work';

export default function OtpPage() {
  return <Otp next={afterSignIn} />;
}
