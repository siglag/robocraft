import Constants from 'expo-constants';

/**
 * The browser preview can't ring: no push, no call notifications (push.ts is the Android side).
 * Calls still arrive over the live connection while the page is open.
 */

export const CALL_CHANNEL = 'calls';
export const CALL_CATEGORY = 'incoming-call';

export type IncomingCallData = { callSessionId: string; reason: string; approvalId?: string };

export async function showIncomingCall(_call: IncomingCallData): Promise<void> {}

export async function setUpNotifications(): Promise<void> {}

export async function devicePushToken(): Promise<string | null> {
  return null;
}

export const appVersion = (): string => Constants.expoConfig?.version ?? '0.0.0';

export function onCallNotificationResponse(
  _handler: (action: 'answer' | 'decline' | 'open', call: IncomingCallData) => void,
): () => void {
  return () => {};
}
