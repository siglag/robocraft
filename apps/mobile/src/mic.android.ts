import { PermissionsAndroid } from 'react-native';

/** Asks for the microphone if needed. True when Friday may hear you. */
export async function allowMicrophone(): Promise<boolean> {
  const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(mic)) return true;
  return (await PermissionsAndroid.request(mic)) === PermissionsAndroid.RESULTS.GRANTED;
}
