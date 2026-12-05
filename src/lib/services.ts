// Placeholder interfaces for future providers. No network calls here.
export interface CallTransport { connect(sessionId: string): Promise<void>; disconnect(): Promise<void> } // LiveKit / WebRTC
export interface AvatarProvider { startStream(characterId: string, voiceId: string): Promise<void> }      // D-ID etc.
export interface VoiceProvider { convert(voiceId: string, audio: Blob): Promise<Blob> }
