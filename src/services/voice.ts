// Real-time microphone-to-voice conversion contract. This is NOT text-to-speech, cloning, or file conversion.
// No provider is implemented: nothing here simulates conversion.
export interface VoiceStream {
  write(pcm: Int16Array): void;
  onAudio(cb: (pcm: Int16Array) => void): void;
  close(): Promise<void>;
}
export interface RealtimeVoiceConverter {
  readonly id: string;
  start(opts: { providerVoiceId: string; sampleRate: number }): Promise<VoiceStream>;
}
export class VoiceNotConfiguredError extends Error { constructor(m = "No voice provider configured.") { super(m); } }
export class VoiceProviderPendingError extends Error {}
export class MockRealtimeVoiceConverter implements RealtimeVoiceConverter {
  readonly id = "mock";
  async start() {
    return {
      write: () => {},
      onAudio: () => {},
      close: async () => {},
    };
  }
}
const providers: Record<string, (apiKey: string) => RealtimeVoiceConverter> = {
  mock: () => new MockRealtimeVoiceConverter(),
};
export function getVoiceConverter(): RealtimeVoiceConverter {
  if (process.env.APP_MODE === "mock") return new MockRealtimeVoiceConverter();
  const id = process.env.VOICE_PROVIDER, key = process.env.VOICE_PROVIDER_API_KEY;
  if (!id || !key) throw new VoiceNotConfiguredError();
  const make = providers[id];
  if (!make) throw new VoiceProviderPendingError(`Provider "${id}" has no integration yet.`);
  return make(key);
}
