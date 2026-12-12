// CanvasRecorder
// --------------
// Records the low-resolution scene canvas to a WebM file at 3x scale.
// Video only: the analyser never routes audio anywhere, so there is no audio
// track to record. Recording starts only on an explicit user action.

const MIME_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export class CanvasRecorder {
  constructor(onChange, onFinish) {
    this.onChange = onChange || (() => {});
    this.onFinish = onFinish || (() => {});
    this.active = false;
    this.scene = null;
    this.output = null;
    this.ctx = null;
    this.recorder = null;
    this.chunks = [];
    this.resolveStop = null;
  }

  get supported() {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  start(scene, label = 'pixelwave') {
    if (this.active) return false;
    if (!this.supported) {
      throw new Error('Canvas recording is not supported in this browser.');
    }

    const output = document.createElement('canvas');
    output.width = scene.width * 3;
    output.height = scene.height * 3;
    const ctx = output.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scene, 0, 0, output.width, output.height);

    const stream = output.captureStream(30);
    const mimeType = MIME_TYPES.find((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    });

    const options = { videoBitsPerSecond: 6000000 };
    if (mimeType) options.mimeType = mimeType;

    const recorder = new MediaRecorder(stream, options);
    this.scene = scene;
    this.output = output;
    this.ctx = ctx;
    this.recorder = recorder;
    this.chunks = [];
    this.label = label;
    this.active = true;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    };
    recorder.onstop = () => this._finish();
    recorder.start(200);

    this.onChange(true);
    return true;
  }

  capture() {
    if (!this.active || !this.ctx || !this.scene) return;
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.scene, 0, 0, this.output.width, this.output.height);
  }

  stop() {
    if (!this.active) return Promise.resolve(null);
    this.active = false;
    this.onChange(false);
    return new Promise((resolve) => {
      this.resolveStop = resolve;
      try {
        this.recorder.stop();
      } catch {
        this._finish();
      }
    });
  }

  _finish() {
    const chunks = this.chunks;
    this.chunks = [];
    const type = (this.recorder && this.recorder.mimeType) || 'video/webm';
    const blob = new Blob(chunks, { type });

    if (blob.size > 0) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, 19);
      link.href = url;
      link.download = `${this.label || 'pixelwave'}-${stamp}.webm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.onFinish(blob);
    } else {
      this.onFinish(null);
    }

    if (this.resolveStop) {
      this.resolveStop(blob);
      this.resolveStop = null;
    }
    this.scene = null;
    this.output = null;
    this.ctx = null;
    this.recorder = null;
    this.active = false;
    this.onChange(false);
  }
}
