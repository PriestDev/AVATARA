"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";

export function VoiceRecorder({ disabled, onRecorded }: {
  disabled?: boolean;
  onRecorded: (file: File) => void;
}) {
  const recorder = useRef<MediaRecorder>();
  const stream = useRef<MediaStream>();
  const chunks = useRef<BlobPart[]>([]);
  const bytes = useRef(0);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function toggle() {
    setError("");
    if (recording) {
      recorder.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Voice recording is not supported by this browser.");
      return;
    }
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = input;
      chunks.current = [];
      bytes.current = 0;
      const mediaRecorder = new MediaRecorder(input);
      recorder.current = mediaRecorder;
      mediaRecorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        bytes.current += event.data.size;
        chunks.current.push(event.data);
        if (bytes.current > 20 * 1024 * 1024) {
          setError("Recording reached the 20 MB sample limit.");
          mediaRecorder.stop();
        }
      };
      mediaRecorder.onerror = () => setError("The microphone recording failed.");
      mediaRecorder.onstop = () => {
        setRecording(false);
        const type = mediaRecorder.mimeType || "audio/webm";
        const file = new File(chunks.current, `voice-sample-${Date.now()}.webm`, { type });
        input.getTracks().forEach((track) => track.stop());
        stream.current = undefined;
        if (file.size > 20 * 1024 * 1024) {
          setError("Recording exceeds the 20 MB sample limit.");
          return;
        }
        onRecorded(file);
      };
      mediaRecorder.start(250);
      setRecording(true);
    } catch {
      setError("Microphone permission denied or no microphone found.");
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant={recording ? "destructive" : "outline"} disabled={disabled} onClick={() => void toggle()}>
        {recording ? <Square size={14} /> : <Mic size={14} />}
        {recording ? "Stop recording" : "Record voice sample"}
      </Button>
      {recording && <p className="text-xs text-amber-300">Recording locally. Stop when finished; it will upload to your voice profiles.</p>}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </div>
  );
}
