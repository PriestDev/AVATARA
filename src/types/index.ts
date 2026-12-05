export interface User { id: string; name: string; email: string }
export interface Character { id: string; name: string; tagline: string; image?: string; hue: number; custom?: boolean }
export interface VoiceProfile { id: string; name: string; description: string; source: "library" | "upload"; fileName?: string }
export interface CallSession { id: string; characterId: string; characterName: string; characterImage?: string; hue: number; voiceName: string; startedAt: number; endedAt?: number }
export interface ApiCharacter { id: string; userId: string | null; name: string; description?: string | null; imageUrl?: string | null; defaultVoiceId?: string | null }
export interface ApiVoice { id: string; userId: string | null; name: string; provider?: string | null; status: "PENDING" | "READY" | "FAILED" }
export interface ApiSession { id: string; status: string; startedAt: string; duration: number | null; character: { name: string }; voice: { name: string } | null }
