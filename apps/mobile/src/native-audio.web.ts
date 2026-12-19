/**
 * The browser preview has WebRTC and audio built in, so LiveKit's native parts do nothing here
 * (native-audio.ts is the Android side).
 */
export const registerGlobals = (): void => {};

export const AndroidAudioTypePresets = { communication: {} } as const;

export const AudioSession = {
  configureAudio: async (_options: unknown): Promise<void> => {},
  startAudioSession: async (): Promise<void> => {},
  stopAudioSession: async (): Promise<void> => {},
};
