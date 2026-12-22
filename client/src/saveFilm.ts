//
// Makes a video file out of a drawing, in the browser. One picture after the other where
// it can (WebCodecs, put into an mp4 right here): the film is as smooth from a slow
// computer as from a fast one. Everywhere else it is recorded while it plays.
//

export interface Film {
    canvas: HTMLCanvasElement;
    seconds: number;
    /** pictures a second */
    rate: number;
    /** draws the canvas as it is at `clock` seconds */
    paint(clock: number): void;
    /** how far it is, 0 to 1 */
    progress(share: number): void;
    /** true: never mind */
    stopped(): boolean;
}

export interface FilmFile {
    blob: Blob;
    type: "mp4" | "webm";
}

/** small enough to send around (Discord takes 10 MB) */
const MAX_BYTES = 9_000_000;
const MAX_BITS = 8_000_000;
/** a whole picture this often, in seconds: the places a player can jump to */
const KEY_EVERY = 2;

const CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42002a", "avc1.640028", "avc1.42001f"];
const RECORDED = ["video/mp4;codecs=avc1.640028", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

export const canSaveFilm = () =>
    typeof VideoEncoder !== "undefined"
    || (typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype
        && RECORDED.some((type) => MediaRecorder.isTypeSupported(type)));

/** the file, or null when it was stopped or this browser cannot do it */
export async function saveFilm(film: Film): Promise<FilmFile | null> {
    const { canvas, rate } = film;
    if (typeof VideoEncoder !== "undefined") {
        for (const codec of CODECS) {
            const config: VideoEncoderConfig = {
                codec,
                width: canvas.width,
                height: canvas.height,
                bitrate: Math.min(MAX_BITS, (MAX_BYTES * 8) / film.seconds),
                framerate: rate,
                latencyMode: "quality",
                avc: { format: "avc" },
            };
            const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
            if (!supported) continue;
            const file = await encode(film, config).catch(() => null);
            if (file || film.stopped()) return file;
        }
    }
    return record(film);
}

export interface Sample {
    data: Uint8Array<ArrayBuffer>;
    key: boolean;
    /** when it shows, in pictures from the start */
    at: number;
}

/** a moment for everything else on the page (a timer would be slowed down in a hidden tab) */
function breathe() {
    return new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
            port1.close();
            resolve();
        };
        port2.postMessage(0);
    });
}

async function encode(film: Film, config: VideoEncoderConfig): Promise<FilmFile | null> {
    const { canvas, rate } = film;
    const samples: Sample[] = [];
    let decoder: VideoDecoderConfig | undefined;
    let failed = false;
    const encoder = new VideoEncoder({
        output: (chunk, meta) => {
            decoder ??= meta?.decoderConfig;
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            samples.push({ data, key: chunk.type === "key", at: Math.round((chunk.timestamp * rate) / 1e6) });
        },
        error: () => (failed = true),
    });
    encoder.configure(config);
    const count = Math.ceil(film.seconds * rate);
    let rested = performance.now();
    for (let i = 0; i < count; i++) {
        film.paint(i / rate);
        const picture = new VideoFrame(canvas, { timestamp: (i * 1e6) / rate, duration: 1e6 / rate });
        encoder.encode(picture, { keyFrame: i % (rate * KEY_EVERY) === 0 });
        picture.close();
        if (encoder.encodeQueueSize > 6 || performance.now() - rested > 30) {
            film.progress(i / count);
            do await breathe(); while (encoder.encodeQueueSize > 6 && !failed);
            rested = performance.now();
        }
        if (failed || film.stopped()) {
            if (encoder.state !== "closed") encoder.close();
            return null;
        }
    }
    await encoder.flush();
    encoder.close();
    if (failed || !decoder?.description || !samples.length) return null;
    const { description } = decoder;
    const setup = ArrayBuffer.isView(description)
        ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
        : new Uint8Array(description);
    const blob = new Blob(mp4({ width: canvas.width, height: canvas.height, rate, setup, samples }), {
        type: "video/mp4",
    });
    return { blob, type: "mp4" };
}

function record(film: Film): Promise<FilmFile | null> {
    const type = typeof MediaRecorder !== "undefined" && RECORDED.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return Promise.resolve(null);
    film.paint(0);
    const recorder = new MediaRecorder(film.canvas.captureStream(film.rate), {
        mimeType: type,
        videoBitsPerSecond: MAX_BITS,
    });
    return new Promise((resolve) => {
        const parts: Blob[] = [];
        let whole = false;
        recorder.ondataavailable = (e) => parts.push(e.data);
        recorder.onstop = () =>
            resolve(whole ? { blob: new Blob(parts, { type }), type: type.includes("mp4") ? "mp4" : "webm" } : null);
        recorder.start();
        const started = performance.now();
        const next = () => {
            if (recorder.state === "inactive") return;
            const clock = Math.min((performance.now() - started) / 1000, film.seconds);
            film.paint(clock);
            film.progress(clock / film.seconds);
            whole = clock >= film.seconds;
            if (whole || film.stopped()) recorder.stop();
            else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
    });
}

/** ticks of an mp4's clock for one picture */
const TICKS = 1000;

/**
 * An mp4 with one silent track of H.264, everything a player needs to know first.
 * An mp4 is boxes in boxes, each one its size, its name, and what is in it.
 */
export function mp4(video: {
    width: number;
    height: number;
    rate: number;
    /** what the decoder has to know (an avcC) */
    setup: Uint8Array;
    samples: Sample[];
}): Uint8Array<ArrayBuffer>[] {
    const { width, height, rate, setup, samples } = video;

    type Part = number[] | Uint8Array | string;
    const u16 = (n: number) => [(n >> 8) & 255, n & 255];
    const u32 = (...all: number[]) =>
        all.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
    const zeros = (n: number) => new Array<number>(n).fill(0);
    const box = (name: string, ...parts: Part[]) => {
        const bytes = parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : p));
        const size = bytes.reduce((sum, p) => sum + p.length, 8);
        const out = new Uint8Array(size);
        out.set(u32(size));
        out.set(new TextEncoder().encode(name), 4);
        let at = 8;
        for (const part of bytes) {
            out.set(part, at);
            at += part.length;
        }
        return out;
    };

    const length = samples.length * TICKS;
    const scale = rate * TICKS;
    const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
    // (an encoder may put pictures in another order than they are shown in)
    const early = Math.max(0, ...samples.map((s, i) => i - s.at));
    const late = samples.map((s, i) => s.at - i + early);
    const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));

    const movie = (start: number) => {
        const picture = box(
            "avc1",
            [...zeros(6), ...u16(1), ...zeros(16), ...u16(width), ...u16(height)],
            [...u32(0x480000, 0x480000, 0), ...u16(1), ...zeros(32), ...u16(24), 255, 255],
            box("avcC", setup),
        );
        const table = box(
            "stbl",
            box("stsd", u32(0, 1), picture),
            box("stts", u32(0, 1, samples.length, TICKS)),
            ...(late.some((n) => n !== 0)
                ? [box("ctts", u32(0, samples.length), late.flatMap((n) => u32(1, n * TICKS)))]
                : []),
            box("stss", u32(0, keys.length, ...keys)),
            box("stsc", u32(0, 1, 1, samples.length, 1)),
            box("stsz", u32(0, 0, samples.length), samples.flatMap((s) => u32(s.data.length))),
            box("stco", u32(0, 1, start)),
        );
        return box(
            "moov",
            box("mvhd", u32(0, 0, 0, scale, length, 0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(2)),
            box(
                "trak",
                box("tkhd", u32(3, 0, 0, 1, 0, length), zeros(16), matrix, u32(width * 65536, height * 65536)),
                box(
                    "mdia",
                    box("mdhd", u32(0, 0, 0, scale, length), u16(0x55c4), u16(0)),
                    box("hdlr", u32(0, 0), "vide", zeros(12), "Match replay\0"),
                    box(
                        "minf",
                        box("vmhd", u32(1), zeros(8)),
                        box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
                        table,
                    ),
                ),
            ),
        );
    };

    const type = box("ftyp", "isom", u32(0x200), "isomiso2avc1mp41");
    // (how big the table is does not depend on what it says)
    const start = type.length + movie(0).length + 8;
    const size = samples.reduce((sum, s) => sum + s.data.length, 8);
    const head = new Uint8Array([...u32(size), ...new TextEncoder().encode("mdat")]);
    return [type, movie(start), head, ...samples.map((s) => s.data)];
}
