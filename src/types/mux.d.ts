declare module 'mux.js' {
  export interface TransmuxerOptions {
    keepOriginalTimestamps?: boolean;
    remux?: boolean;
    baseMediaDecodeTime?: number;
  }

  export interface TransmuxedSegment {
    type?: string;
    initSegment?: Uint8Array;
    data: Uint8Array;
  }

  export class Transmuxer {
    constructor(options?: TransmuxerOptions);
    on(event: 'data', listener: (segment: TransmuxedSegment) => void): void;
    on(event: 'done', listener: () => void): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
    push(data: Uint8Array): void;
    flush(): void;
    dispose?(): void;
    setBaseMediaDecodeTime?(time: number): void;
  }

  const muxjs: {
    mp4: {
      Transmuxer: typeof Transmuxer;
    };
  };

  export default muxjs;
}
