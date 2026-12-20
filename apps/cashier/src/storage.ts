import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Small values that survive restarts: SecureStore on the tablet, localStorage in a browser. */
export const store = {
  get(key: string): string | null {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItem(key);
  },
  set(key: string, value: string | null): void {
    if (Platform.OS === 'web') {
      if (value === null) globalThis.localStorage?.removeItem(key);
      else globalThis.localStorage?.setItem(key, value);
      return;
    }
    if (value === null) void SecureStore.deleteItemAsync(key);
    else SecureStore.setItem(key, value);
  },
};
