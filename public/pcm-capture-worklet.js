// Minimal PCM capture worklet for the realtime AI interview
// (src/components/interview/RealtimeInterviewRoom.tsx).
//
// Shipped as a static file rather than built at runtime from a Blob URL on
// purpose: AudioWorklet.addModule() is gated by CSP script-src, and this app's
// script-src (src/proxy.ts) does not allow blob: — a runtime-built worklet
// died with a CSP violation the moment an interview tried to start the mic.
// Serving it from /public means it loads under 'self' with no CSP weakening.
//
// It only forwards raw Float32 mic frames to the main thread, which converts
// them to 16-bit PCM and sends them over the Gemini Live socket.
class PcmCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
