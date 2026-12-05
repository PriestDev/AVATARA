import { api } from "@/lib/client-api";

type AnimationStartResult = {
  provider: string;
  simulated: boolean;
  sessionId?: string;
  answerSdp?: string;
  message: string;
};

export class ImageAnimationClient {
  private peer?: RTCPeerConnection;

  constructor(
    private readonly onStream: (stream: MediaStream) => void,
    private readonly onError: (message: string) => void,
  ) {}

  async start(opts: {
    sessionId: string;
    characterId: string;
    camera: MediaStream;
  }): Promise<AnimationStartResult> {
    const peer = new RTCPeerConnection({ iceServers: [] });
    this.peer = peer;
    peer.ontrack = (event) => {
      if (event.streams[0]) this.onStream(event.streams[0]);
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed") this.onError("The animation video connection failed.");
    };
    for (const track of opts.camera.getVideoTracks()) peer.addTrack(track, opts.camera);

    try {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await this.waitForIce(peer);
      const result = await api<AnimationStartResult>("/api/studio/animation", {
        method: "POST",
        body: JSON.stringify({
          studioSessionId: opts.sessionId,
          characterId: opts.characterId,
          cameraOfferSdp: peer.localDescription?.sdp,
        }),
      });
      if (!result.simulated) {
        if (!result.answerSdp) throw new Error("Animation worker omitted its WebRTC answer.");
        await peer.setRemoteDescription({ type: "answer", sdp: result.answerSdp });
      } else {
        peer.close();
        this.peer = undefined;
      }
      return result;
    } catch (error) {
      peer.close();
      this.peer = undefined;
      await api(`/api/studio/sessions/${opts.sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({ service: "animation", status: "FAILED" }),
      }).catch(() => null);
      throw error;
    }
  }

  async stop(sessionId: string) {
    this.peer?.close();
    this.peer = undefined;
    await api(`/api/studio/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify({ service: "animation", status: "STOPPED" }),
    });
  }

  closeConnection() {
    this.peer?.close();
    this.peer = undefined;
  }

  private waitForIce(peer: RTCPeerConnection) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const onState = () => {
        if (peer.iceGatheringState === "complete") {
          clearTimeout(timeout);
          peer.removeEventListener("icegatheringstatechange", onState);
          resolve();
        }
      };
      const timeout = setTimeout(() => {
        peer.removeEventListener("icegatheringstatechange", onState);
        reject(new Error("Timed out gathering camera connection candidates."));
      }, 8_000);
      peer.addEventListener("icegatheringstatechange", onState);
    });
  }
}
