import { Redirect } from 'expo-router';
import { useSession } from '../src/session';

export default function Index() {
  const { device } = useSession();
  return <Redirect href={device ? '/kiosk' : '/setup'} />;
}
